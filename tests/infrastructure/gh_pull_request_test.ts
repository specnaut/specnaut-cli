import { assertEquals, assertRejects } from "@std/assert";
import { join } from "@std/path";
import type { SubprocessRunner } from "../../src/application/ports.ts";
import { githubRepoOf } from "../../src/domain/github_remote.ts";
import { GhPullRequests, PR_FACTS_QUERY } from "../../src/infrastructure/gh_pull_request.ts";
import { UntrustedGit } from "../../src/infrastructure/untrusted_git.ts";

/**
 * A PR number is looked up in the repository it is fetched from: `origin`'s, read off its one URL
 * through the hardened git, and handed to `gh` as plain fields, never left to `gh` to find from
 * where it was started.
 */

/** A `gh` that answers `stdout` with `code`; the command lines it was given, in `ran`. */
function gh(stdout: string, code = 0, ran: string[][] = []): SubprocessRunner {
  return {
    run: (cmd, args) =>
      Promise.resolve(void ran.push([cmd, ...args])).then(() => ({
        code,
        stdout,
        stderr: code === 0 ? "" : "HTTP 401: Bad credentials\nmore",
      })),
  };
}

const FACTS = { authorAssociation: "MEMBER", headRefOid: "a".repeat(40), isCrossRepository: false };
const BODY = JSON.stringify({ data: { repository: { pullRequest: FACTS } } });
const ORIGIN = "https://github.com/acme/my-app.git";

/**
 * `fn` given the hardened git of a new repository whose config holds each `[key, value]`, its home
 * the repository's own folder: no setting of the user's own reaches the case.
 */
async function inRepo<T>(config: [string, string][], fn: (git: UntrustedGit) => Promise<T>) {
  const dir = await Deno.realPath(await Deno.makeTempDir({ prefix: "gh-pull-request-" }));
  const git = (...args: string[]) => new Deno.Command("git", { args, cwd: dir }).output();
  try {
    await git("init", "-q");
    for (const [key, value] of config) await git("config", "--add", key, value);
    const home = (name: string) => /^(HOME|XDG_CONFIG_HOME)$/.test(name) ? dir : Deno.env.get(name);
    return await fn(new UntrustedGit(dir, dir, home));
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

const origin = (url = ORIGIN): [string, string] => ["remote.origin.url", url];

Deno.test("the PR's facts come from origin's repository, named in plain fields", async () => {
  const ran: string[][] = [];
  await inRepo([origin()], async (git) => {
    assertEquals(await new GhPullRequests(gh(BODY, 0, ran), git).facts(12), FACTS);
  });
  assertEquals(ran, [[
    "gh",
    "api",
    "graphql",
    "--hostname",
    "github.com",
    "-f",
    `query=${PR_FACTS_QUERY}`,
    "-f",
    "owner=acme",
    "-f",
    "repo=my-app",
    "-F",
    "number=12",
  ]]);
  const fields = ran[0].filter((a) => !a.startsWith("query="));
  assertEquals(fields.filter((a) => a.includes("{")), [], "no field gh fills in itself");
  for (const field of ["authorAssociation", "headRefOid", "isCrossRepository"]) {
    assertEquals(PR_FACTS_QUERY.includes(field), true, field);
  }
});

Deno.test("another remote beside origin is never the one asked about", async () => {
  const ran: string[][] = [];
  const upstream: [string, string] = ["remote.upstream.url", "git@github.com:other/fork.git"];
  await inRepo(
    [upstream, origin(), ["remote.zzz.url", "https://github.com/z/z"]],
    (git) => new GhPullRequests(gh(BODY, 0, ran), git).facts(3),
  );
  assertEquals(ran[0].filter((a) => /^(owner|repo)=/.test(a)), ["owner=acme", "repo=my-app"]);
});

Deno.test("no origin, two URLs, a URL rewritten off github.com or a foreign URL is a throw, gh never asked", async () => {
  const cases: [[string, string][], string][] = [
    [[["remote.upstream.url", ORIGIN]], "remote origin has no URL"],
    [[origin(), origin("https://github.com/acme/other.git")], "remote origin has 2 URLs"],
    [[origin(), ["url.https://example.com/.insteadOf", "https://github.com/"]], "insteadOf"],
    [[origin(), ["url.x.insteadOf", ""]], "insteadOf"],
    [[origin("https://example.com/acme/my-app.git")], "not a github.com repository"],
  ];
  for (const [config, why] of cases) {
    const ran: string[][] = [];
    await inRepo(
      config,
      (git) => assertRejects(() => new GhPullRequests(gh(BODY, 0, ran), git).facts(12), Error, why),
    );
    assertEquals(ran, [], why);
  }
});

/** The URL git fetches `origin` from in `dir`, with no setting of the user's own read. */
async function fetchedFrom(dir: string): Promise<string> {
  const none = join(dir, "no-config");
  const env = {
    HOME: dir,
    XDG_CONFIG_HOME: dir,
    GIT_CONFIG_GLOBAL: none,
    GIT_CONFIG_NOSYSTEM: "1",
  };
  const args = ["ls-remote", "--get-url", "origin"];
  const out = await new Deno.Command("git", { args, cwd: dir, env }).output();
  return new TextDecoder().decode(out.stdout).trim();
}

const insteadOf = (base: string, prefix: string): [string, string] => [
  `url.${base}.insteadOf`,
  prefix,
];

/** Each config, and the `owner/name` the PR is looked up in. */
const REWRITTEN: [[string, string][], string][] = [
  [[origin("gh:acme/my-app"), insteadOf("https://github.com/", "gh:")], "acme/my-app"],
  [[
    origin("gh:acme/my-app"),
    insteadOf("https://github.com/", "gh:"),
    insteadOf("https://github.com/other/", "gh:acme/"),
  ], "other/my-app"],
  [[
    origin("ab:my-app"),
    insteadOf("https://github.com/acme/", "ab:"),
    insteadOf("https://github.com/other/", "https://github.com/acme/"),
  ], "acme/my-app"],
  [[origin("gh:app"), insteadOf("https://GitHub.com/Acme/my.", "gh:")], "Acme/my.app"],
  [[origin(), insteadOf("https://example.com/", "https://gitlab.example.com/")], "acme/my-app"],
  [[origin(), ["url.https://example.com/.pushInsteadOf", "https://github.com/"]], "acme/my-app"],
];

Deno.test("the PR is looked up in the repository git fetches origin from, as insteadOf rewrites it", async () => {
  for (const [config, expected] of REWRITTEN) {
    const ran: string[][] = [];
    const git = await inRepo(config, async (git) => {
      await new GhPullRequests(gh(BODY, 0, ran), git).facts(12);
      return githubRepoOf(await fetchedFrom(git.cwd));
    });
    const asked = ran[0].filter((a) => /^(owner|repo)=/.test(a)).map((a) => a.split("=")[1]);
    assertEquals(asked.join("/"), expected, expected);
    assertEquals(git === null ? null : `${git.owner}/${git.name}`, expected, `git: ${expected}`);
  }
});

Deno.test("an insteadOf key with no value is a throw, gh never asked", async () => {
  const ran: string[][] = [];
  await inRepo([origin()], async (git) => {
    await Deno.writeTextFile(join(git.cwd, ".git", "config"), '[url "x"]\n\tinsteadOf\n', {
      append: true,
    });
    const facts = () => new GhPullRequests(gh(BODY, 0, ran), git).facts(12);
    await assertRejects(facts, Error, "holds no prefix");
  });
  assertEquals(ran, []);
});

Deno.test("a config value that is no UTF-8 is a throw, gh never asked", async () => {
  const ran: string[][] = [];
  const bytes = [...new TextEncoder().encode('[url "x"]\n\tinsteadOf = gh:'), 0xff, 0x0a];
  await inRepo([origin()], async (git) => {
    await Deno.writeFile(join(git.cwd, ".git", "config"), new Uint8Array(bytes), { append: true });
    await assertRejects(() => new GhPullRequests(gh(BODY, 0, ran), git).facts(12), TypeError);
  });
  assertEquals(ran, []);
});

Deno.test("an answer naming no PR is no facts, and a failed or unreadable one is a throw", async () => {
  await inRepo([origin()], async (git) => {
    for (const body of ['{"data":{"repository":{"pullRequest":null}}}', '{"data":null}', "{}"]) {
      assertEquals(await new GhPullRequests(gh(body), git).facts(12), null, body);
    }
    await assertRejects(
      () => new GhPullRequests(gh("", 1), git).facts(12),
      Error,
      "gh exited 1: HTTP 401: Bad credentials",
    );
    await assertRejects(() => new GhPullRequests(gh("not json"), git).facts(12), Error, "JSON");
  });
});

Deno.test("outside a repository the lookup is a throw, and gh is not asked", async () => {
  const dir = await Deno.makeTempDir({ prefix: "gh-pull-request-none-" });
  try {
    const ran: string[][] = [];
    const forge = new GhPullRequests(gh(BODY, 0, ran), new UntrustedGit(join(dir, "none")));
    await assertRejects(() => forge.facts(12), Error, "git config");
    assertEquals(ran, []);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
