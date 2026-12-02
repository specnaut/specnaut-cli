/**
 * A place in a judged config: the file a value is in, and the last two keys above it joined with
 * `/` (`hooks/PreToolUse`, `mcpServers/<name>`, a bare `env`). The one way a rule says where in a
 * config it holds, so the rules that read where a value sits share one address.
 */
export type ConfigPlace = { readonly source: RegExp; readonly under: RegExp };

/** Whether a value held under `under` (its last two keys) is at `place`, in whichever file. */
export const isUnder = (place: ConfigPlace, under: readonly string[]): boolean =>
  place.under.test(under.join("/"));

/** Whether a value held under `under` in the file `source` is at `place`. */
export const at = (place: ConfigPlace, source: string, under: readonly string[]): boolean =>
  place.source.test(source) && isUnder(place, under);

/** The judged configs a place is in: Claude Code's settings, `.mcp.json`, Codex's config. */
export const SETTINGS = /^\.claude\/settings(?:\.local)?\.json$/i;
export const MCP = /^\.mcp\.json$/i;
export const CODEX = /^\.codex\/config\.toml$/i;
/** Where hooks are declared: the settings, Codex's `hooks.json`, a command file's frontmatter. */
export const HOOKS = new RegExp(`${SETTINGS.source}|^\\.codex\\/hooks\\.json$|\\.md$`, "i");
