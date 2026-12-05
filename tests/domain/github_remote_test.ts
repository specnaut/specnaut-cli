import { assertEquals, assertThrows } from "@std/assert";
import {
  githubRepoOf,
  parseGithubRepoFromRemote,
  remoteRepo,
} from "../../src/domain/github_remote.ts";

/**
 * A PR number is looked up in the repository it is fetched from, so that repository is read off
 * its remote's one URL strictly: github.com in one of git's three forms, an owner and a name and
 * nothing else.
 */

const ACME = { owner: "acme", name: "my-app" };

Deno.test("the three forms name github.com's owner and name, with or without .git or a closing slash", () => {
  for (
    const url of [
      "https://github.com/acme/my-app",
      "https://github.com/acme/my-app.git",
      "ssh://git@github.com/acme/my-app.git",
      "ssh://git@github.com:22/acme/my-app",
      "git@github.com:acme/my-app.git",
      "git@github.com:acme/my-app",
      "https://github.com/acme/my-app/",
      "git@github.com:acme/my-app.git/",
      "https://GitHub.com/acme/my-app",
    ]
  ) {
    assertEquals(githubRepoOf(url), ACME, url);
  }
  assertEquals(githubRepoOf("https://github.com/a-1/x.y_z"), { owner: "a-1", name: "x.y_z" });
});

Deno.test("any other host, user part, segment, query, escape or name is no repository", () => {
  for (
    const url of [
      "https://gitlab.example.com/acme/my-app.git",
      "https://github.com.example.com/acme/my-app",
      "https://github.com@example.com/acme/my-app",
      "https://x@github.com/acme/my-app",
      "https://github.com:443/acme/my-app",
      "http://github.com/acme/my-app",
      "ssh://acme@github.com/acme/my-app",
      "ssh://git@github.com:2222/acme/my-app",
      "acme@github.com:acme/my-app",
      "git@github.com:/acme/my-app",
      "https://github.com/acme/my-app/extra",
      "https://github.com/acme/my-app//",
      "https://github.com/acme",
      "https://github.com/acme/my-app?x=1",
      "https://github.com/acme/my-app#x",
      "https://github.com/acme/my%2Dapp",
      "https://github.com/acme/..",
      "https://github.com/acme/.",
      "https://github.com/acme/..git",
      "https://github.com/acme/my-app\n",
      "https://github.com/acme/my\tapp",
      "https://github.com/-acme/my-app",
      "https://github.com/ac--me/my-app",
      `https://github.com/${"a".repeat(40)}/my-app`,
      `https://github.com/acme/${"a".repeat(101)}`,
      "https://GitHub.com.example.com/acme/my-app",
      "not a url",
      "",
    ]
  ) {
    assertEquals(githubRepoOf(url), null, JSON.stringify(url));
  }
});

Deno.test("init's backlog stub reads owner/name off the same parser", () => {
  assertEquals(parseGithubRepoFromRemote("git@github.com:acme/my-app.git"), "acme/my-app");
  assertEquals(parseGithubRepoFromRemote("https://gitlab.example.com/acme/my-app"), null);
});

Deno.test("the remote's repository needs its one URL, and a github.com one", () => {
  const url = "https://github.com/acme/my-app.git";
  const github = { base: "https://example.com/", prefix: "https://github.com/" };
  assertEquals(remoteRepo("origin", [url], []), ACME);
  assertEquals(remoteRepo("origin", [url], [{ base: "x", prefix: "https://example.com/" }]), ACME);
  assertThrows(() => remoteRepo("origin", [], []), Error, "remote origin has no URL");
  assertThrows(() => remoteRepo("origin", [url, url], []), Error, "remote origin has 2 URLs");
  assertThrows(() => remoteRepo("origin", [url], [github]), Error, "insteadOf");
  assertThrows(() => remoteRepo("origin", [url], [{ base: "x", prefix: "" }]), Error, "insteadOf");
  assertThrows(
    () => remoteRepo("origin", ["https://example.com/acme/my-app"], []),
    Error,
    "not a github.com repository",
  );
});

/** A `url.<base>.insteadOf` setting rewriting `prefix` to `base`. */
const rewrite = (prefix: string | null, base = "https://github.com/") => ({ base, prefix });

Deno.test("a URL a prefix rewrites to github.com names the rewritten repository", () => {
  assertEquals(remoteRepo("origin", ["gh:acme/my-app"], [rewrite("gh:")]), ACME);
  const kept = [rewrite("gh:", "https://GitHub.com/Acme/my.")];
  assertEquals(remoteRepo("origin", ["gh:app"], kept), { owner: "Acme", name: "my.app" });
});

Deno.test("the longest prefix wins, and the URL is rewritten once", () => {
  const longest = [rewrite("gh:"), rewrite("gh:acme/", "https://github.com/other/")];
  for (const rewrites of [longest, [...longest].reverse()]) {
    assertEquals(remoteRepo("origin", ["gh:acme/my-app"], rewrites), {
      owner: "other",
      name: "my-app",
    });
  }
  const chain = [rewrite("ab:", "https://github.com/acme/"), {
    base: "https://github.com/other/",
    prefix: "https://github.com/acme/",
  }];
  assertEquals(remoteRepo("origin", ["ab:my-app"], chain), ACME);
});

Deno.test("a rewrite this reading could disagree with git on is a throw", () => {
  const url = ["gh:acme/my-app"];
  const tie = [rewrite("gh:"), rewrite("gh:", "https://github.com/other/")];
  assertThrows(() => remoteRepo("origin", url, tie), Error, "insteadOf");
  assertEquals(remoteRepo("origin", url, [rewrite("gh:"), rewrite("gh:")]), ACME);
  for (const prefix of [null, ""]) {
    assertThrows(
      () => remoteRepo("origin", url, [rewrite("gh:"), rewrite(prefix)]),
      Error,
      "prefix",
    );
  }
  const elsewhere = [rewrite("gh:", "https://gitlab.example.com/")];
  assertThrows(() => remoteRepo("origin", url, elsewhere), Error, "not a github.com repository");
  assertThrows(() => remoteRepo("origin", [...url, ...url], [rewrite("gh:")]), Error, "2 URLs");
});

Deno.test("a prefix is compared in its exact letter case", () => {
  const upper = () => remoteRepo("origin", ["GH:acme/my-app"], [rewrite("gh:")]);
  assertThrows(upper, Error, "not a github.com repository");
});
