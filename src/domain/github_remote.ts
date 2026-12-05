/**
 * Which GitHub repository a remote's URL names, read strictly: host `github.com` only, in any
 * letter case, in one of git's three forms (HTTPS, SSH, scp-like), ending in an owner, a name, an
 * optional `.git` and an optional `/`, with nothing else in it. A PR number is looked up in the repository it is fetched from, so a URL this
 * cannot read names no repository, never a guess at one. Pure: the reads of git config are the
 * adapter's (`gh_pull_request.ts`).
 */

export type GithubRepo = { readonly owner: string; readonly name: string };

/** The one host a repository is read off. */
export const GITHUB_HOST = "github.com";

/** The three forms, each capturing the owner and the name; the SSH one on port 22 or none. */
const FORMS = [
  /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/?$/i,
  /^ssh:\/\/git@github\.com(?::22)?\/([^/]+)\/([^/]+)\/?$/i,
  /^git@github\.com:([^/]+)\/([^/]+)\/?$/i,
];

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
 * The repository `remote` names: its one URL (`urls`, every value git holds for it), which no
 * `url.<base>.insteadOf` prefix (`prefixes`) rewrites, since git would fetch from what it is
 * rewritten to. Anything else is a throw.
 */
export function originRepo(
  remote: string,
  urls: readonly string[],
  prefixes: readonly string[],
): GithubRepo {
  if (urls.length !== 1) {
    throw new Error(`remote ${remote} has ${urls.length === 0 ? "no URL" : `${urls.length} URLs`}`);
  }
  const [url] = urls;
  if (prefixes.some((prefix) => url.startsWith(prefix))) {
    throw new Error(`remote ${remote}'s URL is rewritten by a url.<base>.insteadOf setting`);
  }
  const repo = githubRepoOf(url);
  if (repo === null) throw new Error(`remote ${remote}'s URL is not a ${GITHUB_HOST} repository`);
  return repo;
}
