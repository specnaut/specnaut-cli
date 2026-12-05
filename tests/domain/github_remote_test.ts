import { assertEquals } from "@std/assert";
import { githubRepoOf, parseGithubRepoFromRemote } from "../../src/domain/github_remote.ts";

/**
 * A repository is read off a remote's URL strictly: github.com in one of git's three forms, an
 * owner and a name and nothing else.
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
