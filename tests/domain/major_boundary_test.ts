import { assertEquals } from "@std/assert";
import {
  crossesMajorBoundary,
  OLDEST_SUPPORTED_MAJOR,
  unsupportedUpgradeFrom,
} from "../../src/domain/major_boundary.ts";

/**
 * #481 — the pointer to `UPGRADING.md` must fire on a breaking upgrade and
 * stay quiet on every other one.
 *
 * Both halves are load-bearing. A pointer that never prints leaves the user
 * where they already were; a pointer on every patch bump trains them to skip
 * the line, so it is not there when it matters.
 */

Deno.test("crossing a major fires", () => {
  assertEquals(crossesMajorBoundary("1.21.0", "2.0.1"), true);
  assertEquals(crossesMajorBoundary("1.0.0", "3.0.0"), true);
  assertEquals(crossesMajorBoundary("v1.21.0", "v2.0.0"), true, "a leading v must not defeat it");
});

Deno.test("staying within a major stays quiet", () => {
  assertEquals(crossesMajorBoundary("2.0.0", "2.0.1"), false);
  assertEquals(crossesMajorBoundary("2.0.1", "2.4.0"), false);
  assertEquals(crossesMajorBoundary("1.2.3", "1.99.0"), false);
});

Deno.test("a downgrade is not a crossing", () => {
  // Reinstalling an older binary should not lecture the user about migrating.
  assertEquals(crossesMajorBoundary("2.0.0", "1.21.0"), false);
});

Deno.test("an unparseable version is silence, not a guess", () => {
  assertEquals(crossesMajorBoundary("", "2.0.0"), false);
  assertEquals(crossesMajorBoundary("1.0.0", "not-a-version"), false);
  assertEquals(crossesMajorBoundary("main", "2.0.0"), false);
});

Deno.test("upgrade accepts a project written by the previous major or later (cli#845)", () => {
  assertEquals(OLDEST_SUPPORTED_MAJOR, 9);
  for (const v of ["9.0.0", "9.5.1", "v9.2.0", "10.0.0", "10.0.0-rc.1"]) {
    assertEquals(unsupportedUpgradeFrom(v), null, v);
  }
});

Deno.test("upgrade refuses an older project, naming the release to upgrade with first", () => {
  for (const v of ["8.0.1", "7.3.0", "0.0.1"]) {
    const refusal = unsupportedUpgradeFrom(v);
    assertEquals(typeof refusal, "string", v);
    assertEquals(refusal!.includes(`templates ${v}`), true, refusal!);
    assertEquals(refusal!.includes("install specnaut 9.x, run `specnaut upgrade`"), true, refusal!);
  }
});

Deno.test("a version upgrade cannot read is refused, never guessed supported", () => {
  // Migrating a layout of unknown age is how a project loses files with nothing said.
  assertEquals(typeof unsupportedUpgradeFrom("not-a-version"), "string");
});
