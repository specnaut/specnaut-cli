import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  CHANGELOG_URL,
  MASCOT_URL,
  type Release,
  renderMail,
} from "../../scripts/release/announce-mail.ts";

/**
 * The announcement mail for one CLI release: its subject, the layout around the notes, the button
 * to the GitHub Release, the changelog link, the mascot, and a plain-text part.
 */

const RELEASE: Release = {
  tag: "v1.2.0",
  url: "https://github.com/acme/my-app/releases/tag/v1.2.0",
  prerelease: false,
  notes: "### Features\n\n- Add a <b>bold</b> flag\n\n**Full changelog:** https://example.com/c",
};

Deno.test("the subject names the CLI and the version, and says when it is a prerelease", () => {
  assertEquals(renderMail(RELEASE).subject, "Specnaut CLI v1.2.0 is out");
  const rc = renderMail({ ...RELEASE, tag: "v1.3.0-rc.1", prerelease: true });
  assertEquals(rc.subject, "Specnaut CLI v1.3.0-rc.1 is out (prerelease)");
  assertStringIncludes(rc.html, "Prerelease");
  assertStringIncludes(rc.text, "prerelease");
});

Deno.test("the primary button opens the release, and a secondary link the site changelog", () => {
  const { html } = renderMail(RELEASE);
  assertEquals(CHANGELOG_URL, "https://specnaut.com/changelog");
  const button = html.match(/<a href="([^"]+)"[^>]*>View the release<\/a>/);
  assertEquals(button?.[1], RELEASE.url);
  // Outlook paints a table cell, not a padded link: the colour sits on the cell.
  assert(/<td [^>]*bgcolor="#F59E6C"[^>]*>\s*<a href="https:\/\/github\.com/.test(html), html);
  assert(new RegExp(`<a href="${CHANGELOG_URL}"[^>]*>[^<]*changelog[^<]*</a>`, "i").test(html));
  // Both are targets a finger can hit: the button cell is 44 px tall, the link padded.
  assert(/<td [^>]*height="44"[^>]*bgcolor="#F59E6C"/.test(html), "the button is under 44 px");
  assert(new RegExp(`<a href="${CHANGELOG_URL}" style="[^"]*padding:12px`).test(html), html);
});

Deno.test("the mascot is the email-safe PNG at 160 px, with alt text", () => {
  const { html } = renderMail(RELEASE);
  assertEquals(MASCOT_URL, "https://specnaut.com/assets/crew/captain-email.png");
  const img = html.match(/<img [^>]*>/)?.[0] ?? "";
  assertStringIncludes(img, `src="${MASCOT_URL}"`);
  assertStringIncludes(img, 'width="160"');
  assert(/alt="[^"]{8,}"/.test(img), img);
});

Deno.test("the layout is a table at most 600 px wide, light, and fits 375 px", () => {
  const { html } = renderMail(RELEASE);
  assertStringIncludes(
    html,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
  );
  assertStringIncludes(html, '<meta name="color-scheme" content="light">');
  assertStringIncludes(html, "max-width:600px");
  const widths = [...html.matchAll(/width="(\d+)"/g)].map((m) => Number(m[1]));
  assert(widths.includes(600) && widths.every((w) => w <= 600), `widths: ${widths}`);
  assert(!/<(style|script|link)\b/i.test(html), "a block a mail client strips, or runs");
});

Deno.test("the notes are rendered and escaped, in the HTML and the text part", () => {
  const { html, text } = renderMail(RELEASE);
  assertStringIncludes(html, "Add a &lt;b&gt;bold&lt;/b&gt; flag");
  assert(!html.includes("<b>bold</b>"));
  assertStringIncludes(text, "- Add a <b>bold</b> flag");
  assertStringIncludes(text, `View the release: ${RELEASE.url}`);
  assertStringIncludes(text, CHANGELOG_URL);
  assert(!/<[a-z]+[ >]/i.test(text.replace("<b>bold</b>", "")), "markup in the text part");
});

Deno.test("a tag or URL holding markup cannot break out of the layout", () => {
  const evil = renderMail({ ...RELEASE, tag: 'v1"<x>', url: 'https://e.test/"><script>' });
  assert(!/<x>|<script>/.test(evil.html), evil.html);
  assertStringIncludes(evil.html, "v1&quot;&lt;x&gt;");
});
