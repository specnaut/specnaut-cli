// cli#833: the bytes of a config, read the same way by both readers — a control byte in an entry
// of every list `boundary-check.sh` reads, and a file whose bytes are not UTF-8.

import { assertEquals } from "@std/assert";
import { dirname, join } from "@std/path";
import { parseNarrowYaml } from "../../src/domain/narrow_yaml.ts";
import { sizeConfigFromEntry } from "../../src/domain/size_limits.ts";
import { DenoFsReader } from "../../src/infrastructure/fs_reader.ts";
import { bashDump, CONFIG_SH, CONTROL_BYTES, hex, tsDump } from "./size_limits_readers.ts";

const isWindows = Deno.build.os === "windows";

/** The bash parse of `text` as `boundary-check.sh` asks for it: the reason, or `taken`. */
async function bashBoundaries(text: string): Promise<string> {
  const path = join(await Deno.makeTempDir(), "boundaries.yml");
  try {
    await Deno.writeTextFile(path, text);
    const script = '. "$1"; out="$(config_parse "$2" "" "domain forbid exempt")"; ' +
      'if [ "$?" = 2 ]; then printf "%s" "$out"; else printf taken; fi';
    const cmd = new Deno.Command("bash", { args: ["-c", script, "_", CONFIG_SH, path] });
    return new TextDecoder().decode((await cmd.output()).stdout);
  } finally {
    await Deno.remove(dirname(path), { recursive: true });
  }
}

// cli#833: `boundary-check.sh` reads three lists; a control byte in an entry of each is refused.
Deno.test("a control byte in a domain, forbid or exempt entry is refused, by both readers", {
  ignore: isWindows,
}, async () => {
  const lists = ["domain", "forbid", "exempt"];
  for (const key of lists) {
    for (const byte of CONTROL_BYTES) {
      const text = `${key}:\n  - 'src/a${byte}b'\n`;
      const want = "line 2: a control character inside a line";
      assertEquals(parseNarrowYaml(text, [], lists), want, `ts ${key} ${hex(byte)}`);
      assertEquals(await bashBoundaries(text), want, `bash ${key} ${hex(byte)}`);
    }
  }
  assertEquals(await bashBoundaries("domain:\n  - 'src/ab'\n"), "taken");
});

// cli#833: the TypeScript reader refuses bytes that are not UTF-8 on read; bash read them raw.
Deno.test("a config whose bytes are not UTF-8 is unreadable for both readers", {
  ignore: isWindows,
}, async () => {
  const dir = await Deno.makeTempDir();
  try {
    await unreadableBothWays(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

// Every byte shape's edge, so a widened range in the bash pattern cannot pass unseen.
const BAD = [
  [0xff],
  [0xc0, 0xaf],
  [0xed, 0xa0, 0x80],
  [0xc3],
  [0xe0, 0x80, 0x80],
  [0xf0, 0x80, 0x80, 0x80],
  [0xf4, 0x90, 0x80, 0x80],
  [0xf5, 0x80, 0x80, 0x80],
  [0xed, 0xbf, 0xbf],
  [0xc1, 0xbf],
  [0xe1, 0xc2, 0x80, 0xc2, 0x80],
];
const GOOD = [
  [0xed, 0x9f, 0xbf],
  [0xee, 0x80, 0x80],
  [0xef, 0xbf, 0xbf],
  [0xf4, 0x8f, 0xbf, 0xbf],
  [0xe0, 0xa0, 0x80],
  [0xf0, 0x90, 0x80, 0x80],
  [0xc2, 0x80],
];

const VALID = new TextEncoder().encode("exempt:\n  - 'caf\u00e9/**'\n");

/** Both readers' dump of the valid config with `insert` spliced into its exempt entry. */
async function bothDumps(dir: string, insert: number[]): Promise<[string, string]> {
  const bytes = new Uint8Array([...VALID.slice(0, 15), ...insert, ...VALID.slice(15)]);
  await Deno.writeFile(join(dir, "size-limits.yml"), bytes);
  const entry = await new DenoFsReader().readEntry(dir, "size-limits.yml");
  return [tsDump(sizeConfigFromEntry(entry)), await bashDump(join(dir, "size-limits.yml"))];
}

async function unreadableBothWays(dir: string): Promise<void> {
  for (const good of GOOD) {
    const [ts, bash] = await bothDumps(dir, good);
    assertEquals(ts.startsWith("file "), true, `ts good ${good}: ${ts}`);
    assertEquals(bash, ts, `bash good ${good}`);
  }
  const want = "unreadable: is not valid UTF-8\n";
  for (const bad of BAD) assertEquals(await bothDumps(dir, bad), [want, want], `${bad}`);
  const taken = "file 200 500 default\nfunction 20 50 default\nclass 100 200 default\n" +
    "constitution 60 100 default\nexempt caf\u00e9/**\n";
  assertEquals(await bothDumps(dir, []), [taken, taken]);
}

// A caller's UTF-8 locale and no pipefail: tr stopped at the bad byte, so the check read a valid
// prefix and every rule after it was dropped. The reader pins its own locale.
Deno.test("a bad byte is refused under the caller's UTF-8 locale, without pipefail", {
  ignore: isWindows,
}, async () => {
  const dir = await Deno.makeTempDir();
  try {
    const path = join(dir, "boundaries.yml");
    const text = new TextEncoder().encode("exempt:\n  - 'x\u0001'\nforbid:\n");
    await Deno.writeFile(path, text.map((b) => b === 1 ? 0xff : b));
    const script =
      '. "$1"; out="$(config_parse "$2" "" "exempt forbid")"; printf "%s|%s" "$?" "$out"';
    const env = { LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" };
    const cmd = new Deno.Command("bash", { args: ["-c", script, "_", CONFIG_SH, path], env });
    const out = new TextDecoder().decode((await cmd.output()).stdout);
    assertEquals(out, "2|is not valid UTF-8");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
