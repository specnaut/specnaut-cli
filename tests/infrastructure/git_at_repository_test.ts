import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { atRepository } from "../../src/infrastructure/git_at_repository.ts";
import { UNTRUSTED_GIT_FLAGS } from "../../src/infrastructure/untrusted_git_flags.ts";

/**
 * git starts outside the tree and is pointed at its repository with `-C <dir>` first, so every
 * relative answer is the one it gives started there; a call that addresses no repository carries
 * none, so a folder that is not there cannot fail it.
 */

/** An absolute folder on this platform: `-C` is given one, a relative `dir` resolved first. */
const DIR = Deno.build.os === "windows" ? "C:\\r" : "/r";
const FLAGS = [...UNTRUSTED_GIT_FLAGS, "--no-lazy-fetch", "-c", "core.quotePath=false"];

Deno.test("a call that addresses a repository carries -C <dir> first", () => {
  for (
    const args of [
      ["rev-parse", "HEAD"],
      [...FLAGS, "config", "--get-regexp", "^remote\\..*\\.url$"],
      ["remote", "get-url", "origin"],
      ["init", "--quiet"],
      [...UNTRUSTED_GIT_FLAGS, "fetch", "--quiet", "--", "https://example.com/r", "x:y"],
      ["-c", "version", "rev-parse"],
    ]
  ) {
    assertEquals(atRepository(DIR, args), ["-C", DIR, ...args], args.join(" "));
  }
  assertEquals(atRepository("r", ["rev-parse"]), ["-C", join(Deno.cwd(), "r"), "rev-parse"]);
});

Deno.test("a call that addresses none carries no -C", () => {
  for (
    const args of [
      ["version"],
      ["--version"],
      [...UNTRUSTED_GIT_FLAGS, "version"],
      [...UNTRUSTED_GIT_FLAGS, "init", "--bare", "--quiet", "--template=", "--", "/cache/x"],
    ]
  ) {
    assertEquals(atRepository(DIR, args), args, args.join(" "));
  }
});
