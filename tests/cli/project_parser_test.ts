import { assertEquals } from "@std/assert";
import { parseArgs } from "../../src/cli/parser.ts";

Deno.test("parseArgs: project login", () => {
  assertEquals(parseArgs(["project", "login"]), {
    kind: "project",
    sub: "login",
    apiUrl: null,
  });
});

Deno.test("parseArgs: project login --api-url", () => {
  assertEquals(parseArgs(["project", "login", "--api-url", "https://x.example.com"]), {
    kind: "project",
    sub: "login",
    apiUrl: "https://x.example.com",
  });
});

Deno.test("parseArgs: project token (script-facing)", () => {
  assertEquals(parseArgs(["project", "token", "--api-url", "https://x.example.com"]), {
    kind: "project",
    sub: "token",
    apiUrl: "https://x.example.com",
  });
});

Deno.test("parseArgs: project logout", () => {
  assertEquals(parseArgs(["project", "logout"]), {
    kind: "project",
    sub: "logout",
    apiUrl: null,
  });
});

Deno.test("parseArgs: project orgs", () => {
  assertEquals(parseArgs(["project", "orgs"]), {
    kind: "project",
    sub: "orgs",
    apiUrl: null,
  });
});

Deno.test("parseArgs: project board --api-url", () => {
  assertEquals(parseArgs(["project", "board", "--api-url", "https://x.example.com"]), {
    kind: "project",
    sub: "board",
    apiUrl: "https://x.example.com",
  });
});

Deno.test("parseArgs: top-level `login` is an alias for `project login`", () => {
  assertEquals(parseArgs(["login"]), {
    kind: "project",
    sub: "login",
    apiUrl: null,
  });
});

Deno.test("parseArgs: top-level `login --api-url`", () => {
  assertEquals(parseArgs(["login", "--api-url", "https://x.example.com"]), {
    kind: "project",
    sub: "login",
    apiUrl: "https://x.example.com",
  });
});

Deno.test("parseArgs: unknown project subcommand → unknown", () => {
  assertEquals(parseArgs(["project", "wat"]), { kind: "unknown", received: "project wat" });
});

Deno.test("parseArgs: bare project → unknown", () => {
  assertEquals(parseArgs(["project"]), { kind: "unknown", received: "project" });
});
