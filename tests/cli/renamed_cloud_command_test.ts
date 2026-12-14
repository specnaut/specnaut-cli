import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { parseArgs } from "../../src/cli/parser.ts";
import { HELP } from "../../src/cli/help.ts";
import { run } from "../../src/main.ts";

// `specnaut cloud …` became `specnaut project …`, and the backend value `cloud`
// became `project`. The old spellings are refused with the new one named, not
// parsed into anything a handler would run.

Deno.test("`specnaut cloud <sub>` is refused, naming `specnaut project <sub>`", () => {
  for (const sub of ["login", "logout", "orgs", "board", "token"]) {
    const intent = parseArgs(["cloud", sub, "--api-url", "https://api.example.com"]);
    assertEquals(intent.kind, "renamed", sub);
    assert(intent.kind === "renamed");
    assertStringIncludes(intent.message, `specnaut project ${sub}`);
  }
  const bare = parseArgs(["cloud"]);
  assertEquals(bare.kind, "renamed");
});

Deno.test("`specnaut project <sub>` parses as the old cloud subcommands did", () => {
  for (const sub of ["login", "logout", "orgs", "board", "token"] as const) {
    assertEquals(parseArgs(["project", sub]), { kind: "project", sub, apiUrl: null });
  }
  assertEquals(parseArgs(["login"]), { kind: "project", sub: "login", apiUrl: null });
});

Deno.test("`cloud` passed to --backlog or --spec-backend is refused, naming `project`", () => {
  const cases: Array<[string[], string]> = [
    [["init", "demo", "--backlog", "cloud"], "--backlog project"],
    [["init", "demo", "--spec-backend", "cloud"], "--spec-backend project"],
    [["upgrade", "--backlog", "cloud"], "--backlog project"],
  ];
  for (const [argv, named] of cases) {
    const intent = parseArgs(argv);
    assertEquals(intent.kind, "renamed", argv.join(" "));
    assert(intent.kind === "renamed");
    assertStringIncludes(intent.message, named);
  }
  assertEquals(parseArgs(["init", "demo", "--backlog", "project"]).kind, "init");
  assertEquals(parseArgs(["upgrade", "--backlog", "project"]).kind, "upgrade");
});

Deno.test("--help lists `specnaut project` and never `specnaut cloud`", () => {
  assertStringIncludes(HELP, "specnaut project login");
  assertEquals(/specnaut cloud/i.test(HELP), false);
});

Deno.test("a renamed command exits non-zero with one line on stderr", async () => {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.join(" "));
  let code: number;
  try {
    code = await run(["cloud", "token"]);
  } finally {
    console.error = original;
  }
  assertEquals(code !== 0, true);
  assertEquals(lines.length, 1, lines.join("\n"));
  assertStringIncludes(lines[0], "specnaut project token");
});
