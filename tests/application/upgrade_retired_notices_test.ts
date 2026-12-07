import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  RETIRED_APPROVALS_PATH,
  RETIRED_EXTENSIONS_PATH,
  retiredConfigNotices,
} from "../../src/application/upgrade_retired_notices.ts";
import { fakeReader } from "./upgrade_fakes.ts";

/**
 * What upgrade says about a project file that still relies on something a
 * release retired. Read-only: every case here hands in a reader and no writer.
 */

const notices = (files: Record<string, string>) => retiredConfigNotices(fakeReader(files), "/p");

Deno.test("a leftover extensions.yml is named, and nothing else is said", async () => {
  const out = await notices({ [RETIRED_EXTENSIONS_PATH]: "hooks: {}\n" });
  assertEquals(out.length, 1);
  assert(out[0].startsWith(`${RETIRED_EXTENSIONS_PATH} is no longer read`));
});

Deno.test("a project's approvals file is named as no longer read, and left where it is", async () => {
  const out = await notices({ [RETIRED_APPROVALS_PATH]: "skill-a 0123\n" });
  assertEquals(out.length, 1, out.join("\n"));
  assertStringIncludes(out[0], RETIRED_APPROVALS_PATH);
  assertStringIncludes(out[0], "no longer read");
  assertStringIncludes(out[0], "delete it");
  // cli#860: the merge asks about an instruction file only under merge: manual.
  assertStringIncludes(out[0], "asks about it under merge: manual");
});

Deno.test("silent when the project has no retired config", async () => {
  assertEquals(await notices({}), []);
});
