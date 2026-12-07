// cli#878: a shell script Specnaut scaffolds is run by /bin/sh or bash, which stop on the first
// `\r`. Under `core.autocrlf=true` (Git for Windows' default) git checks every text file out with
// CRLF unless a `.gitattributes` says otherwise, so each folder of scripts carries its own, nested
// one: git applies it to that folder only, and the project's root `.gitattributes` is never edited.
//
// A sweep, not a list: every harness, every install option, every script in the bundle. The verdict
// is git's own: each harness's `.gitattributes` files are laid out in a repository and
// `git check-attr` is asked what applies to each script, so a later line undoing a rule, or a
// pattern that misses a file, fails here as it would in a checkout.

import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { HARNESSES } from "../../../src/cli/harnesses.ts";
import { everyBundleOption } from "../../../src/application/bundle_options.ts";
import { CORE_BUNDLE } from "../../../src/templates_bundle.ts";

/** What a script is, by name: the interpreters a shipped script could be written for. */
const SCRIPT = /\.(sh|awk|jq|py)$/;

/** The environment git gets: no inherited `GIT_*`, no system or global config. */
function gitEnv(home: string): Record<string, string> {
  const env = Object.fromEntries(
    Object.entries(Deno.env.toObject()).filter(([k]) => !k.toUpperCase().startsWith("GIT_")),
  );
  return { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(home, "gitconfig") };
}

/** Runs git in `cwd` with `stdin` fed to it; throws on a non-zero exit. */
async function git(cwd: string, args: string[], stdin = ""): Promise<string> {
  const child = new Deno.Command("git", {
    args,
    cwd,
    env: gitEnv(cwd),
    clearEnv: true,
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  const writer = child.stdin.getWriter();
  await writer.write(new TextEncoder().encode(stdin));
  await writer.close();
  const out = await child.output();
  const dec = new TextDecoder();
  assertEquals(out.code, 0, `git ${args.join(" ")}: ${dec.decode(out.stderr)}`);
  return dec.decode(out.stdout);
}

/** One harness over every install option: its scripts, and its `.gitattributes` files. */
function scripts(harness: (typeof HARNESSES)[number]) {
  const swept = new Set<string>();
  const rules = new Map<string, string>();
  for (const opts of everyBundleOption()) {
    for (const [dest, file] of Object.entries(harness.mapBundle(CORE_BUNDLE, opts))) {
      if (dest.endsWith("/.gitattributes")) {
        const seen = rules.get(dest);
        if (seen !== undefined && seen !== file.content) throw new Error(`${dest} varies`);
        rules.set(dest, file.content);
      } else if (SCRIPT.test(dest) || file.executable) swept.add(dest);
    }
  }
  return { swept: [...swept].sort(), rules };
}

/** `path` -> its `text` and `eol` as git resolves them, with `rules` laid out in a repository. */
async function attributes(rules: Map<string, string>, paths: string[]) {
  const repo = await Deno.makeTempDir({ prefix: "specnaut-line-endings-" });
  try {
    await git(repo, ["init", "-q"]);
    for (const [dest, content] of rules) {
      await Deno.mkdir(join(repo, dest, ".."), { recursive: true });
      await Deno.writeTextFile(join(repo, dest), content);
    }
    const out = await git(repo, ["check-attr", "--stdin", "text", "eol"], paths.join("\n"));
    const byPath = new Map<string, string[]>();
    for (const line of out.split("\n").filter((l) => l !== "")) {
      const [path, name, value] = line.split(": ");
      byPath.set(path, [...byPath.get(path) ?? [], `${name}=${value}`]);
    }
    return byPath;
  } finally {
    await Deno.remove(repo, { recursive: true });
  }
}

/**
 * Each script that a checkout would not keep LF, as `<harness> <path>: <attributes>`. LF means
 * `eol=lf`, or `-text`: git converts nothing there, and Specnaut writes LF (`.specnaut/hooks/`
 * keeps its bytes so for the hashes SHA256SUMS pins, cli#679).
 */
async function notLf(): Promise<string[]> {
  const out: string[] = [];
  for (const harness of HARNESSES) {
    const { swept, rules } = scripts(harness);
    const byPath = await attributes(rules, swept);
    for (const dest of swept) {
      const got = byPath.get(dest) ?? [];
      if (!got.includes("eol=lf") && !got.includes("text=unset")) {
        out.push(`${harness.key} ${dest}: ${got.join(" ")}`);
      }
    }
  }
  return out;
}

Deno.test("git keeps every script a harness scaffolds LF on checkout", async () => {
  const claude = scripts(HARNESSES.find((h) => h.key === "claude")!).swept;
  for (const dest of [".claude/hooks/run-hook.sh", ".claude/scripts/dispatch-agent.sh"]) {
    assert(claude.includes(dest), `the sweep never reached ${dest}`);
  }
  assertEquals(await notLf(), []);
});
