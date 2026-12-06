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
  await Deno.writeTextFile(path, text);
  const script = '. "$1"; out="$(config_parse "$2" "" "domain forbid exempt")"; ' +
    'if [ "$?" = 2 ]; then printf "%s" "$out"; else printf taken; fi';
  const { stdout } = await new Deno.Command("bash", { args: ["-c", script, "_", CONFIG_SH, path] })
    .output();
  await Deno.remove(dirname(path), { recursive: true });
  return new TextDecoder().decode(stdout);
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
  const valid = new TextEncoder().encode("exempt:\n  - 'caf\u00e9/**'\n");
  for (const bad of [[0xff], [0xc0, 0xaf], [0xed, 0xa0, 0x80], [0xc3]]) {
    const bytes = new Uint8Array([...valid.slice(0, 15), ...bad, ...valid.slice(15)]);
    await Deno.writeFile(join(dir, "size-limits.yml"), bytes);
    const entry = await new DenoFsReader().readEntry(dir, "size-limits.yml");
    const want = "unreadable: is not valid UTF-8\n";
    assertEquals(tsDump(sizeConfigFromEntry(entry)), want, `ts ${bad}`);
    assertEquals(await bashDump(join(dir, "size-limits.yml")), want, `bash ${bad}`);
  }
  await Deno.writeFile(join(dir, "size-limits.yml"), valid);
  const taken = "file 200 500 default\nfunction 20 50 default\nclass 100 200 default\n" +
    "constitution 60 100 default\nexempt caf\u00e9/**\n";
  const entry = await new DenoFsReader().readEntry(dir, "size-limits.yml");
  assertEquals(tsDump(sizeConfigFromEntry(entry)), taken);
  assertEquals(await bashDump(join(dir, "size-limits.yml")), taken);
  await Deno.remove(dir, { recursive: true });
});
