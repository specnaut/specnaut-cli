import { encodeCursor, MAX_TASK_PAGES } from "../../src/domain/project/project_tasks.ts";

/**
 * How a Specnaut Project task list is paged, stated once for both of its readers: the backlog's `tasks.sh`
 * (project_tasks_pages_test.ts) and `ProjectClient.listTasks` behind `specnaut project board`
 * (project_task_pages_test.ts). Each suite serves these pages and checks the outcome, so the two
 * cannot come to read one answer differently. `GET /api/v1/tasks` answers `{ ok, tasks, truncated,
 * cursor, hasMore }`, the next page read with `&cursor=<cursor>` while `hasMore` is true.
 */
export { encodeCursor, MAX_TASK_PAGES };

export type Page = Record<string, unknown>;

/** The tasks read, by number; a refusal and the phrase both readers give for it; or a failed read. */
export type Outcome = { tasks: number[] } | { refused: string } | { unreadable: true };

export interface PageCase {
  name: string;
  /** The first page, then each later one by the raw cursor that asks for it. */
  first: Page;
  after?: Record<string, Page>;
  /** The raw cursors asked for after the first page, in order. */
  asked: string[];
  outcome: Outcome;
}

export const tasks = (...ns: number[]) =>
  ns.map((number) => ({ number, title: `T${number}`, columnId: "c1" }));
const LAST: Page = { ok: true, tasks: tasks(6), hasMore: false };
/** Every cursor a reader with no cursor guard could ask for next: only the guard ends the read. */
const ANY_NEXT = { "": LAST, "undefined": LAST, "null": LAST };

export const PAGE_CASES: PageCase[] = [
  {
    // A cursor is opaque: `+`, `/` and `=` reach the API percent-encoded, never read as a space.
    name: "every page is read, in order, the cursor percent-encoded",
    first: { ok: true, tasks: tasks(5, 6), truncated: true, hasMore: true, cursor: "a+b/c=" },
    after: {
      "a+b/c=": { ok: true, tasks: tasks(7), truncated: true, hasMore: true, cursor: "z2" },
      "z2": { ok: true, tasks: tasks(8), truncated: false, hasMore: false, cursor: null },
    },
    asked: ["a+b/c=", "z2"],
    outcome: { tasks: [5, 6, 7, 8] },
  },
  {
    // jq 1.6's `@uri` and `encodeURIComponent` both leave these five as they are.
    name: "a cursor's !*'() are percent-encoded too",
    first: { ok: true, tasks: tasks(5), hasMore: true, cursor: "a(b)!*'c" },
    after: { "a(b)!*'c": LAST },
    asked: ["a(b)!*'c"],
    outcome: { tasks: [5, 6] },
  },
  {
    name: "a deployment that predates paging is read once",
    first: { ok: true, tasks: tasks(5, 6) },
    after: { "p1": { ok: true, tasks: tasks(99) } },
    asked: [],
    outcome: { tasks: [5, 6] },
  },
  {
    // It says it cut the list and cannot say where the rest is: an honest failure, not a short board.
    name: "a deployment that predates paging and cut the list fails the read",
    first: { ok: true, tasks: tasks(5, 6), truncated: true },
    asked: [],
    outcome: { refused: "cannot page past its cap" },
  },
  {
    name: "a page that cannot be read fails the read",
    first: { ok: true, tasks: tasks(5), hasMore: true, cursor: "gone" },
    asked: ["gone"],
    outcome: { unreadable: true },
  },
  {
    name: "a cursor the API already gave fails the read",
    first: { ok: true, tasks: tasks(5), hasMore: true, cursor: "p1" },
    after: { "p1": { ok: true, tasks: tasks(6), hasMore: true, cursor: "p1" } },
    asked: ["p1"],
    outcome: { refused: "repeated a cursor the API already gave" },
  },
  {
    name: "more pages and no cursor fails the read",
    first: { ok: true, tasks: tasks(5), hasMore: true },
    after: ANY_NEXT,
    asked: [],
    outcome: { refused: "more pages and no cursor" },
  },
  {
    name: "more pages and an empty cursor fails the read",
    first: { ok: true, tasks: tasks(5), hasMore: true, cursor: "" },
    after: ANY_NEXT,
    asked: [],
    outcome: { refused: "more pages and no cursor" },
  },
  {
    name: "a hasMore that is no boolean fails the read",
    first: { ok: true, tasks: tasks(5), hasMore: "yes", cursor: "p1" },
    after: { "p1": LAST },
    asked: [],
    outcome: { refused: "hasMore is not true or false" },
  },
  {
    name: "a page with no tasks fails the read",
    first: { ok: true, hasMore: false },
    asked: [],
    outcome: { refused: "no task list" },
  },
  {
    name: "a task list that is no list fails the read",
    first: { ok: true, tasks: { number: 5 } },
    asked: [],
    outcome: { refused: "no task list" },
  },
  {
    name: "a later page with no task list fails the read",
    first: { ok: true, tasks: tasks(5), hasMore: true, cursor: "p1" },
    after: { "p1": { ok: true, hasMore: false } },
    asked: ["p1"],
    outcome: { refused: "no task list" },
  },
];
