import { assert, assertEquals } from "@std/assert";
import { planned, scanned } from "../scripts/backlog_doc.ts";
import type { E2eProject } from "./project_e2e_harness.ts";
import { type Column, lines, record } from "./project_e2e_reads.ts";
import { activityFrom, line, row, ROWS } from "./project_e2e_rows.ts";

/**
 * cli#872 — the state one end-to-end run carries from row to row, and the steps several rows
 * share: a checked plan, a **create** read back, and the Stage reconcile poll.
 */

/** What one step leaves for the next. */
export type Run = {
  c: E2eProject;
  cols: Column[];
  done: Column;
  labels: { id: string; name: string }[];
  n: Record<"epic" | "child" | "loose" | "stray", number>;
  initial: Record<number, string>;
  moved: { from: string; to: string };
};
export const s = { n: {}, initial: {} } as Run;

/** Text the session writes with the Write tool, scanned; then the plan, checked by plan-check.sh. */
export async function plan(entries: Record<string, unknown>[], files: Record<string, string> = {}) {
  if (Object.keys(files).length) await scanned(s.c.p, "work", files);
  await planned(s.c.p, "work", entries);
}

/** The **create** row on checked line `k`: its number, read back as open, with this title. */
export async function create(k: number, title: string): Promise<number> {
  await scanned(s.c.p, "work", { "title.txt": `${title}\n` });
  await s.c.must(row(ROWS.createRequest, s.c.key, line(k)), "create request");
  const n = Number((await s.c.must(row(ROWS.createSend, s.c.key, line(k)), "create")).stdout);
  assert(Number.isInteger(n) && n > 0, "create printed no number");
  const got = await record(s.c, n);
  assertEquals([got.title, got.state], [title, "open"]);
  s.initial[n] = got.status;
  return n;
}

/** A row, filled for this run's project and work directory; exit 0 required. */
export const run = (command: string, what: string, values: Record<string, string> = {}) =>
  s.c.must(row(command, s.c.key, values), what);

/** One page of the poll row from `cursor`: its event lines, and where the next page starts. */
async function page(
  cursor: string | null,
): Promise<{ events: string[]; cursor: string; more: boolean }> {
  if (cursor !== null) {
    assert(
      /^[A-Za-z0-9._~%:,+=-]+$/.test(cursor),
      "the cursor holds what request.sh refuses in a path",
    );
  }
  const events = lines(
    await run(cursor === null ? ROWS.activity : activityFrom(cursor), "activity"),
  );
  const last = events.pop()?.match(/^cursor (\S+) hasMore (\S+)$/);
  assert(last, "the poll printed no cursor line");
  return { events, cursor: last[1], more: last[2] === "true" };
}

/** The poll row from `cursor` until `hasMore` is false: its event lines, and the last cursor kept. */
async function poll(cursor: string | null): Promise<string[]> {
  const events: string[] = [];
  for (let n = 0; n < 20; n++) {
    const got = await page(cursor);
    events.push(...got.events);
    cursor = got.cursor;
    await s.c.p.write(`.specnaut/.project-cursor-${s.c.key}`, cursor);
    if (!got.more) return events;
  }
  throw new Error("the activity feed kept answering hasMore past 20 pages");
}

/** The poll from the start, then from the kept cursor after one more move: only that move. */
export async function reconcile() {
  const first = await poll(null);
  const { epic, child, stray } = s.n;
  for (
    const e of [
      `created #${epic} - -> ${s.initial[epic]}`,
      `moved #${child} ${s.moved.from} -> ${s.moved.to}`,
    ]
  ) {
    assert(first.includes(e), `the feed has no "${e}"`);
  }
  await plan([{ op: "move", target: stray, status: s.moved.to }]);
  await run(ROWS.move, "move", line(1));
  const next = await poll((await s.c.p.read(`.specnaut/.project-cursor-${s.c.key}`)).trim());
  assert(next.includes(`moved #${stray} ${s.initial[stray]} -> ${s.moved.to}`), next.join("\n"));
  assert(
    !next.some((e) => e.startsWith("created ") || first.includes(e)),
    "the cursor replayed history",
  );
}
