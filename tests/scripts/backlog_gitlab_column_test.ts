import { assertEquals, assertStringIncludes } from "@std/assert";
import { project } from "./backlog_tracker_fixture.ts";
import { documented, fill, ok } from "./backlog_doc.ts";

/**
 * GitLab's **column** row puts the column in a URL's query, `labels=Status::<col>`. Encoding a
 * space alone leaves any other reserved character to break the query, so the row names the whole
 * percent-encoding and the jq form that prints it. The column comes from the plan, through that
 * form, into the read — what reaches `glab` is the encoded label.
 */
Deno.test("gitlab column: the column is percent-encoded by the row's jq @uri form", async () => {
  const p = await project("gitlab");
  try {
    const encode = await ok(
      p,
      fill(documented("gitlab", "jq -rn --arg c '<column>' '$c | @uri'"), {
        "<column>": "In progress",
      }),
    );
    const col = encode.stdout.replace(/\r?\n$/, "");
    assertEquals(col, "In%20progress");
    const r = await ok(
      p,
      "set -o pipefail; " + fill(
        documented(
          "gitlab",
          `glab api "projects/<path>/issues?state=opened&labels=Status::<col>&per_page=100" --paginate | jq '.[].iid'`,
        ),
        { "<path>": "acme%2Fmy-app", "<col>": col },
      ),
    );
    assertStringIncludes(r.calls, "issues?state=opened&labels=Status::In%20progress&per_page=100");
    assertEquals(r.stdout.replaceAll("\r\n", "\n"), "5\n105\n");
  } finally {
    await p.cleanup();
  }
});
