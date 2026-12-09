// A Specnaut Project task as the public `/api/v1` wire format carries it, read into the
// shape the CLI shows (`specnaut project board`, the task a create returns).

import { cleanText, strField } from "./project_wire.ts";

export type ProjectTask = {
  number: number;
  title: string;
  columnId: string;
  priority: string | null;
  size: string | null;
};

/** A task from its wire object; `title` stands in when the answer carries none. */
export function taskOf(o: Record<string, unknown>, title?: string): ProjectTask {
  return {
    number: Number(o.number ?? 0),
    title: cleanText(o.title ?? title),
    columnId: String(o.columnId ?? ""),
    priority: strField(o, "priority"),
    size: strField(o, "size"),
  };
}

/**
 * The bound on one task-list read: 100 pages of up to 200 tasks. A deployment that keeps answering
 * `hasMore` past it is looping, not listing a board; the read rejects rather than run without end.
 */
export const MAX_TASK_PAGES = 100;

/**
 * A cursor as one query value. `encodeURIComponent` leaves `!'()*` as they are; they are encoded
 * too, as the Specnaut Project backlog's `tasks.sh` sends them, so both readers ask for the same bytes.
 */
export function encodeCursor(cursor: string): string {
  return encodeURIComponent(cursor).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * The cursor of the page after `page`, or null when it is the last; throws when it cannot say, or
 * when `page` holds no task list (readJson reads an empty or non-JSON 200 as `{}`).
 */
function nextCursor(page: Record<string, unknown>): string | null {
  if (!Array.isArray(page.tasks)) throw new Error("a page of the task list has no task list");
  if (page.hasMore === false) return null;
  if (page.hasMore === undefined || page.hasMore === null) {
    if (page.truncated !== true) return null;
    throw new Error(
      "this Specnaut Project deployment cut the task list and cannot page past its cap",
    );
  }
  if (page.hasMore !== true) throw new Error("the task list's hasMore is not true or false");
  if (typeof page.cursor !== "string" || page.cursor === "") {
    throw new Error("the task list names more pages and no cursor");
  }
  return page.cursor;
}

/**
 * Every page of `GET /tasks`, in order. `read(cursor)` fetches one page — the first with `null` —
 * and rejects when it cannot. The next page is read with the answer's `cursor` while its `hasMore`
 * is true; a deployment that predates paging sends no `hasMore`, so its one answer is every page —
 * unless it says it cut the list (`truncated: true`), which rejects: the rest cannot be read.
 * More pages with no cursor, a cursor already given, a `hasMore` that is no boolean, or more than
 * MAX_TASK_PAGES pages rejects: a partial list is never returned as the board.
 */
export async function everyTaskPage(
  read: (cursor: string | null) => Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>[]> {
  const pages: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (let cursor: string | null = null;;) {
    const page = await read(cursor);
    pages.push(page);
    cursor = nextCursor(page);
    if (cursor === null) return pages;
    if (seen.has(cursor)) throw new Error("the task list repeated a cursor the API already gave");
    if (pages.length >= MAX_TASK_PAGES) {
      throw new Error(`the task list runs past ${MAX_TASK_PAGES} pages`);
    }
    seen.add(cursor);
  }
}
