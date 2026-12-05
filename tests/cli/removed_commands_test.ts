import { assertEquals } from "@std/assert";
import { parseArgs } from "../../src/cli/parser.ts";

/**
 * Commands Specnaut no longer ships answer as unknown commands: nothing is parsed into an
 * intent a handler would have to refuse, and `main.ts` prints the help.
 */
const REMOVED: string[][] = [
  ["gate"],
  ["gate", "status"],
  ["gate", "raise", "--type", "decision", "--title", "t"],
  ["gate", "cancel", "g"],
];

for (const argv of REMOVED) {
  Deno.test(`\`specnaut ${argv.join(" ")}\` is an unknown command`, () => {
    assertEquals(parseArgs(argv), { kind: "unknown", received: argv[0] });
  });
}
