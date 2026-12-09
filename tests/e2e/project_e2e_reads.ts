import { assert } from "@std/assert";
import type { Result } from "../scripts/backlog_tracker_fixture.ts";
import type { E2eProject } from "./project_e2e_harness.ts";
import { row, ROWS } from "./project_e2e_rows.ts";

/**
 * cli#872 — the reads the end-to-end run checks a write with: never the write's own answer, always
 * a separate read. `item-record.sh` is the fetch `read-items.sh` hands the product owner, so a
 * value it shows is one a session sees; what it does not carry (the type, the labels, the parent)
 * is read with the row's own read, `GET /tasks?number=`.
 */

export type Column = { id: string; order: number; name: string };
export type ItemRecord = {
  title: string;
  body: string;
  sizes: string[];
  priorities: string[];
  status: string;
  state: string;
  closed_reason: string;
};

/** A command's output lines, CRs dropped. */
export const lines = (r: Result) => r.stdout.replaceAll("\r", "").split("\n").filter(Boolean);

/** Task `n` as `item-record.sh` gives it. */
export async function record(c: E2eProject, n: number): Promise<ItemRecord> {
  const r = await c.must(`bash .specnaut/scripts/backlog/item-record.sh ${n}`, `item-record #${n}`);
  return JSON.parse(r.stdout);
}

/** Task `n` as `GET /tasks?number=` answers it, through `request.sh`. */
export async function taskRead(c: E2eProject, n: number): Promise<Record<string, unknown>> {
  const r = await c.must(
    `bash .specnaut/scripts/backlog/request.sh GET '/tasks?projectKey={project}&number=${n}'`,
    `read #${n}`,
  );
  const task = JSON.parse(r.stdout).task;
  assert(task && task.number === n, `GET /api/v1/tasks?number=${n} named no such task`);
  return task;
}

/** The **parent** row for `n`: the parent's number, or "" for none. */
export async function parentOf(c: E2eProject, n: number): Promise<string> {
  const r = await c.must(row(ROWS.parent, c.key, { "<n>": String(n) }), `parent #${n}`);
  return r.stdout.trim();
}

/** The project's labels as `GET /labels` answers them: the ids the **label** row sends. */
export async function labelIds(c: E2eProject): Promise<{ id: string; name: string }[]> {
  const r = await c.must(
    "bash .specnaut/scripts/backlog/request.sh GET '/labels?projectKey={project}'",
    "labels",
  );
  return JSON.parse(r.stdout).labels ?? [];
}

/** Numbers a row printed, one per line, sorted. */
export const numbers = (r: Result) => lines(r).map(Number).sort((a, b) => a - b);
