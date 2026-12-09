import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl } from "@std/path";
import type { Backend, Project } from "./backlog_tracker_fixture.ts";

/**
 * The `/task` skill's `backlog.md`, for the tests that run its commands: a command is first found,
 * word for word, in its backend's section, then filled in and run against the tracker stand-ins.
 */

export const DOC = await Deno.readTextFile(
  fromFileUrl(new URL("../../templates/core/skills/task/backlog.md", import.meta.url)),
);

const REQ = "bash .specnaut/scripts/backlog/request.sh";
/** The Specnaut Project **label** row, as the Specnaut Project section writes it: one home for every test that runs it. */
export const PROJECT_LABEL =
  `set -o pipefail && { ${REQ} GET '/labels?projectKey={project}' && ${REQ} GET "/tasks?projectKey={project}&number=$(jq -j .target <l>)"; } | jq -n --arg k <key> --slurpfile l <l> 'input as $all | input as $read | $l[0] as $x | ($read.task | if type == "object" and .number == $x.target and (.labelIds // [] | type == "array" and all(.[]; type == "string")) then .labelIds // [] else error("no such task") end) as $has | [$x.labels[] as $w | first($all.labels[] | select(.name == $w) | .id) // error("no label \\($w)")] as $add | {projectKey: $k, number: $x.target, labelIds: ($has + $add | reduce .[] as $i ([]; if any(.[]; . == $i) then . else . + [$i] end))}' > <d>/req.json && ${REQ} PATCH /tasks < <d>/req.json >/dev/null`;

/** The doc's text as a table cell or a wrapped line reads: `\|` is `|`, any run of blanks one space. */
export const flat = (t: string) => t.replaceAll("\\|", "|").replace(/\s+/g, " ");

/** The backend's section of the doc, markers included. */
export function section(backend: Backend): string {
  const begin = `<!-- BEGIN: backend=${backend} -->`;
  const start = DOC.indexOf(begin);
  assert(start >= 0, `backlog.md has no ${backend} section`);
  return DOC.slice(start, DOC.indexOf(`<!-- END: backend=${backend} -->`, start));
}

/** The command as the doc writes it, after a check that the backend's section does. */
export function documented(backend: Backend, command: string): string {
  assertStringIncludes(
    flat(section(backend)),
    flat(command),
    `backlog.md (${backend}) no longer names it`,
  );
  return command;
}

/** The doc's placeholders, filled in for the fixture's project. */
export function fill(command: string, values: Record<string, string>): string {
  let out = command;
  for (const [k, v] of Object.entries(values)) out = out.replaceAll(k, v);
  return out;
}

/** Writes each file into the work directory `d` and requires the secret scan to pass it: exit 0 and its `CLEAN` line. */
export async function scanned(p: Project, d: string, files: Record<string, string>): Promise<void> {
  await Deno.mkdir(`${p.dir}/${d}`, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    await p.write(`${d}/${name}`, text);
    const scan = await p.run("secret-scan.sh", [`${d}/${name}`]);
    assertEquals([scan.code, scan.stdout], [0, "CLEAN\n"], `${name}: ${scan.stderr}`);
  }
}

/** Runs one command line at the project root and requires exit 0. */
export async function ok(p: Project, command: string) {
  const r = await p.sh(command);
  assertEquals(r.code, 0, `${command}\n${r.stdout}${r.stderr}`);
  return r;
}

/**
 * Writes the plan (and its side files) into the work directory `d` and checks it with
 * `plan-check.sh`, requiring every line `OK` and `PLAN CHECKED` last: the rows then read line `k`
 * from `<d>/line-<k>.json`, the file `backlog.md` calls `<l>`.
 */
export async function planned(
  p: Project,
  d: string,
  lines: Record<string, unknown>[],
  files: Record<string, string> = {},
): Promise<void> {
  await Deno.mkdir(`${p.dir}/${d}`, { recursive: true });
  for (const [name, text] of Object.entries(files)) await p.write(`${d}/${name}`, text);
  await p.write(`${d}/plan.jsonl`, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const r = await p.run("plan-check.sh", [d]);
  const out = r.stdout.replaceAll("\r", "").split("\n").filter((l) => l);
  assertEquals([r.code, out.at(-1)], [0, "PLAN CHECKED"], r.stdout + r.stderr);
  for (const l of out.slice(0, -1)) assert(l.startsWith("OK "), l);
}
