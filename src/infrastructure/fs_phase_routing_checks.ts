import { join } from "@std/path";
import {
  ADDENDA_ROOT,
  type AddendumFinding,
  addendumPath,
  auditAddendum,
  READING_SKILLS,
} from "../domain/addendum_audit.ts";
import { PathRefusal } from "../application/path_refusal.ts";
import type { CheckOutcome } from "../domain/check_result.ts";
import { listProjectFiles } from "./fs_reader.ts";

/**
 * `check --project` rows for an addendum no router reads any more (#622): a
 * guardrail silently off, so a `warn` — the project works, the rule written
 * into it does not.
 *
 * Out of `fs_project_inspector.ts`, which had passed its size ceiling.
 */

/** Why the router never reads this file, and where the text should live. */
function describeAddendumFinding(f: AddendumFinding): string {
  const hint = f.suggestion ? `; did you mean ${addendumPath(f.suggestion)}?` : "";
  const unread = "never read";
  switch (f.problem.kind) {
    case "unknown-phase":
      return `names no /${f.problem.skill} phase — ${unread}${hint}`;
    case "renamed":
      return `phase renamed (${f.problem.reason}) — ${unread}${
        f.suggestion ? `; move it to ${addendumPath(f.suggestion)}` : ""
      }`;
    case "contract-doc":
      return `contract doc, not a phase — no addendum is read for it; name its step in ${
        f.problem.parents.map(addendumPath).join(" or ")
      }`;
    case "unknown-skill":
      return `\`${f.problem.skill}\` is not a skill that reads addenda (${
        READING_SKILLS.join(", ")
      }) — ${unread}${hint}`;
    case "wrong-depth":
      return `not at ${ADDENDA_ROOT}/<skill>/<phase>.md — ${unread}${hint}`;
    case "not-markdown":
      return `not a .md file — ${unread}${hint}`;
  }
}

const notADirectory: CheckOutcome = {
  name: `${ADDENDA_ROOT}/`,
  status: "warn",
  message: `not a directory — addenda are ${ADDENDA_ROOT}/<skill>/<phase>.md`,
};

/**
 * Lists every file under `.specnaut/addenda/` that no router will ever read
 * (#622) — a mistyped phase, a phase renamed by an upgrade, a contract doc, a
 * wrong directory. Each is a `warn`: the project still works, but an
 * addendum written as a guardrail is silently off, and nothing else says so.
 *
 * Silent when the directory is absent or every addendum is valid — a
 * project that never wrote one should not be told how many it has.
 */
export async function checkAddenda(projectDir: string): Promise<CheckOutcome[]> {
  try {
    if ((await Deno.stat(join(projectDir, ADDENDA_ROOT))).isDirectory === false) {
      return [notADirectory];
    }
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) return [];
    if (err instanceof Deno.errors.NotADirectory) return [notADirectory];
    if (err instanceof Deno.errors.FilesystemLoop) {
      return [{ name: `${ADDENDA_ROOT}/`, status: "warn", message: "its symlinks form a cycle" }];
    }
    throw err;
  }
  // The reader's walker, not one of this module's own: the upgrade notice reads
  // addenda through it, and two walkers disagreed about links (cli#712).
  let listed: string[];
  try {
    listed = await listProjectFiles(projectDir, ADDENDA_ROOT);
  } catch (err) {
    // A linked addenda folder that loops or leaves the project: one row, not a crashed report.
    if (err instanceof PathRefusal) {
      return [{ name: `${ADDENDA_ROOT}/`, status: "warn", message: err.message.split("\n")[0] }];
    }
    throw err;
  }
  const files = listed.map((p) => p.slice(ADDENDA_ROOT.length + 1));
  return files
    .map(auditAddendum)
    .filter((f): f is AddendumFinding => f !== null)
    .map((f) => ({
      name: `${ADDENDA_ROOT}/${f.path}`,
      status: "warn" as const,
      message: describeAddendumFinding(f),
    }));
}
