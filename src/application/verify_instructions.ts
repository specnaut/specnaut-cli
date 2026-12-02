import type { CheckoutWalk } from "../domain/checkout_trust.ts";
import {
  COMMITTED_INSTRUCTIONS,
  type CommittedInstruction,
  INSTRUCTION_SCOPE,
  judgeInstructions,
} from "../domain/instruction_trust.ts";
import { PARENT_FILTER, parentReasons, type ParentSides } from "../domain/instruction_parents.ts";
import { importReasons } from "../domain/claude_imports.ts";
import { targetWalk, type Walk } from "./head_targets.ts";
import { readCommands } from "./instruction_commands.ts";
import { readFolderNames } from "./short_name_folders.ts";
import { importedAtHead, type ImportSources, readImports } from "./instruction_imports.ts";
import { keptAtHead, nestedRoots, outsideRoots } from "../domain/instruction_scope.ts";
import { linkEnd } from "../domain/head_link.ts";
import { headDigest } from "../domain/script_digest.ts";
import { shippedReasons } from "../domain/shipped_skills.ts";
import type { BaseEntry, CommitEntry } from "../domain/script_trust.ts";
import type { ConfigVerdict } from "../domain/config_trust.ts";
import type { GitObjectReader } from "./script_trust_ports.ts";
import { commitFile, type ConfigBase, type VerifyConfigDeps } from "./verify_config.ts";
import type { ShippedInput } from "./shipped_copies.ts";

/**
 * The instruction half of `specnaut verify-scripts` (`instruction_trust.ts`): what a session and
 * its harness load, judged in the work tree and at HEAD against the base the script check
 * resolved, and the digest a yes to that verdict covers. It reads through the config half's ports.
 */

/**
 * The instruction verdict, and the digest a yes to it covers: {@link headDigest} of HEAD's files
 * and of the reasons the verdict shows.
 */
export type InstructionOutcome = {
  readonly verdicts: readonly ConfigVerdict[];
  readonly digest: string;
};

/**
 * The instruction class (`instruction_trust.ts`): each of its roots walked in the tree and listed
 * at the tip, the merge base and HEAD, one at a time for the reason above, then judged as one
 * class, HEAD's skills against `shipped` too, with its lock reasons (`shipped_copies.ts`), the
 * files above a project in a subfolder (`instruction_parents.ts`), what the judged CLAUDE.md files
 * import (`instruction_imports.ts`), and the files the judged configs' commands run
 * (`instruction_commands.ts`).
 */
export async function verifyInstructions(
  deps: VerifyConfigDeps,
  base: InstructionBase,
  shipped: ShippedInput,
): Promise<InstructionOutcome> {
  const { head, files, parents, walk } = await readHeadSides(deps.git, base);
  const { tree, tip, mergeBase } = await listRoots(deps, base, head);
  const committed = await readCommitted(deps.git, base);
  const folderNames = await readFolderNames(walk, head);
  const targets = await readTargets(walk, {
    head: [...files, ...parents.head],
    tip: [...tip, ...parents.tip, ...tipOverrides(committed)],
  });
  const extra = [...await shippedReasons(files, shipped.copies), ...shipped.reasons];
  extra.push(...parentReasons(parents), ...walkReasons(targets));
  const input = { tree, tip, mergeBase, head, committed, folderNames, extra };
  const verdicts = judgeInstructions({ ...input, symlinks: await deps.git.symlinks() });
  const landing = [...files, ...parents.head, ...importedAtHead(targets.files), ...shipped.covers];
  return { verdicts, digest: await digestOf(deps.git, base.head, landing, verdicts) };
}

/** {@link headDigest} of what lands (`landing`, at `head`) and of the reasons `verdicts` show. */
async function digestOf(
  git: GitObjectReader,
  head: string,
  landing: readonly BaseEntry[],
  verdicts: readonly ConfigVerdict[],
): Promise<string> {
  const shown = verdicts.flatMap((v) => v.trusted ? [] : [{ path: v.path, reason: v.reason }]);
  return await headDigest(landing, await linkEnds(git, head, landing), shown);
}

/**
 * HEAD's kept listing (`keptAtHead`), its files, the files above the project, and the walk every
 * target of the class is read through (`head_targets.ts`).
 */
async function readHeadSides(git: GitObjectReader, base: InstructionBase) {
  const head = await git.listCommit(base.head, keptAtHead);
  const files = head.flatMap((e) => e.kind === "tree" ? [] : [e]);
  return { head, files, parents: await readParents(git, base), walk: targetWalk(git, base) };
}

/** What `sources` import and the files their commands run, walked as one (`head_targets.ts`). */
async function readTargets(walk: Walk, sources: ImportSources): Promise<Walk> {
  await readImports(walk, sources);
  await readCommands(walk, sources);
  return walk;
}

/** The walk's reasons: those that stand whatever the bytes say, the bytes', then the way's. */
const walkReasons = (walk: Walk) => [...walk.named, ...importReasons(walk.files), ...walk.reasons];

/** The committed overrides the tip holds, as entries: a source of imports too. */
function tipOverrides(committed: readonly CommittedInstruction[]): BaseEntry[] {
  return committed.flatMap((c) =>
    c.tip.kind === "file" ? [{ kind: "blob" as const, path: c.path, bytes: c.tip.bytes }] : []
  );
}

/**
 * The files above the project ({@link PARENT_FILTER}) at HEAD, the tip and the merge base, and,
 * at HEAD and the tip, the folders on the way that are not folders and each level's names.
 */
async function readParents(git: GitObjectReader, base: InstructionBase): Promise<ParentSides> {
  const head = await git.listParents(base.head, PARENT_FILTER);
  const tip = await git.listParents(base.tip, PARENT_FILTER);
  const mergeBase = (await git.listParents(base.mergeBase, PARENT_FILTER)).entries;
  const notFolders = { head: head.notFolders, tip: tip.notFolders };
  const levels = { head: head.levels, tip: tip.levels };
  return { head: head.entries, tip: tip.entries, mergeBase, notFolders, levels };
}

/**
 * The bytes HEAD holds where each of its listed links leads (`linkEnd` in `head_link.ts`), read
 * from HEAD's tree whether or not this class lists that path: what the digest frames a link by.
 */
async function linkEnds(
  git: GitObjectReader,
  head: string,
  files: readonly BaseEntry[],
): Promise<Map<string, Uint8Array>> {
  const listed = new Map(files.map((e) => [e.path, e]));
  const ends = new Map<string, Uint8Array>();
  for (const e of files) {
    const end = e.kind === "link" ? linkEnd(e.path, e.target ?? "") : null;
    if (end === null) continue;
    const at = listed.get(end);
    const read = at === undefined ? await git.readFile(head, end) : null;
    const bytes = at?.kind === "blob" ? at.bytes : read?.kind === "blob" ? read.bytes : undefined;
    if (bytes !== undefined) ends.set(e.path, bytes);
  }
  return ends;
}

/** The commits the instruction class reads: the config's two, and HEAD, what lands. */
export type InstructionBase = ConfigBase & { readonly head: string };

/**
 * Each {@link INSTRUCTION_SCOPE} root walked in the tree and listed at the tip and the merge base,
 * then the files outside them (`outsideRoots`: nested, or judged at HEAD alone as no root walks
 * them), listed whole at the tip and the merge base, the nested ones walked in each folder that
 * holds one at any of the three commits (`nestedRoots`). HEAD is listed whole by the caller
 * (`keptAtHead`), so a name in another letter case is seen.
 */
async function listRoots(deps: VerifyConfigDeps, base: InstructionBase, head: CommitEntry[]) {
  const tree: CheckoutWalk[] = [];
  const tip = await outsideRootsAt(deps.git, base.tip);
  const mergeBase = await outsideRootsAt(deps.git, base.mergeBase);
  for (const root of INSTRUCTION_SCOPE) {
    tree.push(await deps.tree.walk(root));
    tip.push(...await deps.git.listRoot(base.tip, root));
    mergeBase.push(...await deps.git.listRoot(base.mergeBase, root));
  }
  const nested = nestedRoots([...head, ...tip, ...mergeBase].map((e) => e.path));
  for (const root of nested) tree.push(await deps.tree.walk(root));
  return { tree, tip, mergeBase };
}

/** The files `commit` holds outside the roots (`outsideRoots`), folders left out. */
async function outsideRootsAt(git: GitObjectReader, commit: string): Promise<BaseEntry[]> {
  return (await git.listCommit(commit, outsideRoots)).flatMap((e) => e.kind === "tree" ? [] : [e]);
}

/** Each of {@link COMMITTED_INSTRUCTIONS} at the tip and the merge base: HEAD's is listed whole. */
async function readCommitted(
  git: GitObjectReader,
  base: InstructionBase,
): Promise<CommittedInstruction[]> {
  const committed: CommittedInstruction[] = [];
  for (const path of COMMITTED_INSTRUCTIONS) {
    const tip = commitFile(await git.readFile(base.tip, path));
    committed.push({ path, tip, mergeBase: commitFile(await git.readFile(base.mergeBase, path)) });
  }
  return committed;
}
