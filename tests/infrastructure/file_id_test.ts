import { assertEquals } from "@std/assert";
import { exactFileId } from "../../src/infrastructure/file_id.ts";
import { ntfsIndex, ROUNDED_INO } from "../helpers/rounded_file_id.ts";

Deno.test("two NTFS records side by side read as one number past 2^53", () => {
  assertEquals(ntfsIndex(1000n), ntfsIndex(1001n));
});

Deno.test("a file id names one file only when it is reported and exact", () => {
  assertEquals(exactFileId({ ino: 42 }), true);
  assertEquals(exactFileId({ ino: Number.MAX_SAFE_INTEGER }), true);
  assertEquals(exactFileId({ ino: null }), false);
  assertEquals(exactFileId({ ino: ROUNDED_INO }), false);
});
