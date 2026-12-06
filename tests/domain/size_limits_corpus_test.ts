import { assertEquals } from "@std/assert";
import { basename, fromFileUrl, join } from "@std/path";
import {
  readSizeLimits,
  sizeConfigFromEntry,
  sizeLimitsYaml,
} from "../../src/domain/size_limits.ts";
import { bashDump, CONTROL_BYTES, hex, inTempDir, tsDump } from "./size_limits_readers.ts";

/**
 * Spec 038 (A-M3, A-L4, S4): `.specnaut/size-limits.yml` has two readers —
 * `config_size_limits` in `_config.sh`, which the ratchet gates on, and
 * `readSizeLimits`, which `check` and `upgrade` warn from. One corpus, one
 * expected answer per file, asserted against BOTH: a file one reader takes and
 * the other refuses is a gate and a warning that disagree about the project.
 *
 * An expected file is the canonical dump `config_size_limits` prints, or
 * `unreadable: <reason>` — the reason too, so the two readers name the same
 * first fault and not merely both fail.
 */

const CORPUS = fromFileUrl(new URL("../fixtures/size_limits/", import.meta.url));
const isWindows = Deno.build.os === "windows";
const lf = (s: string) => s.replaceAll("\r\n", "\n");

async function corpus(): Promise<{ name: string; yml: string; expected: string }[]> {
  const out = [];
  for await (const e of Deno.readDir(CORPUS)) {
    if (!e.name.endsWith(".yml")) continue;
    const name = basename(e.name, ".yml");
    out.push({
      name,
      yml: join(CORPUS, e.name),
      expected: lf(await Deno.readTextFile(join(CORPUS, `${name}.expected`))),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Cases a checked-out file cannot hold reliably: an autocrlf checkout rewrites line ends. */
async function generated(): Promise<{ name: string; text: string; expected: string }[]> {
  const full = (await corpus()).find((c) => c.name === "full")!;
  const crlf = lf(await Deno.readTextFile(full.yml)).replaceAll("\n", "\r\n");
  return [
    { name: "crlf", text: crlf, expected: full.expected },
    {
      name: "bare carriage return",
      text: "file:\n  target: 300\r  ceiling: 500\n",
      expected: "unreadable: line 2: a carriage return inside a line\n",
    },
    ...controlCases(),
  ];
}

/** cli#828, cli#833: every C0 byte and DEL in a value and in an exempt entry. */
function controlCases(): { name: string; text: string; expected: string }[] {
  const refused = (n: number) => `unreadable: line ${n}: a control character inside a line\n`;
  return CONTROL_BYTES.flatMap((byte) => [
    {
      name: `${hex(byte)} in a value`,
      text: `file:\n  target: 300\n  ceiling: 5${byte}00\n`,
      expected: refused(3),
    },
    {
      name: `${hex(byte)} in an exempt entry`,
      text: `exempt:\n  - "*.l${byte}ock"\n`,
      expected: refused(2),
    },
  ]);
}

Deno.test("the corpus covers every reject case the plan names", async () => {
  const names = new Set((await corpus()).map((c) => c.name));
  for (
    const n of ["flow_map", "tab", "comments", "none", "duplicate_key", "bad_value", "alias"]
  ) assertEquals(names.has(n), true, n);
});

Deno.test("the TypeScript reader gives every corpus file its expected answer", async () => {
  for (const c of await corpus()) {
    assertEquals(tsDump(readSizeLimits(await Deno.readTextFile(c.yml))), c.expected, c.name);
  }
  for (const g of await generated()) {
    assertEquals(tsDump(readSizeLimits(g.text)), g.expected, g.name);
  }
});

Deno.test("the bash reader gives every corpus file the same answer", {
  ignore: isWindows,
}, async () => {
  for (const c of await corpus()) assertEquals(await bashDump(c.yml), c.expected, c.name);
  await inTempDir(async (dir) => {
    for (const g of await generated()) {
      const path = join(dir, "size-limits.yml");
      await Deno.writeTextFile(path, g.text);
      assertEquals(await bashDump(path), g.expected, g.name);
    }
  });
});

Deno.test("no file is the defaults, for both readers", { ignore: isWindows }, async () => {
  const defaults = lf(await Deno.readTextFile(join(CORPUS, "empty.expected")));
  assertEquals(tsDump(readSizeLimits(null)), defaults);
  await inTempDir(async (dir) => assertEquals(await bashDump(join(dir, "absent.yml")), defaults));
});

Deno.test("a link at the config path is unreadable for both, dangling or not", {
  ignore: isWindows,
}, async () => {
  const reason = "unreadable: is a link — the config is read only from a regular file\n";
  await inTempDir(async (dir) => {
    const link = join(dir, "size-limits.yml");
    await Deno.symlink(join(dir, "nowhere.yml"), link);
    assertEquals(await bashDump(link), reason);
  });
  assertEquals(
    tsDump(sizeConfigFromEntry({ kind: "symlink", target: "x", resolved: null })),
    reason,
  );
});

Deno.test("what the extraction writes, both readers read back as written", {
  ignore: isWindows,
}, async () => {
  const text = sizeLimitsYaml(
    { file: { target: 250, ceiling: null }, constitution: { target: 70, ceiling: 110 } },
    ["*.lock", "docs/a b/**", "x # y"],
  );
  const expected = "file 250 none config\nfunction 20 50 default\nclass 100 200 default\n" +
    "constitution 70 110 config\nexempt *.lock\nexempt docs/a b/**\nexempt x # y\n";
  assertEquals(tsDump(readSizeLimits(text)), expected);
  await inTempDir(async (dir) => {
    await Deno.writeTextFile(join(dir, "size-limits.yml"), text);
    assertEquals(await bashDump(join(dir, "size-limits.yml")), expected);
  });
});
