import { assert } from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { type Project, project, type Result } from "../scripts/backlog_tracker_fixture.ts";
import { bashFile } from "../scripts/bash_file.ts";
import { API_VAR, type Target } from "./project_e2e_target.ts";

/**
 * cli#872 — the stub tests' project (`backlog_tracker_fixture.ts`: the Specnaut Project scripts installed as
 * `init` lays them out), pointed at a real instance: its `curl` stand-in removed, so the real one
 * on PATH runs, and its `specnaut` stand-in replaced by this checkout's CLI, so `request.sh` gets
 * its token from `specnaut project token` exactly as in a session. The CLI releases
 * `SPECNAUT_PROJECT_TOKEN` to the instance because `SPECNAUT_PROJECT_API_URL` names it.
 */

const REPO = fromFileUrl(new URL("../../", import.meta.url));

/** `s` as one single-quoted bash word. */
const word = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

/** Deno's cache: the fixture runs with HOME at the project, where none would be found. */
async function denoDir(): Promise<string> {
  const set = Deno.env.get("DENO_DIR");
  if (set) return set;
  const out = await new Deno.Command(Deno.execPath(), { args: ["info", "--json"] }).output();
  assert(out.success, "deno info --json failed");
  return JSON.parse(new TextDecoder().decode(out.stdout)).denoDir;
}

/** A project key no earlier run holds: 2 to 10 of [A-Z0-9]. */
function uniqueKey(): string {
  const tail = [...crypto.getRandomValues(new Uint8Array(7))].map((b) => (b % 36).toString(36));
  return `E2E${tail.join("").toUpperCase()}`;
}

/** Replaces the instance's address and the token in `text`: a run's output is recorded publicly. */
export function redactor(t: Target): (text: string) => string {
  const url = new URL(t.apiUrl);
  // curl names the host and the port apart: "Failed to connect to <host> port <port>".
  const port = url.port ? `port ${url.port}` : "";
  const secrets = [t.token, t.apiUrl, url.origin, url.host, url.hostname, port].filter((s) =>
    s.length > 3
  );
  // Any case: curl and a server may print the host as they spell it, not as the variable does.
  const patterns = secrets.map((s) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"));
  return (text) => patterns.reduce((acc, re) => acc.replace(re, "<redacted>"), text);
}

/**
 * Creates the run's own project, `POST /api/v1/projects {key, name}` — the call `specnaut project
 * login` makes for a new project (`ProjectClient.createProject`). Not a `backlog.md` row, so not
 * through `request.sh`, which holds every body to the configured `projectKey`; the token still
 * reaches curl on stdin. A refusal is reported by endpoint and status code only.
 */
async function createProject(t: Target, key: string, dir: string): Promise<void> {
  const body = join(dir, "project.json");
  await Deno.writeTextFile(body, JSON.stringify({ key, name: `Backlog e2e ${key}` }));
  const out = await bashFile(
    "printf 'Authorization: Bearer %s\\n' \"$SPECNAUT_PROJECT_TOKEN\" | curl -q -H @- -sS -o /dev/null " +
      "-w '%{http_code}' -X POST -H 'Content-Type: application/json' --data-binary @\"$2\" \"${1%/}/api/v1/projects\"",
    [t.apiUrl, body],
    { cwd: dir, env: { SPECNAUT_PROJECT_TOKEN: t.token } },
  );
  const status = new TextDecoder().decode(out.stdout).trim();
  await Deno.remove(body);
  if (!/^[1-9][0-9]{2}$/.test(status)) {
    throw new Error("POST /api/v1/projects: no answer; is the instance running?");
  }
  if (status !== "200" && status !== "201") {
    throw new Error(`contract gap: POST /api/v1/projects answered ${status}`);
  }
}

export interface E2eProject {
  p: Project;
  key: string;
  /** One command line at the project root, `pipefail` on; exit 0 required, the token never shown. */
  must(command: string, what: string): Promise<Result>;
  /** The same, its exit returned: a row the API must refuse. */
  try(command: string): Promise<Result>;
}

/** This checkout's CLI as the project's `specnaut`, so `request.sh` gets its token from it. */
async function installCli(p: Project): Promise<void> {
  for (const stub of ["curl", "gh", "glab"]) await Deno.remove(join(p.dir, "bin", stub));
  const flags = "--allow-read --allow-write --allow-run --allow-env";
  await p.write(
    "bin/specnaut",
    `#!/usr/bin/env bash\nDENO_DIR=${word(await denoDir())} exec ${word(Deno.execPath())} run -q ` +
      `--config ${word(join(REPO, "deno.json"))} ${flags} ${
        word(join(REPO, "src", "main.ts"))
      } "$@"\n`,
  );
}

/** `must` and `try` at the project root, the instance named to the CLI; the token never shown. */
function commands(p: Project, t: Target): Pick<E2eProject, "must" | "try"> {
  const redact = redactor(t);
  const run = async (command: string) => {
    const r = await p.sh(`set -o pipefail; ${command}`, { [API_VAR]: t.apiUrl });
    assert(!`${r.stdout}${r.stderr}`.includes(t.token), "the token reached a command's output");
    return r;
  };
  const must = async (command: string, what: string) => {
    const r = await run(command);
    if (r.code !== 0) throw new Error(redact(`${what}: exit ${r.code}\n${r.stdout}${r.stderr}`));
    return r;
  };
  return { must, try: run };
}

/** A fresh project on the instance, and a repository whose Specnaut Project scripts are configured for it. */
export async function e2eProject(t: Target): Promise<E2eProject> {
  const key = uniqueKey();
  const p = await project("project");
  await installCli(p);
  await p.write(
    ".specnaut/backlog-config.yml",
    `backend: project\napi_url: "${t.apiUrl}"\nproject_key: ${key}\n`,
  );
  await Deno.mkdir(join(p.dir, "work"));
  await createProject(t, key, p.dir);
  return { p, key, ...commands(p, t) };
}
