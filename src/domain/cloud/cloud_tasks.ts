// A Cloud task as the public `/api/v1` wire format carries it, read into the
// shape the CLI shows (`specnaut cloud board`, the task a create returns).

import { cleanText, strField } from "./cloud_wire.ts";

export type CloudTask = {
  number: number;
  title: string;
  columnId: string;
  priority: string | null;
  size: string | null;
};

/** A task from its wire object; `title` stands in when the answer carries none. */
export function taskOf(o: Record<string, unknown>, title?: string): CloudTask {
  return {
    number: Number(o.number ?? 0),
    title: cleanText(o.title ?? title),
    columnId: String(o.columnId ?? ""),
    priority: strField(o, "priority"),
    size: strField(o, "size"),
  };
}
