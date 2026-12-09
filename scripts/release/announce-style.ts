/**
 * The announcement mail's palette and type, declared once: DESIGN.md's light tokens, which the
 * layout (announce-mail.ts) and the notes (announce-notes.ts) both paint with. Each font is
 * followed by the system faces a mail client falls back to, since few load web fonts.
 */

export const FONT = "font-family:'DM Sans',Arial,Helvetica,sans-serif;";
export const MONO = "font-family:'JetBrains Mono',Menlo,Consolas,monospace;";

export const COLOR = {
  /** --color-neutral-900: text, and the code block's background. */
  ink: "#16182E",
  /** --color-neutral-700: secondary text. */
  muted: "#4A4E6A",
  /** --color-brand-accent: the primary button. */
  accent: "#F59E6C",
  /** --color-brand-primary: links. */
  link: "#5B6AF0",
  /** --color-neutral-50: the page around the card. */
  page: "#F7F8FC",
  /** --color-neutral-0: the card, and text on the code block. */
  card: "#FFFFFF",
  /** --color-neutral-300: the card's border. */
  border: "#C8CCDF",
  /** --color-neutral-100: rules and inline code. */
  subtle: "#ECEEF6",
} as const;
