import { fromFileUrl } from "@std/path";
import { parse } from "@std/yaml";

/**
 * release.yml and every workflow of this repository it calls (`uses: ./.github/workflows/…`),
 * and the ones those call. A called workflow's jobs run in the release run, so a guard keyed on
 * release.yml that reads release.yml alone is blind to them.
 */

export const WORKFLOWS = fromFileUrl(new URL("../../.github/workflows/", import.meta.url));

/** A reusable workflow of this repository, read from the caller's own commit. */
export const LOCAL_WORKFLOW = /^\.\/\.github\/workflows\/([\w.-]+\.ya?ml)$/;

type Job = { uses?: string };

/** The workflow files `text` calls through a job-level `uses: ./.github/workflows/…`. */
export function localCalls(text: string): string[] {
  const wf = parse(text) as { jobs?: Record<string, Job> };
  return Object.values(wf.jobs ?? {}).flatMap((j) => j.uses?.match(LOCAL_WORKFLOW)?.[1] ?? []);
}

/** `start` and every local workflow it reaches, each once, with its text. */
export async function withCalled(start: string): Promise<{ name: string; text: string }[]> {
  const out: { name: string; text: string }[] = [];
  const queue = [start];
  while (queue.length) {
    const name = queue.shift()!;
    if (out.some((w) => w.name === name)) continue;
    const text = await Deno.readTextFile(`${WORKFLOWS}${name}`);
    out.push({ name, text });
    queue.push(...localCalls(text));
  }
  return out;
}

/** release.yml first, then what it calls. */
export const releaseWorkflows = () => withCalled("release.yml");
