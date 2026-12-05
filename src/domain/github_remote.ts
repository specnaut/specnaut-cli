/**
 * Which GitHub repository a remote's URL names, read strictly: host `github.com` only, in any
 * letter case, in one of git's three forms (HTTPS, SSH, scp-like), ending in an owner, a name, an
 * optional `.git` and an optional `/`, with nothing else in it. A PR number is looked up in the
 * repository it is fetched from, the URL git's `insteadOf` rewrite gives, so a URL this cannot
 * read names no repository, never a guess at one. Pure: the reads of git config are the adapter's
 * (`gh_pull_request.ts`).
 */

export type GithubRepo = { readonly owner: string; readonly name: string };

/** The one host a repository is read off. */
export const GITHUB_HOST = "github.com";

/** The host as a pattern matches it: each `.` a dot, never any character. */
const HOST = GITHUB_HOST.replaceAll(".", "\\.");
/** The three forms, each capturing the owner and the name; the SSH one on port 22 or none. */
const FORMS = [
  `^https://${HOST}/([^/]+)/([^/]+)/?$`,
  `^ssh://git@${HOST}(?::22)?/([^/]+)/([^/]+)/?$`,
  `^git@${HOST}:([^/]+)/([^/]+)/?$`,
].map((form) => new RegExp(form, "i"));

/** No blank, control character, percent-escape, query, fragment or backslash anywhere. */
// deno-lint-ignore no-control-regex -- the control characters are what is refused.
const FORBIDDEN = /[\x00-\x20\x7f%?#\\]/;

/** A GitHub login: letters and digits, single hyphens between them, 39 at most. */
const OWNER = /^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;

/** The repository `url` names, or `null` when it is not one of the three forms. */
export function githubRepoOf(url: string): GithubRepo | null {
  if (FORBIDDEN.test(url)) return null;
  for (const form of FORMS) {
    const m = form.exec(url);
    if (m === null) continue;
    const name = m[2].endsWith(".git") ? m[2].slice(0, -".git".length) : m[2];
    if (!OWNER.test(m[1]) || !NAME.test(name) || name === "." || name === "..") return null;
    return { owner: m[1], name };
  }
  return null;
}

/** `<owner>/<name>` off a remote's URL, for `init`'s backlog stub; `null` as `githubRepoOf`. */
export function parseGithubRepoFromRemote(remote: string): string | null {
  const repo = githubRepoOf(remote);
  return repo === null ? null : `${repo.owner}/${repo.name}`;
}

/**
 * A `url.<base>.insteadOf` setting: `base` as its key spells it, `prefix` its value, `null` when
 * the key holds none.
 */
export type InsteadOf = { readonly base: string; readonly prefix: string | null };

/**
 * The repository `remote` names: its one URL (`urls`, every value git holds for it) as git fetches
 * from it, once the `url.<base>.insteadOf` settings (`rewrites`) rewrite it. Anything else is a
 * throw.
 */
export function remoteRepo(
  remote: string,
  urls: readonly string[],
  rewrites: readonly InsteadOf[],
): GithubRepo {
  if (urls.length !== 1) {
    throw new Error(`remote ${remote} has ${urls.length === 0 ? "no URL" : `${urls.length} URLs`}`);
  }
  const url = rewrittenUrl(remote, urls[0], rewrites);
  const repo = githubRepoOf(url);
  if (repo !== null) return repo;
  const what = url === urls[0] ? "URL" : "URL, as a url.<base>.insteadOf setting rewrites it,";
  throw new Error(`remote ${remote}'s ${what} is not a ${GITHUB_HOST} repository`);
}

/**
 * `url` as git rewrites it, once: the longest prefix it starts with, compared in its exact letter
 * case, gives way to that setting's base, and the result is rewritten no further. Where git could
 * read the settings otherwise, a throw: a key with no prefix (git refuses it), an empty one (it
 * matches every URL), two bases with the longest prefix (git takes the one it read first).
 */
function rewrittenUrl(remote: string, url: string, rewrites: readonly InsteadOf[]): string {
  const valued = rewrites.filter((r): r is { base: string; prefix: string } => !!r.prefix);
  if (valued.length < rewrites.length) {
    throw new Error("a url.<base>.insteadOf setting holds no prefix");
  }
  const matching = valued.filter((r) => url.startsWith(r.prefix));
  const longest = Math.max(0, ...matching.map((r) => r.prefix.length));
  const bases = new Set(matching.filter((r) => r.prefix.length === longest).map((r) => r.base));
  if (bases.size > 1) {
    throw new Error(`url.<base>.insteadOf bases tie on the prefix of remote ${remote}'s URL`);
  }
  const [base] = bases;
  return base === undefined ? url : base + url.slice(longest);
}
