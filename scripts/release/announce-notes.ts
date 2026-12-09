/**
 * The release notes of a GitHub Release, rendered for the announcement mail as HTML and as plain
 * text. Pure: no I/O.
 *
 * The notes are what `scripts/gen-changelog.ts` writes, and they quote commit subjects and PR
 * bodies, so they are untrusted. This reads only the Markdown that file produces (headings,
 * paragraphs, `-` lists, fenced code, bold, inline code, links, and the `<details>` wrapper around
 * the internal changes) and escapes every character of the text. Only an http(s) URL becomes a
 * link: a mail client may follow any other scheme, `javascript:` included.
 */

import { COLOR, FONT, MONO } from "./announce-style.ts";

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "code"; text: string };

const TEXT_STYLE = `${FONT}font-size:15px;line-height:1.6;color:${COLOR.ink};`;
const STYLE = {
  h2: `${FONT}margin:24px 0 8px;font-size:20px;line-height:1.3;color:${COLOR.ink};`,
  h3: `${FONT}margin:20px 0 8px;font-size:17px;line-height:1.3;color:${COLOR.ink};`,
  p: `${TEXT_STYLE}margin:0 0 12px;`,
  ul: `${TEXT_STYLE}margin:0 0 12px;padding-left:20px;`,
  li: "margin:0 0 6px;",
  pre: `${MONO}margin:0 0 12px;padding:12px;font-size:13px;line-height:1.5;color:${COLOR.card};` +
    `background-color:${COLOR.ink};border-radius:8px;white-space:pre-wrap;word-break:break-word;`,
  code: `${MONO}font-size:13px;padding:1px 4px;background-color:${COLOR.subtle};border-radius:4px;`,
  a: `color:${COLOR.link};text-decoration:underline;`,
};

/** Text safe in an HTML element or a double-quoted attribute. */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const LIST_ITEM = /^[-*] +(.*)$/;
const FENCE = /^```/;

/** The fenced code opening at `lines[i]`, and the index of its closing fence. */
function readFence(lines: string[], i: number): [Block, number] {
  const code: string[] = [];
  while (++i < lines.length && !FENCE.test(lines[i].trim())) code.push(lines[i]);
  return [{ kind: "code", text: code.join("\n") }, i];
}

/** The list starting at `lines[i]`, and the index of its last line. */
function readList(lines: string[], i: number): [Block, number] {
  const items = [lines[i].trim().match(LIST_ITEM)![1]];
  // An item's wrapped lines are indented; a new item, a blank or another block ends it.
  while (
    i + 1 < lines.length && (LIST_ITEM.test(lines[i + 1].trim()) || /^ +\S/.test(lines[i + 1]))
  ) {
    const next = lines[++i].trim();
    const item = next.match(LIST_ITEM);
    if (item) items.push(item[1]);
    else items[items.length - 1] += ` ${next}`;
  }
  return [{ kind: "list", items }, i];
}

/** The notes as blocks. The `<details>` wrapper goes; its summary stays, as a paragraph. */
function parseNotes(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const heading = line.match(/^(#{1,6}) +(.*)$/);
    const summary = line.match(/^<summary>(.*)<\/summary>$/i);
    let block: Block | null = null;
    if (FENCE.test(line)) [block, i] = readFence(lines, i);
    else if (LIST_ITEM.test(line)) [block, i] = readList(lines, i);
    else if (heading) block = { kind: "heading", level: heading[1].length, text: heading[2] };
    else if (summary) block = { kind: "paragraph", text: summary[1] };
    else if (line !== "" && !/^<\/?details>$/i.test(line)) {
      para.push(line);
      continue;
    }
    if (para.length) blocks.push({ kind: "paragraph", text: para.join(" ") });
    para = [];
    if (block) blocks.push(block);
  }
  if (para.length) blocks.push({ kind: "paragraph", text: para.join(" ") });
  return blocks;
}

/** Inline code, bold, a Markdown link, or a bare http(s) URL. */
const INLINE =
  /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|(https?:\/\/[^\s<>()]+)/gi;
const WEB = /^https?:\/\//i;

type Inline = {
  text: (s: string) => string;
  code: (s: string) => string;
  bold: (s: string) => string;
  link: (label: string, url: string) => string;
};

function inline(s: string, as: Inline): string {
  let out = "";
  let at = 0;
  for (const m of s.matchAll(INLINE)) {
    out += as.text(s.slice(at, m.index));
    at = m.index! + m[0].length;
    const [, code, bold, label, url, bare] = m;
    if (code !== undefined) out += as.code(code);
    else if (bold !== undefined) out += as.bold(inline(bold, as));
    else if (label !== undefined) {
      // A label is text: a URL written in it must not become a link inside the link.
      const shown = inline(label, { ...as, link: (text) => text });
      out += WEB.test(url) ? as.link(shown, url) : shown;
    } else {
      // Sentence punctuation after a bare URL is not part of it.
      const href = bare.replace(/[.,;:!?]+$/, "");
      out += as.link(as.text(href), href) + as.text(bare.slice(href.length));
    }
  }
  return out + as.text(s.slice(at));
}

const HTML: Inline = {
  text: escapeHtml,
  code: (s) => `<code style="${STYLE.code}">${escapeHtml(s)}</code>`,
  bold: (s) => `<strong>${s}</strong>`,
  link: (label, url) => `<a href="${escapeHtml(url)}" style="${STYLE.a}">${label}</a>`,
};

const TEXT: Inline = {
  text: (s) => s,
  code: (s) => s,
  bold: (s) => s,
  link: (label, url) => label === url ? url : `${label} (${url})`,
};

/** The notes as HTML blocks with inline styles, every character of the text escaped. */
export function notesHtml(markdown: string): string {
  return parseNotes(markdown).map((b) => {
    const html = (s: string) => inline(s, HTML);
    switch (b.kind) {
      case "heading": {
        const tag = b.level <= 2 ? "h2" : "h3";
        return `<${tag} style="${STYLE[tag]}">${html(b.text)}</${tag}>`;
      }
      case "paragraph":
        return `<p style="${STYLE.p}">${html(b.text)}</p>`;
      case "list":
        return `<ul style="${STYLE.ul}">` +
          b.items.map((i) => `<li style="${STYLE.li}">${html(i)}</li>`).join("") + "</ul>";
      case "code":
        return `<pre style="${STYLE.pre}">${escapeHtml(b.text)}</pre>`;
    }
  }).join("\n");
}

/** The notes as plain text: the words and the URLs, no markup. */
export function notesText(markdown: string): string {
  return parseNotes(markdown).map((b) => {
    const text = (s: string) => inline(s, TEXT);
    switch (b.kind) {
      case "heading":
        return text(b.text);
      case "paragraph":
        return text(b.text);
      case "list":
        return b.items.map((i) => `- ${text(i)}`).join("\n");
      case "code":
        return b.text.split("\n").map((l) => `    ${l}`).join("\n");
    }
  }).join("\n\n");
}
