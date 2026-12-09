import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { type Project, project } from "./backlog_tracker_fixture.ts";
import {
  AUTH_PROSE,
  CLEAN_BODY,
  CLEAN_TITLE,
  CRLF_SAMPLE,
  ENV_VALUE,
  HIDDEN_SAMPLES,
  SECRET_NAMES,
  SECRET_SAMPLES,
  SURVIVORS,
  TOKEN_VALUED,
} from "./secret_samples.ts";

/**
 * `secret-scan.sh --no-clean <file>`, the check every backlog write runs on the file it then
 * sends, judging only, from a real install: every sample judged by its exit and the class of its
 * `REFUSED <class>` line, which never carries the text. What it cleans without `--no-clean` is
 * `secret_scan_clean_test.ts`'s.
 */

const CASES: [string, string][] = [
  ...[...SECRET_SAMPLES, ...AUTH_PROSE, ...TOKEN_VALUED].map((
    t,
  ): [string, string] => [t, "1 secret"]),
  ...[...HIDDEN_SAMPLES, CRLF_SAMPLE].map((t): [string, string] => [t, "1 hidden"]),
  ...[...SURVIVORS, CLEAN_BODY, CLEAN_TITLE].map((t): [string, string] => [t, "0 "]),
];

/**
 * Writes `<dir>/grep`: the grep on PATH, reading its input with every CR dropped. A call that
 * names its file (the backend read from the lock) reads it unchanged. Each run touches `<dir>/ran`.
 */
async function crBlindGrep(dir: string): Promise<void> {
  const out = await new Deno.Command("bash", { args: ["-c", "command -v grep"], stdout: "piped" })
    .output();
  const real = new TextDecoder().decode(out.stdout).trim();
  await Deno.mkdir(dir, { recursive: true });
  await Deno.writeTextFile(
    join(dir, "grep"),
    `#!/usr/bin/env bash\n: >>"$(dirname "$0")/ran"\nfor a; do last=$a; done\n` +
      `[ ! -f "\${last-}" ] || exec '${real}' "$@"\ntr -d '\\r' | '${real}' "$@"\n`,
  );
  await Deno.chmod(join(dir, "grep"), 0o755);
}

/** Each file judged in one bash process: `<exit> <class>`, or `<exit> <line>` with no verdict. */
async function verdicts(p: Project, script: string, env: Record<string, string> = {}) {
  const out = await new Deno.Command("bash", {
    args: [
      "-c",
      `scan() { c=$(bash .specnaut/scripts/backlog/secret-scan.sh --no-clean "$@" 2>&1 >/dev/null); ` +
      `r=$?; case $c in "REFUSED "*) c=\${c#REFUSED }; c=\${c%%[ :]*} ;; esac; echo "$r $c"; }\n${script}`,
    ],
    cwd: p.dir,
    env,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const dec = new TextDecoder();
  return {
    lines: dec.decode(out.stdout).split("\n").filter((l) => l),
    stderr: dec.decode(out.stderr),
  };
}

Deno.test("secret-scan.sh names the class of every refused sample, and passes clean text", async () => {
  const p = await project("github");
  try {
    await Deno.mkdir(join(p.dir, "samples"));
    for (const [i, [t]] of CASES.entries()) await p.write(`samples/${i}`, t);
    await p.write("env-sample", `see ${ENV_VALUE} here`);
    const out = await verdicts(
      p,
      `for i in $(seq 0 ${CASES.length - 1}); do printf '%s ' "$i"; scan "samples/$i"; done
      for n in ${
        SECRET_NAMES.join(" ")
      }; do printf '%s ' "$n"; (export "$n=${ENV_VALUE}"; scan env-sample); done`,
    );
    assertEquals(out.lines, [
      ...CASES.map(([, v], i) => `${i} ${v}`),
      ...SECRET_NAMES.map((n) => `${n} 1 secret`),
    ], out.stderr);
  } finally {
    await p.cleanup();
  }
});

Deno.test("secret-scan.sh's clean verdict is the CLEAN line it prints last, and a refusal prints none", async () => {
  const p = await project("github");
  try {
    await p.write("clean.md", CLEAN_BODY);
    await p.write("hidden.md", HIDDEN_SAMPLES[0]);
    const clean = await p.run("secret-scan.sh", ["clean.md"]);
    assertEquals([clean.code, clean.stdout], [0, "CLEAN\n"], clean.stderr);
    const refused = await p.run("secret-scan.sh", ["--no-clean", "hidden.md"]);
    assertEquals([refused.code, refused.stdout], [1, ""], refused.stderr);
  } finally {
    await p.cleanup();
  }
});

Deno.test("secret-scan.sh refuses a quick action on GitLab, or when the backend cannot be read, and nowhere else", async () => {
  const texts = [
    "Done.\n/close\n",
    "\t/move Status::Done",
    "a\n  /label ~x",
    "/task implement 42\n",
  ];
  const verdict = async (p: Project) => {
    for (const [i, t] of texts.entries()) await p.write(`q${i}`, t);
    return (await verdicts(p, texts.map((_, i) => `scan q${i}`).join("\n"))).lines;
  };
  for (
    const [backend, want] of [["gitlab", "1 quick-action"], ["github", "0 "], ["local", "0 "], [
      "project",
      "0 ",
    ]] as const
  ) {
    const p = await project(backend);
    try {
      assertEquals(await verdict(p), texts.map(() => want), backend);
      if (backend === "github") {
        await Deno.remove(join(p.dir, ".specnaut/installed.lock"));
        assertEquals(await verdict(p), texts.map(() => "1 quick-action"), "no lock: fails closed");
      }
    } finally {
      await p.cleanup();
    }
  }
});

Deno.test("secret-scan.sh gives no verdict when it has no file, or no scan to run", async () => {
  const p = await project("local");
  try {
    await p.write("plain", "plain words\n");
    const usage = await verdicts(p, "scan missing-file\nscan");
    const usageLine = "2 usage: secret-scan.sh [--no-clean] <file>";
    assertEquals(usage.lines, [usageLine, usageLine]);
    await Deno.mkdir(join(p.dir, "broken"));
    await p.write("broken/grep", "#!/usr/bin/env bash\nexit 2\n");
    const grep = await verdicts(p, 'chmod +x broken/grep; PATH="$PWD/broken:$PATH" scan plain');
    assertEquals(grep.lines, ["2 secret-scan.sh: the scan could not run"]);
    await Deno.remove(join(p.dir, ".specnaut/scripts/bash/_secret_patterns.txt"));
    const gone = await verdicts(p, "scan plain");
    assertEquals(gone.lines, ["2 secret-scan.sh: the secret scan is missing"]);
  } finally {
    await p.cleanup();
  }
});

Deno.test("secret-scan.sh judges the same in a UTF-8 locale", async () => {
  const p = await project("local");
  try {
    const clean = [...SURVIVORS, CLEAN_BODY, CLEAN_TITLE];
    await Deno.mkdir(join(p.dir, "samples"));
    for (const [i, t] of clean.entries()) await p.write(`samples/${i}`, t);
    await p.write("hidden", HIDDEN_SAMPLES.find((t) => t.includes("\u200b"))!);
    const script = `for i in $(seq 0 ${clean.length - 1}); do scan "samples/$i"; done\nscan hidden`;
    const locales: Record<string, string>[] = [{ LC_ALL: "en_US.UTF-8" }, {
      LC_ALL: "",
      LC_CTYPE: "",
      LANG: "C.UTF-8",
    }];
    for (const env of locales) {
      const out = await verdicts(p, script, env);
      assertEquals(
        out.lines,
        [...clean.map(() => "0 "), "1 hidden"],
        `${JSON.stringify(env)}\n${out.stderr}`,
      );
    }
  } finally {
    await p.cleanup();
  }
});

Deno.test("secret-scan.sh: a quick action early in a long text is refused, never a scan that could not run", async () => {
  const p = await project("gitlab");
  try {
    // grep stops at the first match; read through a pipe, the writer's early exit made the
    // scan report "could not run" (2) under pipefail instead of the refusal.
    await p.write("long.md", "/close\n" + "plain line of text\n".repeat(200_000));
    const r = await p.run("secret-scan.sh", ["--no-clean", "long.md"]);
    assertEquals([r.code, r.stderr.split(":")[0]], [1, "REFUSED quick-action"]);
  } finally {
    await p.cleanup();
  }
});

/**
 * A CR is folded to a control character as the file is read, the way a NUL is, so one mechanism
 * refuses it as `hidden` on every OS. Git Bash's `$(...)` drops only the CR at the very end of what
 * it captures (`jq_crlf_test.ts`), which `read_bytes`' trailing `x` already keeps; a CR at a line
 * end can still be lost to a reader that takes CRLF for a line end. The scan runs here under a
 * `grep` that drops every CR it reads, so these verdicts hold only through the fold, on POSIX too.
 * A quick action that only a CR puts at the start of a line therefore reads as `hidden`, and is
 * refused all the same.
 */
Deno.test("secret-scan.sh refuses a CR as hidden, a quick action behind one included", async () => {
  const p = await project("gitlab");
  try {
    const texts = ["x\r/label ~bug", "a\r\nb\r\n", "a\rb"];
    for (const [i, t] of texts.entries()) await p.write(`cr${i}`, t);
    await crBlindGrep(join(p.dir, "crblind"));
    const out = await verdicts(p, texts.map((_, i) => `scan cr${i}`).join("\n"), {
      PATH: `${join(p.dir, "crblind")}${Deno.build.os === "windows" ? ";" : ":"}${
        Deno.env.get("PATH")
      }`,
    });
    assertEquals(out.lines, texts.map(() => "1 hidden"), out.stderr);
    assertEquals(await Deno.stat(join(p.dir, "crblind", "ran")).then(() => true), true);
    // The fold itself, as the bytes the scan reads.
    const fold = await p.sh(
      ". .specnaut/scripts/bash/_report_text.sh; s=$(read_bytes cr <cr1); printf '%q' \"$s\"",
    );
    assertEquals(fold.stdout, "$'a\\001\\nb\\001\\nx'", fold.stderr);
  } finally {
    await p.cleanup();
  }
});
