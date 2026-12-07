import { assertEquals, assertStringIncludes } from "@std/assert";
import { project } from "./backlog_tracker_fixture.ts";
import { answer, ghIssue } from "./read_items_fixture.ts";

Deno.test("GitHub item records read organization project fields alongside local fields", async () => {
  const p = await project("github");
  try {
    const fixture = ghIssue({ body: "Synthetic backlog record." });
    const issue = fixture.data.repository.issue;
    const [card] = issue.projectItems.nodes;
    issue.labels.nodes = [{ name: "size:M" }];
    const projected = {
      field: { name: "Priority" },
      issueFieldValue: { name: "P1" },
    };
    await answer(p, 4, {
      data: {
        repository: {
          issue: {
            ...issue,
            projectItems: {
              nodes: [{
                ...card,
                fieldValues: {
                  nodes: [
                    { field: { name: "Status" }, issueFieldValue: { name: "Backlog" } },
                    ...card.fieldValues.nodes,
                    projected,
                    { ...projected, issueFieldValue: null },
                    { ...projected, issueFieldValue: {} },
                  ],
                },
              }],
            },
          },
        },
      },
    });
    const result = await p.run("item-record.sh", ["4"]);
    assertEquals(result.code, 0, result.stderr);
    const { priorities, sizes, status } = JSON.parse(result.stdout);
    assertEquals(priorities, ["P1"]);
    assertEquals(sizes, ["M"]);
    assertEquals(status, "Ready");
    const calls = await p.read("calls.log");
    assertStringIncludes(calls, "... on ProjectV2ItemIssueFieldValue");
    assertStringIncludes(calls, "... on IssueFieldSingleSelectValue { name }");
  } finally {
    await p.cleanup();
  }
});
