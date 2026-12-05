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
  ["review", "gate"],
  ["review", "guard"],
  ["review", "start", "12"],
  ["review", "trust", "12", "0123456789abcdef0123456789abcdef01234567"],
  ["review", "end", "0123456789abcdef0123456789abcdef01234567"],
  ["sandbox", "probe"],
  ["sandbox", "exec", "0123456789abcdef0123456789abcdef01234567", "--", "true"],
  ["verify-scripts"],
  ["verify-scripts", "--approved-scripts", "0".repeat(64)],
  ["record-approvals", "--instructions-digest", "0".repeat(64)],
  ["record-checkout"],
];

for (const argv of REMOVED) {
  Deno.test(`\`specnaut ${argv.join(" ")}\` is an unknown command`, () => {
    assertEquals(parseArgs(argv), { kind: "unknown", received: argv[0] });
  });
}
