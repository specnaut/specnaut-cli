import { assertEquals, assertThrows } from "@std/assert";
import { parseRejectArgs } from "../../scripts/gh-issues/reject.ts";

Deno.test("parseRejectArgs requires --reason with non-empty value", () => {
  const a = parseRejectArgs(["42", "--reason", "duplicate of #1"]);
  assertEquals(a.num, 42);
  assertEquals(a.reason, "duplicate of #1");
});

Deno.test("parseRejectArgs throws when --reason missing", () => {
  assertThrows(() => parseRejectArgs(["42"]));
});

Deno.test("parseRejectArgs throws when --reason is empty string", () => {
  assertThrows(() => parseRejectArgs(["42", "--reason", "   "]));
});

Deno.test("parseRejectArgs throws on missing positional", () => {
  assertThrows(() => parseRejectArgs(["--reason", "x"]));
});
