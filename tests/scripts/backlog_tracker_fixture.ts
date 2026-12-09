import { fromFileUrl, join } from "@std/path";
import { bashFile } from "./bash_file.ts";
import { GH_ISSUES, GL_ISSUES, GL_PAGE_2, PROJECT } from "./backlog_tracker_answers.ts";

export { TRACKER_TEXT } from "./backlog_tracker_answers.ts";

/**
 * One backend's backlog scripts installed the way `init` lays them out —
 * flat, at `.specnaut/scripts/backlog/` — with the tracker CLIs they call
 * (`gh`, `glab`, `curl`, `specnaut project token`) replaced on PATH by stand-ins
 * that record every argv to `calls.log` and answer just enough for a script to
 * go on. What a test reads back is what reached the tracker, not what the
 * script meant to send.
 */

export const SCRIPTS = fromFileUrl(
  new URL("../../templates/core/skills/task/scripts/", import.meta.url),
);
export const BACKENDS = ["github", "gitlab", "local", "project"] as const;
/** The spec family's shared helpers (`jq_lf`, the secret scan), which a shared backlog script sources. */
const BASH = fromFileUrl(new URL("../../templates/core/specnaut/scripts/bash/", import.meta.url));
export type Backend = typeof BACKENDS[number];

const CONFIG: Record<Backend, string | null> = {
  github: 'repo: "acme/my-app"\nproject_number: 7\n',
  gitlab: "host: https://gitlab.example.com\nproject_id: acme/my-app\n",
  project: 'backend: project\napi_url: "http://127.0.0.1:9"\nproject_key: K\n',
  local: null,
};

/**
 * Each stand-in logs one line per call: its name, then every argument on its
 * own `\t` field, a newline inside an argument folded to a space (a JSON
 * payload stays parseable). `calls.raw` keeps the bytes: every argument, and
 * the content of every `--body-file`, each ended by a NUL. `calls.body` keeps
 * each request body sent off the command line — glab's `--input -` from
 * stdin, curl's `--data-binary @<file>` from the file — each ended by a NUL.
 */
const LOG = `printf '%s' "\${0##*/}" >> "$FAKE_ROOT/calls.log"
for a in "$@"; do printf '\\t%s' "\${a//$'\\n'/ }" >> "$FAKE_ROOT/calls.log"; done
echo >> "$FAKE_ROOT/calls.log"
prev=""
for a in "$@"; do
  printf '%s\\0' "$a" >> "$FAKE_ROOT/calls.raw"
  [ "$prev" != --body-file ] || { cat -- "$a"; printf '\\0'; } >> "$FAKE_ROOT/calls.raw"
  [ "$prev $a" != "--input -" ] || { cat; printf '\\0'; } >> "$FAKE_ROOT/calls.body"
  [ "$prev" != --data-binary ] || { cat -- "\${a#@}"; printf '\\0'; } >> "$FAKE_ROOT/calls.body"
  prev=$a
done`;

const [TASK, TASKS, KIDS] = [PROJECT.task, PROJECT.tasks, PROJECT.children].map((a) =>
  JSON.stringify(a)
);
const FAKES: Record<string, string> = {
  // An answer carries every field, asked for or not: what the session sees is
  // what the command's own --jq keeps, applied here as gh applies it. gh's --jq
  // is built in and ends a line with LF: -b stops a Windows jq.exe adding a CR,
  // and keeps a value's own. jq 1.6 has no -b, so it is passed only to a jq that
  // takes it, and the stub exits with that jq's status: a call its jq refuses
  // fails the stub, never reads as an empty answer. The old body is handed to it as
  // itself, never as a path MSYS rewrites (`/close` would reach it as
  // `C:/Program Files/Git/close`).
  gh: `${LOG}
ans=""
case "$1 \${2:-}" in
  "issue create") ans="https://github.com/acme/my-app/issues/5" ;;
  "issue list") ans='${JSON.stringify(GH_ISSUES)}' ;;
  "issue view") ans=$(MSYS2_ARG_CONV_EXCL='*' jq -n --arg b "\${FAKE_OLD_BODY-}" '{body: $b}') ;;
  "project view") ans='{"id":"PVT_1","url":"https://github.com/orgs/acme/projects/7"}' ;;
  "project field-list") ans='{"fields":[{"id":"F_STATUS","name":"Status","options":[{"id":"O_BACKLOG","name":"Backlog"},{"id":"O_READY","name":"Ready"},{"id":"O_DONE","name":"Done"}]},{"id":"F_PRIO","name":"Priority","options":[{"id":"O_P1","name":"P1"}]},{"id":"F_TITLE","name":"Title"}]}' ;;
  "project item-add") ans='{"id":"PVTI_5"}'; [ -z "\${FAKE_NO_CARD-}" ] || ans='{}' ;;
esac
jqp=""; prev=""
for a in "$@"; do [ "$prev" != --jq ] || jqp=$a; prev=$a; done
b=""; ! jq -b -n 1 >/dev/null 2>&1 || b=-b
[ -z "$ans" ] || if [ -n "$jqp" ]; then printf '%s' "$ans" | jq $b -r "$jqp"; else echo "$ans"; fi`,
  // An issues read through `glab api` with --paginate gets a second page; the
  // stub exits with its last command's status, a failed jq's included.
  glab: `${LOG}
case "$1 \${2:-}" in
  "issue create") echo "https://gitlab.example.com/acme/my-app/-/issues/5" ;;
  "issue list") echo '${JSON.stringify(GL_ISSUES)}' ;;
  "api projects/"*"/issues?"*) echo '${JSON.stringify(GL_ISSUES)}'
    case " $* " in *" --paginate "*) echo '${JSON.stringify(GL_PAGE_2)}' ;; esac ;;
  "api projects/"*) MSYS2_ARG_CONV_EXCL='*' jq -n --arg b "\${FAKE_OLD_BODY-}" '{iid: 5, description: (if $b == "" then null else $b end)}' ;;
  "api -X") echo '{"iid":5,"web_url":"https://gitlab.example.com/acme/my-app/-/issues/5"}' ;;
  *) echo '{}' ;;
esac`,
  // request.sh hands the Authorization header on stdin and reads the status code from the last
  // line (-w '\\n%{http_code}'). A task read's body is FAKE_OLD_BODY; Specnaut Project omits an empty one.
  curl: `${LOG}
cat >/dev/null
url=""
for a in "$@"; do case $a in http*) url=$a ;; esac; done
case $url in
  *'/activity?'*) ans='${JSON.stringify(PROJECT.activity)}' ;;
  *'/columns?'*) ans='${JSON.stringify(PROJECT.columns)}' ;;
  *'/labels?'*) ans='${JSON.stringify(PROJECT.labels)}' ;;
  *'/tasks?'*'&number='*) ans=$(MSYS2_ARG_CONV_EXCL='*' jq -cn --argjson t '${TASK}' --arg b "\${FAKE_OLD_BODY-}" 'if $b == "" then $t else $t | .task.body = $b end') ;;
  *'/tasks?'*) ans='${TASKS}'; case $url in *'&parentNumber=2'*) ans='${KIDS}' ;; esac ;;
  *) ans='{"ok":true,"task":{"key":"K-5","number":5}}' ;;
esac
printf '%s\\n200' "$ans"`,
  specnaut: "echo tok-fixture",
};

export interface Result {
  code: number;
  stdout: string;
  stderr: string;
  /** Every tracker call, one per line: `gh\tissue\tview\t7…`. */
  calls: string;
  /** Every argument and `--body-file` content the stand-ins received, NUL-separated. */
  raw: string;
  /** Every request body sent off the command line, in order. */
  bodies: string[];
}

export interface Project {
  dir: string;
  /** `env` is added to the inherited environment (`TMPDIR`, say). */
  run(script: string, args: string[], env?: Record<string, string>): Promise<Result>;
  /** One command line, run by bash at the project root with the stand-ins first on PATH. */
  sh(command: string, env?: Record<string, string>): Promise<Result>;
  read(rel: string): Promise<string>;
  write(rel: string, text: string): Promise<void>;
  cleanup(): Promise<void>;
}

/** A fresh project holding `backend`'s scripts, its config, and the stand-ins. */
export async function project(backend: Backend): Promise<Project> {
  const dir = await Deno.makeTempDir({ prefix: `backlog-${backend}-` });
  const scripts = join(dir, ".specnaut", "scripts", "backlog");
  await Deno.mkdir(scripts, { recursive: true });
  await Deno.mkdir(join(dir, ".specnaut", "backlog"));
  await Deno.mkdir(join(dir, ".specnaut", "scripts", "bash"));
  for (
    const f of [
      "common.sh",
      "_git_probe.sh",
      "_feature_json.sh",
      "template-resolution.sh",
      "_report_text.sh",
      "_secret_patterns.txt",
    ]
  ) {
    await Deno.copyFile(join(BASH, f), join(dir, ".specnaut", "scripts", "bash", f));
  }
  await Deno.mkdir(join(dir, "bin"));
  for await (const f of Deno.readDir(join(SCRIPTS, backend))) {
    await Deno.copyFile(join(SCRIPTS, backend, f.name), join(scripts, f.name));
  }
  // The shared bodies every backend receives beside its own scripts; the
  // audit collector installs elsewhere and is no backlog script.
  for await (const f of Deno.readDir(SCRIPTS)) {
    if (f.isFile && f.name !== "collect-audit-scope.sh") {
      await Deno.copyFile(join(SCRIPTS, f.name), join(scripts, f.name));
    }
  }
  // secret-scan.sh reads the backend here: the quick-action check is GitLab's.
  await Deno.writeTextFile(
    join(dir, ".specnaut", "installed.lock"),
    // A lock as long as a real one: a check that reads it through a pipe would
    // see grep stop early, and pipefail call the match a failure.
    `version: 1\nbacklog_backend: ${backend}\nfiles:\n${"  - x\n".repeat(5000)}`,
  );
  const config = CONFIG[backend];
  if (config) await Deno.writeTextFile(join(dir, ".specnaut", "backlog-config.yml"), config);
  for (const [name, body] of Object.entries(FAKES)) {
    await Deno.writeTextFile(join(dir, "bin", name), `#!/usr/bin/env bash\n${body}\n`);
  }
  await Deno.writeTextFile(join(dir, "calls.log"), "");
  await Deno.writeTextFile(join(dir, "calls.raw"), "");
  await Deno.writeTextFile(join(dir, "calls.body"), "");
  const read = (rel: string) => Deno.readTextFile(join(dir, rel));
  const PRELUDE = 'export FAKE_ROOT="$PWD" HOME="$PWD" PATH="$PWD/bin:$PATH"; chmod +x bin/*; ' +
    ": > calls.log; : > calls.raw; : > calls.body; ";
  const exec = async (
    script: string,
    args: string[],
    env?: Record<string, string>,
  ): Promise<Result> => {
    const out = await bashFile(PRELUDE + script, args, { cwd: dir, env });
    const dec = new TextDecoder();
    return {
      code: out.code,
      stdout: dec.decode(out.stdout),
      stderr: dec.decode(out.stderr),
      calls: await read("calls.log"),
      raw: await read("calls.raw"),
      bodies: (await read("calls.body")).split("\0").slice(0, -1),
    };
  };
  return {
    dir,
    run: (script, args, env) =>
      exec('s=$1; shift; exec bash ".specnaut/scripts/backlog/$s" "$@"', [script, ...args], env),
    sh: (command, env) => exec(command, [], env),
    read,
    write: (rel, text) => Deno.writeTextFile(join(dir, rel), text),
    cleanup: () => Deno.remove(dir, { recursive: true }),
  };
}

/** A local backlog item file, in the shape `backlog.md`'s local **create** writes. */
export function localItem(num: string, title: string, body = "Body.\n"): string {
  return `---\nnumber: ${num}\ntitle: ${title}\nstatus: Ready\nsize:\npriority:\ncreated: 2026-01-01T00:00:00Z\n---\n\n${body}`;
}
