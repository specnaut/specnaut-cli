import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { type Project, project } from "./backlog_tracker_fixture.ts";
import { documented, fill, planned, scanned } from "./backlog_doc.ts";
import { writeCrlfJq } from "./crlf_jq.ts";

/**
 * An append sends the old body and the new text as one body, so the scan judges that combined
 * file, as sent, with `--no-clean`: it rewrites no old body, and a refusal sends nothing. GitLab
 * answers a missing description as `null`, which must append to nothing, never to the word "null".
 * Each row sets `pipefail` itself, so every run here starts without it.
 */

const APPEND = "More detail.\n";
const V = {
  "<repo>": "acme/my-app",
  "<path>": "acme%2Fmy-app",
  "<key>": "K",
  "<l>": "work/line-1.json",
};
const T = '"$(jq -j .target <l>)"';
const SCAN =
  '[ "$(bash .specnaut/scripts/backlog/secret-scan.sh --no-clean <d>/body.md)" = CLEAN ]';

const GITHUB =
  `set -o pipefail && gh issue view ${T} --repo <repo> --json body --jq .body | tr -d '\\r' > <d>/old.md && cat <d>/old.md <d>/append.md > <d>/body.md && ${SCAN} && gh issue edit ${T} --repo <repo> --body-file <d>/body.md`;
const GITLAB =
  `set -o pipefail && glab api "projects/<path>/issues/$(jq -j .target <l>)" | jq -r '.description // ""' | tr -d '\\r' > <d>/old.md && cat <d>/old.md <d>/append.md > <d>/body.md && ${SCAN} && jq -n --rawfile b <d>/body.md '{description: $b}' | glab api -X PUT "projects/<path>/issues/$(jq -j .target <l>)" -H "Content-Type: application/json" --input - | jq .iid`;

const PROJECT =
  `set -o pipefail && bash .specnaut/scripts/backlog/request.sh GET "/tasks?projectKey={project}&number=$(jq -j .target <l>)" | jq -r '.task.body // ""' | tr -d '\\r' > <d>/old.md && cat <d>/old.md <d>/append.md > <d>/body.md && ${SCAN} && jq --arg k <key> --rawfile b <d>/body.md '{projectKey: $k, number: .target, body: $b}' <l> > <d>/req.json && bash .specnaut/scripts/backlog/request.sh PATCH /tasks < <d>/req.json >/dev/null`;

/**
 * Runs a documented append row in a fresh project, after `before` (a PATH change) and with no
 * `set -o pipefail` of its own; returns what it sent, and `old.md` as the row wrote it.
 */
const run = async (
  backend: "github" | "gitlab" | "project",
  command: string,
  oldBody: string,
  prepare?: (p: Project) => Promise<void>,
  before = "",
) => {
  const p = await project(backend);
  try {
    await scanned(p, "work", { "append.md": APPEND });
    await planned(p, "work", [{ op: "edit", target: 5, append: APPEND }]);
    await prepare?.(p);
    const r = await p.sh(before + fill(documented(backend, command), { ...V, "<d>": "work" }), {
      FAKE_OLD_BODY: oldBody,
    });
    const old = await p.read("work/old.md").catch(() => null);
    const ran = await p.read("shim/ran").then(() => true, () => false);
    return { ...r, sent: r.raw + r.bodies.join(""), old, ran };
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
  assert(r.stderr.startsWith("REFUSED hidden: "), r.stderr);
  assert(!r.calls.includes("issue\tedit"), r.calls);
});

Deno.test("gitlab append: a missing description appends to nothing, and the combined body is scanned", async () => {
  const sent = await run("gitlab", GITLAB, "");
  assertEquals(sent.code, 0, sent.stderr);
  assertEquals(JSON.parse(sent.bodies[0]), { description: `\n${APPEND}` });
  const refused = await run("gitlab", GITLAB, "/close");
  assertEquals(refused.code, 1);
  assert(refused.stderr.startsWith("REFUSED quick-action: "), refused.stderr);
  assert(!refused.calls.includes("-X\tPUT"), refused.calls);
});

Deno.test("project append: the combined body is scanned, then sent; a task with no body appends to nothing", async () => {
  const sent = await run("project", PROJECT, "Old body.\nSecond line.");
  assertEquals(sent.code, 0, sent.stderr);
  assertStringIncludes(sent.calls, "-X\tPATCH\thttp://127.0.0.1:9/api/v1/tasks");
  assertEquals(JSON.parse(sent.bodies[0]), {
    projectKey: "K",
    number: 5,
    body: `Old body.\nSecond line.\n${APPEND}`,
  });
  const empty = await run("project", PROJECT, "");
  assertEquals(empty.code, 0, empty.stderr);
  assertEquals(JSON.parse(empty.bodies[0]).body, `\n${APPEND}`);
});

Deno.test("project append: an old body the scan refuses sends nothing", async () => {
  const r = await run("project", PROJECT, "Old <!-- note --> body.");
  assertEquals(r.code, 1);
  assert(r.stderr.startsWith("REFUSED hidden: "), r.stderr);
  assert(!r.calls.includes("PATCH"), r.calls);
  assertEquals(r.bodies, []);
});

/**
 * cli#848: the GitLab and Specnaut Project appends write the old body with `jq -r … > <d>/old.md`. Windows CI
 * observed that its jq writes CRLF there; Git for Windows' bash then hid those CRs from the scan,
 * so the body went out with them, where any other OS would have refused it as `hidden`. The
 * documented read strips the CR (`tr -d '\r'`). Each append runs twice: with the jq on PATH (the
 * observation, on every OS CI runs) and through `crlf_jq.ts`'s shim (the Windows case, on every
 * OS), which leaves a mark, so a run it did not reach is red.
 */
const CRLF_SHIM = async (p: Project) => {
  await Deno.mkdir(join(p.dir, "shim"));
  await writeCrlfJq(join(p.dir, "shim"));
};

for (const crlf of [false, true]) {
  const how = crlf ? "a jq that writes CRLF" : "the jq on PATH";
  for (const [backend, command] of [["gitlab", GITLAB], ["project", PROJECT]] as const) {
    Deno.test(`${backend} append, ${how}: an old body of several lines reaches old.md with no CR, and is sent`, async () => {
      const old = "## Why\n\nFirst line.\nSecond line.";
      const r = crlf
        ? await run(backend, command, old, CRLF_SHIM, 'PATH="$PWD/shim:$PATH"; ')
        : await run(backend, command, old);
      assertEquals(r.code, 0, r.stderr);
      assertEquals(r.ran, crlf, "the CRLF shim ran, or did not, as asked");
      assertEquals(r.old, `${old}\n`);
      const sent = JSON.parse(r.bodies[0]);
      assertEquals(backend === "gitlab" ? sent.description : sent.body, `${old}\n${APPEND}`);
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
    ["project", PROJECT, "PATCH"],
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

/**
 * An append's old-body read feeds a pipe. Without `pipefail` a failed read leaves `old.md` empty,
 * the chain goes on, and the new text alone replaces the body. The row must not lean on a
 * `set -o pipefail` stated elsewhere: `run` prepends none, and here the read fails.
 */
const FAILED_READ = {
  github: ["gh", '"$1 $2" = "issue view"', "issue\tedit"],
  gitlab: ["glab", '"$1" = api && "$2" != -X', "-X\tPUT"],
  project: ["curl", '" $* " = *" -X GET "*', "PATCH"],
} as const;

for (
  const [backend, command] of [["github", GITHUB], ["gitlab", GITLAB], [
    "project",
    PROJECT,
  ]] as const
) {
  Deno.test(`${backend} append: a failed old-body read sends nothing, with no pipefail set beforehand`, async () => {
    const [tool, read, send] = FAILED_READ[backend];
    const shim = `#!/usr/bin/env bash
if [[ ${read} ]]; then echo "stand-in: the read failed" >&2; exit 1; fi
exec "$FAKE_ROOT/bin/${tool}" "$@"
`;
    const r = await run(backend, command, "Old body.", async (p) => {
      await Deno.mkdir(join(p.dir, "fail"));
      await p.write(`fail/${tool}`, shim);
    }, 'chmod +x fail/*; PATH="$PWD/fail:$PATH"; ');
    assertStringIncludes(r.stderr, "stand-in: the read failed");
    assert(r.code !== 0, `exit ${r.code}`);
    assert(!r.calls.includes(send), r.calls);
    assertEquals(r.bodies, []);
  });
}

/**
 * A body written in GitHub's browser editor is stored with CRLF line endings (seen on public
 * issues through the REST API, `.body | od -c`), and the scan refuses any CR as `hidden`: unread,
 * every append to such an issue would fall back to a comment. The row reads it through
 * `tr -d '\r'`, as the GitLab and Specnaut Project rows do.
 */
Deno.test("github append: an old body stored with CRLF reaches old.md with LF, and is sent", async () => {
  const r = await run("github", GITHUB, "## Why\r\n\r\nFirst line.\r\nSecond line.");
  assertEquals(r.code, 0, r.stderr);
  assertStringIncludes(r.calls, "gh\tissue\tedit\t5");
  assertStringIncludes(r.sent, `## Why\n\nFirst line.\nSecond line.\n${APPEND}`);
  assertEquals(r.old, "## Why\n\nFirst line.\nSecond line.\n");
  assert(!r.sent.includes("\r"), "a CR was sent");
});
