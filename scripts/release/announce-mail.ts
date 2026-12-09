/**
 * The announcement mail for one published CLI release: subject, HTML and plain text. Pure: no I/O.
 *
 * Mail clients strip `<style>` blocks and ignore most layout CSS, so the layout is nested tables
 * with inline styles, at most 600 px wide and fluid below it, so it reads at 375 px. The palette is
 * DESIGN.md's light one, declared `color-scheme: light`: a client that forces dark mode inverts a
 * light mail more legibly than a dark one. The button's colour sits on its table cell, the one
 * thing Outlook paints; its text is the darkest neutral, since white on the accent is too faint.
 */

import { escapeHtml, notesHtml, notesText } from "./announce-notes.ts";
import { COLOR, FONT } from "./announce-style.ts";

export const SENDER = { address: "release@specnaut.com", name: "Specnaut" };
export const MASCOT_URL = "https://specnaut.com/assets/crew/captain-email.png";
export const CHANGELOG_URL = "https://specnaut.com/changelog";

export type Release = { tag: string; url: string; prerelease: boolean; notes: string };
type Mail = { subject: string; html: string; text: string };

const { ink: INK, muted: MUTED, accent: ACCENT } = COLOR;

function subjectFor(r: Release): string {
  return `Specnaut CLI ${r.tag} is out${r.prerelease ? " (prerelease)" : ""}`;
}

/** The primary button: 12 px above and below a 20 px line, the 44 px a finger needs. */
function button(url: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">` +
    `<tr><td align="center" height="44" bgcolor="${ACCENT}" ` +
    `style="border-radius:8px;padding:12px 24px;">` +
    `<a href="${escapeHtml(url)}" style="${FONT}font-size:16px;line-height:20px;font-weight:700;` +
    `color:${INK};text-decoration:none;display:inline-block;">View the release</a>` +
    `</td></tr></table>`;
}

function htmlPart(r: Release, subject: string): string {
  const title = escapeHtml(`Specnaut CLI ${r.tag} is out`);
  const badge = r.prerelease
    ? `<p style="${FONT}margin:0 0 8px;font-size:13px;font-weight:700;color:${MUTED};` +
      `text-transform:uppercase;letter-spacing:1px;">Prerelease</p>`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${COLOR.page};color-scheme:light;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.page}" style="background-color:${COLOR.page};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.card}" style="width:100%;max-width:600px;table-layout:fixed;background-color:${COLOR.card};border:1px solid ${COLOR.border};border-radius:12px;">
<tr><td align="center" style="padding:32px 24px 8px;">
<img src="${MASCOT_URL}" width="160" alt="The Specnaut captain, the crew's pixel-art mascot" style="display:block;width:160px;max-width:100%;height:auto;border:0;">
</td></tr>
<tr><td align="center" style="padding:8px 24px 0;">
${badge}<h1 style="${FONT}margin:0 0 8px;font-size:26px;line-height:1.3;color:${INK};">${title}</h1>
<p style="${FONT}margin:0 0 20px;font-size:15px;line-height:1.6;color:${MUTED};">Here is what is new in this release.</p>
${button(r.url)}
<p style="${FONT}margin:8px 0 0;font-size:14px;line-height:1.6;"><a href="${CHANGELOG_URL}" style="display:inline-block;padding:12px 8px;color:${COLOR.link};text-decoration:underline;">Every release, on the site changelog</a></p>
</td></tr>
<tr><td style="padding:24px;word-break:break-word;overflow-wrap:anywhere;">
<div style="border-top:1px solid ${COLOR.subtle};padding-top:8px;">
${notesHtml(r.notes)}
</div>
</td></tr>
<tr><td align="center" style="${FONT}padding:0 24px 24px;font-size:13px;line-height:1.6;color:${MUTED};">
You get this mail because you maintain Specnaut.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

function textPart(r: Release): string {
  return [
    `Specnaut CLI ${r.tag} is out${r.prerelease ? " - a prerelease" : ""}`,
    `View the release: ${r.url}\nEvery release, on the site changelog: ${CHANGELOG_URL}`,
    notesText(r.notes),
    "--\nYou get this mail because you maintain Specnaut.",
  ].join("\n\n") + "\n";
}

export function renderMail(r: Release): Mail {
  const subject = subjectFor(r);
  return { subject, html: htmlPart(r, subject), text: textPart(r) };
}
