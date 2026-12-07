import { assert } from "@std/assert";
import { join } from "@std/path";
import { type Backend, type Project, project } from "./backlog_tracker_fixture.ts";
import { writeCrlfJq } from "./crlf_jq.ts";

/**
 * How the `plan-check.sh` tests run it: from a real install (`backlog_tracker_fixture.ts`) under
 * `crlf_jq.ts`'s shim, the jq a Windows runner has, whose mark a run must reach.
 */

export interface Checked {
  code: number;
  /** stdout, one entry per line, CRs gone. */
  out: string[];
  stderr: string;
  /** Each line file the check wrote, by name, parsed. */
  lines: Record<string, unknown>;
}

export async function inProject<T>(backend: Backend, fn: (p: Project) => Promise<T>): Promise<T> {
  const p = await project(backend);
  try {
    await Deno.mkdir(join(p.dir, "shim"));
    await writeCrlfJq(join(p.dir, "shim"));
    await Deno.mkdir(join(p.dir, "w"));
    return await fn(p);
  } finally {
    await p.cleanup();
  }
}

/** Runs `plan-check.sh` under the CRLF jq, `stdin` piped in when given. */
export async function plan(p: Project, args: string, stdin?: string) {
  if (stdin !== undefined) await p.write("stdin", stdin);
  const feed = stdin === undefined ? "" : " < stdin";
  // Cleared first: the mark must come from this run.
  await Deno.remove(join(p.dir, "shim", "ran")).catch(() => {});
  const r = await p.sh(
    `PATH="$PWD/shim:$PATH"; bash .specnaut/scripts/backlog/plan-check.sh ${args}${feed}`,
  );
  assert(await Deno.stat(join(p.dir, "shim", "ran")).then(() => true, () => false), "no jq ran");
  return r;
}

/** Writes the plan (an object per line, or a raw line) and the side files, then checks it. */
export async function check(
  p: Project,
  lines: (Record<string, unknown> | string)[],
  files: Record<string, string> = {},
): Promise<Checked> {
  for (const [name, text] of Object.entries(files)) await p.write(`w/${name}`, text);
  const text = lines.map((l) => typeof l === "string" ? l : JSON.stringify(l)).join("\n") + "\n";
  await p.write("w/plan.jsonl", text);
  const r = await plan(p, "w");
  const found: Record<string, unknown> = {};
  for await (const e of Deno.readDir(join(p.dir, "w"))) {
    if (e.name.startsWith("line-")) found[e.name] = JSON.parse(await p.read(`w/${e.name}`));
  }
  return {
    code: r.code,
    out: r.stdout.replaceAll("\r", "").split("\n").filter((l) => l),
    stderr: r.stderr,
    lines: found,
  };
}

/** The verdict word of each line `k`, in order. */
export const words = (c: Checked) =>
  c.out.slice(0, -1).map((l) => l.split(" ").slice(0, 2).join(" "));
