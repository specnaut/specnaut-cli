import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { notesHtml, notesText } from "../../scripts/release/announce-notes.ts";

/**
 * The release announcement renders the GitHub Release body as HTML and as plain text. The body is
 * generated from commit subjects and PR bodies, so it is untrusted text: every character of it is
 * escaped, and only an http(s) URL ever becomes a link.
 */

const SAMPLE = [
  "## What's changed in v1.2.0",
  "",
  "### Highlights",
  "",
  "**Boards page.** The list reads every page,",
  "past the first `200` tasks.",
  "",
  "### Features",
  "",
  "- Add a `--json` flag",
  "- Read [the guide](https://example.com/guide) first",
  "",
  "```prompt",
  "Run `acme sync` <now>.",
  "```",
  "",
  "<details>",
  "<summary>1 internal change</summary>",
  "",
  "- Move a helper",
  "",
  "</details>",
  "",
  "**Full changelog:** https://github.com/acme/my-app/compare/v1.1.0...v1.2.0",
].join("\n");

Deno.test("headings, paragraphs, lists and code blocks become HTML blocks", () => {
  const html = notesHtml(SAMPLE);
  assert(/<h2 [^>]*>What&#39;s changed in v1\.2\.0<\/h2>/.test(html), html);
  assert(/<h3 [^>]*>Highlights<\/h3>/.test(html), html);
  // A paragraph's wrapped lines are one paragraph.
  assertStringIncludes(html, "<strong>Boards page.</strong> The list reads every page, past the");
  assert(/<code [^>]*>200<\/code>/.test(html), html);
  assert(/<ul [^>]*><li [^>]*>Add a <code [^>]*>--json<\/code> flag<\/li>/.test(html), html);
  assert(/<pre [^>]*>Run `acme sync` &lt;now&gt;\.<\/pre>/.test(html), html);
});

Deno.test("the details wrapper is dropped and its summary kept as text", () => {
  const html = notesHtml(SAMPLE);
  assert(!html.includes("details"), html);
  assert(!/summary/i.test(html.replace("1 internal change", "")), html);
  assertStringIncludes(html, "1 internal change");
  assertStringIncludes(html, "Move a helper");
});

Deno.test("markup in the notes is escaped, never rendered", () => {
  const html = notesHtml(
    '- Fix <script>alert("x")</script> & <img src=x onerror=alert(1)>\n\n# <b>Head</b>',
  );
  assert(!/<script|<img|<b>/i.test(html), html);
  assertStringIncludes(html, "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp;");
  assertStringIncludes(html, "&lt;img src=x onerror=alert(1)&gt;");
  assertStringIncludes(html, "&lt;b&gt;Head&lt;/b&gt;");
});

Deno.test("http and https links become links, with the URL escaped in the attribute", () => {
  const html = notesHtml(SAMPLE + '\n\nSee [docs](https://example.com/a?b=1&c="2").');
  assert(/<a href="https:\/\/example\.com\/guide" [^>]*>the guide<\/a>/.test(html), html);
  assert(
    /<a href="https:\/\/github\.com\/acme\/my-app\/compare\/v1\.1\.0\.\.\.v1\.2\.0" /.test(html),
    "a bare URL is linked",
  );
  assertStringIncludes(html, 'href="https://example.com/a?b=1&amp;c=&quot;2&quot;"');
  assertStringIncludes(notesHtml("Go to http://example.com/x."), 'href="http://example.com/x"');
});

Deno.test("a link whose label is a URL is one link, never a link inside a link", () => {
  const html = notesHtml(
    "See [https://example.com/a](https://example.com/b) and **[x](https://e.test)**",
  );
  assertEquals(html.match(/<a /g)?.length, 2, html);
  assert(
    /<a href="https:\/\/example\.com\/b" [^>]*>https:\/\/example\.com\/a<\/a>/.test(html),
    html,
  );
  assertStringIncludes(notesText("[https://e.test/x](https://e.test/x)"), "https://e.test/x");
  assertEquals(notesText("[https://e.test/x](https://e.test/x)"), "https://e.test/x");
});

Deno.test("a link with any other scheme stays text", () => {
  for (const url of ["javascript:alert(1)", "data:text/html,x", "vbscript:x", "file:///etc"]) {
    const html = notesHtml(`Click [here](${url}) now`);
    assert(!html.includes("<a "), `${url} became a link: ${html}`);
    assertStringIncludes(html, "Click here now");
  }
  assert(!notesHtml("JAVASCRIPT:alert(1) and ftp://x.test/y").includes("<a "));
});

Deno.test("the plain-text part keeps the words and the URLs, without markup", () => {
  const text = notesText(SAMPLE);
  assertStringIncludes(text, "What's changed in v1.2.0");
  assertStringIncludes(text, "Boards page. The list reads every page, past the first 200 tasks.");
  assertStringIncludes(text, "- Add a --json flag");
  assertStringIncludes(text, "- Read the guide (https://example.com/guide) first");
  assertStringIncludes(text, "    Run `acme sync` <now>.");
  assertStringIncludes(text, "1 internal change");
  assert(!/<\/?(details|summary)>|\*\*|##/.test(text), text);
  assertEquals(notesText("[x](javascript:alert(1))"), "x");
});
