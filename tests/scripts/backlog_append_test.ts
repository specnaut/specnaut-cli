import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { project } from "./backlog_tracker_fixture.ts";
import { documented, fill, scanned } from "./backlog_doc.ts";

/**
 * An append sends the old body and the new text as one body, so the scan judges that combined
 * file — the bytes sent are the bytes judged — and a refusal sends nothing. GitLab answers a
 * missing description as `null`, which must append to nothing, never to the word "null".
 */

const APPEND = "More detail.\n";

const GITHUB =
  "gh issue view <n> --repo <repo> --json body --jq .body > <d>/old.md && cat <d>/old.md <d>/append.md > <d>/body.md && bash .specnaut/scripts/backlog/secret-scan.sh <d>/body.md && gh issue edit <n> --repo <repo> --body-file <d>/body.md";
const GITLAB =
  `glab api "projects/<path>/issues/<n>" | jq -r '.description // ""' > <d>/old.md && cat <d>/old.md <d>/append.md > <d>/body.md && bash .specnaut/scripts/backlog/secret-scan.sh <d>/body.md && jq -n --rawfile b <d>/body.md '{description: $b}' | glab api -X PUT "projects/<path>/issues/<n>" -H "Content-Type: application/json" --input - | jq .iid`;

const run = async (backend: "github" | "gitlab", command: string, oldBody: string) => {
  const p = await project(backend);
  try {
    await scanned(p, "work", { "append.md": APPEND });
    const v = { "<repo>": "acme/my-app", "<path>": "acme%2Fmy-app", "<n>": "5", "<d>": "work" };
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
