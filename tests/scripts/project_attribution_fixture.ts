import { assertEquals, assertStringIncludes } from "@std/assert";
import { run, type RunOptions, type StubRequest } from "./project_stub.ts";

// cli#882: what the attribution tests share — a write's body, the seat a call runs as, and the
// two outcomes they read back from the stub server.

/** A board write: the move of task 4. */
export const WRITE = '{"projectKey":"K","number":4,"status":"In review"}';

/** Run options with SPECNAUT_AGENT set to `seat` (empty: unset, as the scripts read it). */
export const as = (seat: string, more: RunOptions = {}): RunOptions => ({
  ...more,
  env: { ...more.env, SPECNAUT_AGENT: seat },
});

/** The one request the stub received after `seen` of them. */
export async function only(requests: () => Promise<StubRequest[]>, seen: number) {
  const all = await requests();
  assertEquals(all.length, seen + 1, JSON.stringify(all.slice(seen)));
  return all[seen];
}

/** `attribute.sh <args>` against `url` as `seat`: it exits 0 and says it sent nothing. */
export async function notSent(url: string, args: string[], seat: string) {
  const r = await run("attribute.sh", args, url, as(seat));
  assertEquals(r.code, 0, `${args.join(" ")}\n${r.out}`);
  assertStringIncludes(r.out, "attribute.sh: not sent", `${url} ${args.join(" ")}`);
  return r;
}

/** `attribute.sh <args>` against `url` as `seat`: it exits 0, silent, and the body it sent. */
export async function sent(
  url: string,
  args: string[],
  seat: string,
  requests: () => Promise<StubRequest[]>,
) {
  const before = (await requests()).length;
  const r = await run("attribute.sh", args, url, as(seat));
  assertEquals([r.code, r.out], [0, ""], args.join(" "));
  const q = await only(requests, before);
  return { method: q.method, path: q.path, body: JSON.parse(q.body) };
}
