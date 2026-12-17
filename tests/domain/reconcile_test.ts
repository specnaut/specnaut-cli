import { assertEquals } from "@std/assert";
import { extractBlock, mergeIntoFile } from "../../src/domain/merge_block.ts";
import { sha256Hex } from "../../src/domain/sha256.ts";
import { lockShaInput } from "../../src/domain/template.ts";
import {
  computeAcceptCurrent,
  computeAcceptUpstream,
  type ReconcileInputs,
} from "../../src/domain/reconcile.ts";

const baseInputs = (overrides: Partial<ReconcileInputs> = {}): ReconcileInputs => ({
  path: ".claude/agents/developer.md",
  onDiskContent: "LOCAL CONTENT\n",
  stagingContent: "UPSTREAM CONTENT\n",
  templatesVersion: "1.6.0",
  now: new Date("2026-05-16T00:00:00.000Z"),
  ...overrides,
});

Deno.test(
  "computeAcceptUpstream: returns upstream as project write + new lock entry",
  async () => {
    const out = await computeAcceptUpstream(baseInputs());
    assertEquals(out.projectWrite, "UPSTREAM CONTENT\n");
    assertEquals(out.backupFromContent, "LOCAL CONTENT\n");
    assertEquals(out.newLockEntry.templatesVersion, "1.6.0");
    assertEquals(out.newLockEntry.installedAt, "2026-05-16T00:00:00.000Z");
    // SHA: deterministic for "UPSTREAM CONTENT\n"
    assertEquals(out.newLockEntry.sha256.length, 64);
  },
);

Deno.test(
  "computeAcceptCurrent: leaves project file untouched, locks the SHA of the upstream reviewed",
  async () => {
    const out = await computeAcceptCurrent(baseInputs());
    assertEquals(out.projectWrite, null);
    assertEquals(out.backupFromContent, null);
    assertEquals(out.newLockEntry.templatesVersion, "1.6.0");
    // Never the local text's: the next upgrade would read the file as untouched (cli#885).
    assertEquals(out.newLockEntry.sha256, await sha256Hex("UPSTREAM CONTENT\n"));
  },
);

Deno.test("both resolutions record the same baseline: the upstream text on offer", async () => {
  const inputs = baseInputs();
  const up = await computeAcceptUpstream(inputs);
  const cur = await computeAcceptCurrent(inputs);
  assertEquals(cur.newLockEntry, up.newLockEntry);
});

Deno.test("a staged merge block is hashed as the lock hashes the bundle's", async () => {
  const bundled = { content: "\n*.bak\nlogs/\n", executable: false, mergeBlock: "gitignore" };
  const stagingContent = mergeIntoFile(null, bundled.content, bundled.mergeBlock);
  const out = await computeAcceptCurrent(baseInputs({ path: ".gitignore", stagingContent }));
  assertEquals(out.newLockEntry.sha256, await sha256Hex(lockShaInput(bundled)));

  // A file that merely contains a block is hashed whole.
  const around = `mine\n${stagingContent}`;
  const whole = await computeAcceptCurrent(baseInputs({ stagingContent: around }));
  assertEquals(whole.newLockEntry.sha256, await sha256Hex(around));
});

const BLOCK = mergeIntoFile(null, "new\n", "gitignore");
const LEGACY = "# --- Specflow: gitignore ---\nold\n# --- End Specflow: gitignore ---\n";

for (
  const [what, onDiskContent, expected] of [
    ["the block was deleted", "mine\n", `mine\n\n${BLOCK}`],
    ["the file is empty", "", BLOCK],
    ["the block has its pre-rebrand fence", `mine\n\n${LEGACY}after\n`, `mine\n\n${BLOCK}after\n`],
  ]
) {
  Deno.test(`computeAcceptUpstream merges a staged block when ${what}`, async () => {
    const out = await computeAcceptUpstream(baseInputs({ onDiskContent, stagingContent: BLOCK }));
    assertEquals(out.projectWrite, expected);
    const written = extractBlock(out.projectWrite ?? "", "gitignore") ?? "";
    assertEquals(out.newLockEntry.sha256, await sha256Hex(written));
  });
}

Deno.test("computeAcceptUpstream writes a staged text that only contains a block whole", async () => {
  const stagingContent = `upstream\n${BLOCK}`;
  const out = await computeAcceptUpstream(baseInputs({ stagingContent }));
  assertEquals(out.projectWrite, stagingContent);
});
