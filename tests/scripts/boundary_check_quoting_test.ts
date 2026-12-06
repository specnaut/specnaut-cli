// cli#828: `boundary-check.sh` prints every value read from `boundaries.yml` and every path it
// reports through `c_quoted`, the size ratchet's quoting: printed raw, an escape sequence or a C1
// byte in one would act on the terminal. The reader refuses a C0 byte in a config line, so a
// value plants a C1 character (CSI, U+009B); a path plants an ESC.
//
// Every case requires the escaped spelling, which only the quoting can print, and no raw control
// byte anywhere in the output. Windows takes no control character in a file name.

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { dirname, fromFileUrl, join } from "@std/path";
import { BOUNDARIES_CONFIG_PATH } from "../../src/domain/constitution_paths.ts";
import { quoted, run } from "./size_ratchet_fixture.ts";
import { UNREADABLE_OK } from "./script_runner.ts";
import { bashPath } from "../templates/hooks/hook_sandbox.ts";

const SCRIPT = bashPath(fromFileUrl(
  new URL("../../templates/core/specnaut/scripts/bash/boundary-check.sh", import.meta.url),
));
const CSI = "\u009b";
const VIOLATION = 'export const a = 1;\nimport x from "web-framework";\n';

/**
 * How a check is run: bash's own flags, what is done to the repository once committed, and which
 * of the check's two reads of a file a `grep` shim refuses (`grepShim`).
 */
type How = { flags?: string[]; prepare?: (dir: string) => Promise<void>; shim?: "-q" | "-n" };

/** Every repository a case made, so the last test can say each was removed (cli#833). */
const made: string[] = [];

/** A committed repo in `dir` holding `files` and a `boundaries.yml` of single-quoted entries. */
async function commitRepo(dir: string, files: Record<string, string>, lists: string) {
  await run("git", ["init", "-q"], dir);
  for (const [path, content] of Object.entries({ "README.md": "a project\n", ...files })) {
    await Deno.mkdir(dirname(join(dir, path)), { recursive: true });
    await Deno.writeTextFile(join(dir, path), content);
  }
  await Deno.mkdir(join(dir, ".specnaut"));
  await Deno.writeTextFile(join(dir, BOUNDARIES_CONFIG_PATH), lists);
  await run("git", ["add", "-A"], dir);
  await run("git", ["commit", "-q", "-m", "init"], dir);
}

const list = (key: string, values: string[]) =>
  `${key}:\n${values.map((v) => `  - '${v}'\n`).join("")}`;

/** The check run over a committed repo holding `files`; the repo is removed whatever happens. */
async function check(
  files: Record<string, string>,
  domain: string[],
  forbid: string[],
  how: How = {},
) {
  const dir = await Deno.makeTempDir({ prefix: "boundary-quoting-" });
  made.push(dir);
  try {
    await commitRepo(dir, files, list("domain", domain) + list("forbid", forbid));
    await how.prepare?.(dir);
    const args = [...how.flags ?? [], SCRIPT];
    const r = how.shim ? await shimmed(how.shim, args, dir) : await run("bash", args, dir);
    const out = r.stdout + r.stderr;
    assert(!out.includes("\x1b") && !out.includes(CSI), out);
    return { ...r, out };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

// Printed with printf: under `xpg_echo`, `echo` would turn the escaped `\033` back into ESC.
for (const flags of [[], ["-O", "xpg_echo"]]) {
  Deno.test(
    `a violation names its path and its pattern escaped${
      flags.length ? ` under ${flags.join(" ")}` : ""
    }`,
    {
      ignore: Deno.build.os === "windows",
    },
    async () => {
      const path = "src/domain/x\x1b[2J.ts";
      const pattern = `from "web-framework"(${CSI})?`;
      const r = await check({ [path]: VIOLATION }, ["src/domain"], [pattern], { flags });
      assertEquals(r.code, 1, r.out);
      assertStringIncludes(r.stderr, `${quoted(path)}:2: ${quoted(pattern)}`);
      assertStringIncludes(r.stderr, '"src/domain/x\\033[2J.ts":2:');
    },
  );
}

const ESCAPED = "src/domain/x\x1b[2J.ts";

/**
 * A `grep` before the real one on PATH that refuses the check's `-a` read holding `read` as GNU
 * grep refuses a file it cannot open: the name, raw, on stderr, and exit 2. Every other call runs
 * the real one.
 */
async function grepShim(dir: string, read: string): Promise<string> {
  const real = new TextDecoder().decode(
    (await new Deno.Command("bash", { args: ["-c", "command -v grep"] }).output()).stdout,
  ).trim();
  const bin = join(dir, ".shim");
  await Deno.mkdir(bin);
  const refuse = `for a; do :; done; printf 'grep: %s: Permission denied\\n' "$a" >&2; exit 2`;
  const body = `#!/bin/sh\ncase " $* " in *" -a "*"${read} "*) ${refuse} ;; esac\n`;
  await Deno.writeTextFile(join(bin, "grep"), `${body}exec '${real}' "$@"\n`, { mode: 0o755 });
  return bin;
}

/** bash run with `args` in `dir`, a shim refusing `read` first on its PATH. */
async function shimmed(read: string, args: string[], dir: string) {
  const PATH = `${await grepShim(dir, read)}:${Deno.env.get("PATH")}`;
  const out = await new Deno.Command("bash", { args, cwd: dir, env: { PATH } }).output();
  const d = new TextDecoder();
  return { code: out.code, stdout: d.decode(out.stdout), stderr: d.decode(out.stderr) };
}

// grep's own message names the file raw: it goes nowhere, and the check names the file escaped,
// on either read. A file made unreadable is refused the same way.
Deno.test("a file grep cannot read is named escaped, and grep's own error never printed", {
  ignore: Deno.build.os === "windows", // no Windows file name holds an escape
}, async () => {
  for (const shim of ["-q", "-n"] as const) {
    const r = await check({ [ESCAPED]: VIOLATION }, ["src/domain"], ["web-framework"], { shim });
    assertEquals(r.code, 2, `${shim}: ${r.out}`);
    assertStringIncludes(r.stderr, '"src/domain/x\\033[2J.ts": grep could not read it (exit 2)');
  }
  if (!UNREADABLE_OK) return; // root reads every file
  const unreadable = (dir: string) => Deno.chmod(join(dir, ESCAPED), 0o000);
  const r = await check({ [ESCAPED]: VIOLATION }, ["src/domain"], ["web-framework"], {
    prepare: unreadable,
  });
  assertEquals(r.code, 2, r.out);
  assertStringIncludes(r.stderr, '"src/domain/x\\033[2J.ts": grep could not read it');
});

// Last, so it sees every case above: a repository left behind is one per run, forever.
Deno.test("every repository a case created is removed", {
  ignore: Deno.build.os === "windows",
}, async () => {
  assert(made.length > 0, "no case ran");
  for (const dir of made) {
    const left = await Deno.lstat(dir).then(() => true, (e) => {
      if (e instanceof Deno.errors.NotFound) return false;
      throw e;
    });
    assertEquals(left, false, `${dir} was left behind`);
  }
});
