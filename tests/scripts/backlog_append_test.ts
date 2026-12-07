import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { type Project, project } from "./backlog_tracker_fixture.ts";
import { documented, fill, scanned } from "./backlog_doc.ts";

/**
 * An append sends the old body and the new text as one body, so the scan judges that combined
 * file — the bytes sent are the bytes judged — and a refusal sends nothing. GitLab answers a
 * missing description as `null`, which must append to nothing, never to the word "null".
 */

const APPEND = "More detail.\n";

const GITHUB =
  'gh issue view <n> --repo <repo> --json body --jq .body > <d>/old.md && cat <d>/old.md <d>/append.md > <d>/body.md && [ "$(bash .specnaut/scripts/backlog/secret-scan.sh <d>/body.md)" = CLEAN ] && gh issue edit <n> --repo <repo> --body-file <d>/body.md';
const GITLAB =
  `glab api "projects/<path>/issues/<n>" | jq -r '.description // ""' | tr -d '\\r' > <d>/old.md && cat <d>/old.md <d>/append.md > <d>/body.md && [ "$(bash .specnaut/scripts/backlog/secret-scan.sh <d>/body.md)" = CLEAN ] && jq -n --rawfile b <d>/body.md '{description: $b}' | glab api -X PUT "projects/<path>/issues/<n>" -H "Content-Type: application/json" --input - | jq .iid`;

const CLOUD =
  `bash .specnaut/scripts/backlog/request.sh GET '/tasks?projectKey={project}&number=<n>' | jq -r '.task.body // ""' | tr -d '\\r' > <d>/old.md && cat <d>/old.md <d>/append.md > <d>/body.md && [ "$(bash .specnaut/scripts/backlog/secret-scan.sh <d>/body.md)" = CLEAN ] && jq -n --arg k <key> --argjson n <n> --rawfile b <d>/body.md '{projectKey: $k, number: $n, body: $b}' > <d>/req.json && bash .specnaut/scripts/backlog/request.sh PATCH /tasks < <d>/req.json >/dev/null`;

const run = async (
  backend: "github" | "gitlab" | "cloud",
  command: string,
  oldBody: string,
  prepare?: (p: Project) => Promise<void>,
) => {
  const p = await project(backend);
  try {
    await scanned(p, "work", { "append.md": APPEND });
    await prepare?.(p);
    const v = {
      "<repo>": "acme/my-app",
      "<path>": "acme%2Fmy-app",
      "<key>": "K",
      "<n>": "5",
      "<d>": "work",
    };
    const r = await p.sh("set -o pipefail; " + fill(documented(backend, command), v), {
      FAKE_OLD_BODY: oldBody,
    });
    return { ...r, sent: r.raw + r.bodies.join("") };
  } finally {
    await p.cleanup();
  }
};

Deno.test("github append: the combined body is scanned, then sent", async () => {
  const r = await run("github", GITHUB, "Old body.");
  assertEquals(r.code, 0, r.stderr);
  assertStringIncludes(
    r.calls,
    "gh\tissue\tedit\t5\t--repo\tacme/my-app\t--body-file\twork/body.md",
  );
  assertStringIncludes(r.sent, `Old body.\n${APPEND}`);
});

Deno.test("github append: an old body the scan refuses sends nothing", async () => {
  const r = await run("github", GITHUB, "Old <!-- note --> body.");
  assertEquals(r.code, 1);
  assertEquals(r.stderr.trim(), "REFUSED hidden");
  assert(!r.calls.includes("issue\tedit"), r.calls);
});

Deno.test("gitlab append: a missing description appends to nothing, and the combined body is scanned", async () => {
  const sent = await run("gitlab", GITLAB, "");
  assertEquals(sent.code, 0, sent.stderr);
  assertEquals(JSON.parse(sent.bodies[0]), { description: `\n${APPEND}` });
  const refused = await run("gitlab", GITLAB, "/close");
  assertEquals(refused.code, 1);
  assertEquals(refused.stderr.trim(), "REFUSED quick-action");
  assert(!refused.calls.includes("-X\tPUT"), refused.calls);
});

Deno.test("cloud append: the combined body is scanned, then sent; a task with no body appends to nothing", async () => {
  const sent = await run("cloud", CLOUD, "Old body.\nSecond line.");
  assertEquals(sent.code, 0, sent.stderr);
  assertStringIncludes(sent.calls, "-X\tPATCH\thttp://127.0.0.1:9/api/v1/tasks");
  assertEquals(JSON.parse(sent.bodies[0]), {
    projectKey: "K",
    number: 5,
    body: `Old body.\nSecond line.\n${APPEND}`,
  });
  const empty = await run("cloud", CLOUD, "");
  assertEquals(empty.code, 0, empty.stderr);
  assertEquals(JSON.parse(empty.bodies[0]).body, `\n${APPEND}`);
});

Deno.test("cloud append: an old body the scan refuses sends nothing", async () => {
  const r = await run("cloud", CLOUD, "Old <!-- note --> body.");
  assertEquals(r.code, 1);
  assertEquals(r.stderr.trim(), "REFUSED hidden");
  assert(!r.calls.includes("PATCH"), r.calls);
  assertEquals(r.bodies, []);
});

/**
 * cli#848: the GitLab and Cloud appends write the old body with `jq -r … > <d>/old.md`. Windows CI
 * observed that its jq writes CRLF there; Git for Windows' bash then hid those CRs from the scan,
 * so the body went out with them, where any other OS would have refused it as `hidden`. The
 * documented read strips the CR (`tr -d '\r'`). Each append runs twice: with the jq on PATH (the
 * observation, on every OS CI runs) and through a shim that turns jq's line ends into CRLF (the
 * Windows case, on every OS); the shim leaves a mark, so a run it did not reach is red.
 */
const CRLF_JQ = `#!/usr/bin/env bash
set -o pipefail
: >>"$(dirname "$0")/ran"
"$REAL_JQ" "$@" | awk '{ sub(/\\r$/, ""); printf "%s\\r\\n", $0 }'
`;

for (const crlf of [false, true]) {
  const how = crlf ? "a jq that writes CRLF" : "the jq on PATH";
  for (const [backend, command] of [["gitlab", GITLAB], ["cloud", CLOUD]] as const) {
    Deno.test(`${backend} append, ${how}: an old body of several lines reaches old.md with no CR, and is sent`, async () => {
      const p = await project(backend);
      const old = "## Why\n\nFirst line.\nSecond line.";
      try {
        await scanned(p, "work", { "append.md": APPEND });
        if (crlf) {
          await Deno.mkdir(join(p.dir, "crlf"));
          await p.write("crlf/jq", CRLF_JQ);
        }
        const v = { "<path>": "acme%2Fmy-app", "<key>": "K", "<n>": "5", "<d>": "work" };
        const shim = crlf
          ? 'chmod +x crlf/jq; REAL_JQ=$(command -v jq); export REAL_JQ; PATH="$PWD/crlf:$PATH"; '
          : "";
        const r = await p.sh(shim + "set -o pipefail; " + fill(documented(backend, command), v), {
          FAKE_OLD_BODY: old,
        });
        assertEquals(r.code, 0, r.stderr);
        if (crlf) await p.read("crlf/ran"); // throws when the shim never ran
        const written = await p.read("work/old.md");
        assertEquals(written.includes("\r"), false, "old.md holds a CR");
        assertEquals(written, `${old}\n`);
        const sent = JSON.parse(r.bodies[0]);
        assertEquals(backend === "gitlab" ? sent.description : sent.body, `${old}\n${APPEND}`);
      } finally {
        await p.cleanup();
      }
    });
  }
}

Deno.test("an append is sent only on the scan's CLEAN line: an empty or cut-short scanner sends nothing", async () => {
  const scanner = ".specnaut/scripts/backlog/secret-scan.sh";
  const cuts: [string, (t: string) => string][] = [
    ["empty", () => ""],
    ["cut before its final scan_hard", (t) => t.slice(0, t.lastIndexOf('scan_hard "$text"'))],
  ];
  const cases = [
    ["github", GITHUB, "issue\tedit"],
    ["gitlab", GITLAB, "-X\tPUT"],
    ["cloud", CLOUD, "PATCH"],
  ] as const;
  for (const [backend, command, send] of cases) {
    for (const [name, cut] of cuts) {
      const r = await run(backend, command, "Old body.", async (p) => {
        const whole = await p.read(scanner);
        assert(whole.includes('scan_hard "$text"'), "the scanner has no final scan_hard to cut");
        await p.write(scanner, cut(whole));
      });
      assert(r.code !== 0, `${backend}, ${name}: exit ${r.code}`);
      assert(!r.calls.includes(send), `${backend}, ${name}: ${r.calls}`);
    }
  }
});
