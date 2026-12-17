import { assertEquals } from "@std/assert";
import { maybeKeptDests } from "../../src/domain/legacy_kept.ts";
import type { LockEntry } from "../../src/domain/installed_lock.ts";

const INSTALLED = "2026-01-01T00:00:00.000Z";

/** The dests listed for a lock of two installed files plus `a.md`, dated and versioned as given. */
function listed(installedAt: string, templatesVersion: string): string[] {
  const row = (at: string, version: string): LockEntry => ({
    sha256: "sha",
    installedAt: at,
    templatesVersion: version,
  });
  const entries = new Map([
    ["a.md", row(installedAt, templatesVersion)],
    ["b.md", row(INSTALLED, "11.0.0")],
    ["c.md", row(INSTALLED, "11.0.0")],
  ]);
  return [...maybeKeptDests({ entries })];
}

Deno.test("an entry alone at its instant may be a kept file; one installed with others is not", () => {
  assertEquals(listed("2026-02-02T00:00:00.000Z", "11.0.0"), ["a.md"]);
  assertEquals(listed(INSTALLED, "11.0.0"), []);
});

Deno.test("only entries an affected release wrote are listed", () => {
  const at = "2026-02-02T00:00:00.000Z";
  for (const version of ["9.3.1", "10.12.0", "11.0.0", "unreadable"]) {
    assertEquals(listed(at, version), ["a.md"]);
  }
  for (const version of ["11.0.1", "11.1.0", "12.0.0"]) assertEquals(listed(at, version), []);
});
