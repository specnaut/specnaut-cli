/**
 * The tokens of SECRET_RE's second group by family, and each right after an escape: the
 * samples `secret_samples.ts` spreads into its lists. Assembled at run time, as there: this
 * repository is public. None is a real credential.
 */

export const fill = (n: number) => "a".repeat(n);

/**
 * What ends a word inside escaped text (cli#877): a JSON or C escape typed as characters
 * (`\n`, `\b`, `\u201c` for a curly quote, `\x22`), or a URL's `%22`.
 */
const ESCAPES = ["\\n", "\\t", "\\r", "\\b", "\\u201c", "\\u003c", "\\x22", "%22"];

/**
 * The tokens of SECRET_RE's second group, by family: its prefixes count only at the start of a
 * word, so `risk_live` and `task-x` are words. Each of ESCAPES ends a word as well.
 */
export const ANCHORED_TOKENS: Readonly<Record<string, readonly string[]>> = {
  GitLab: [`gl${"pat"}-${fill(20)}`, `glft-${fill(20)}`],
  Anthropic: [`sk-${"ant"}-api03-${fill(93)}`, `sk-${"ant"}-short`],
  OpenAI: [`sk-${fill(48)}`],
  "Stripe keys": [`sk_${"live"}_${fill(24)}`, `sk_${"test"}_${fill(24)}`],
  "Stripe restricted keys": [`rk_${"live"}_${fill(24)}`],
  "Stripe webhooks": [`wh${"sec"}_${fill(24)}`],
  PyPI: [`py${"pi"}-${fill(24)}`],
  "Hugging Face": [`h${"f"}_${fill(24)}`],
  SendGrid: [`S${"G"}.${fill(24)}`],
  Shopify: [`sh${"pat"}_${fill(24)}`],
  DigitalOcean: [`dop_${"v1"}_${fill(24)}`],
  "Google OAuth": [`ya${"29"}.${fill(24)}`],
  Slack: [`xa${"pp"}-1-${fill(24)}`, `xo${"xb"}-1234-abcd`],
  "Docker Hub": [`dckr_${"pat"}_${fill(24)}`],
  "Cloudflare Artifacts": [
    `art_${"v2"}_x_${"0".repeat(40)}?expires=1767225600`,
    `art_${"v1"}_${fill(40)}`,
    `art_${"v1"}_ab-${fill(30)}`,
  ],
};

/** Every anchored token right after each typed escape, by family: each is refused `secret`. */
export const AFTER_ESCAPE: readonly (readonly [family: string, text: string])[] = Object.entries(
  ANCHORED_TOKENS,
).flatMap(([family, tokens]) =>
  tokens.flatMap((t) => ESCAPES.map((e) => [family, `"note":"done${e}${t}"`] as const))
);
