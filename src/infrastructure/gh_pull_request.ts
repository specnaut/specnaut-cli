import type { SubprocessRunner } from "../application/ports.ts";
import { PR_REMOTE } from "../domain/branch_source.ts";
import { GITHUB_HOST, type GithubRepo, originRepo } from "../domain/github_remote.ts";
import type { UntrustedGit } from "./untrusted_git.ts";

/**
 * A PR's facts from the forge, through `gh`: GraphQL, because only there does the PR object carry
 * `authorAssociation` under that name (`gh pr view` has no such field). A PR number is looked up
 * in the repository it is fetched from, the remote `PR_REMOTE`, read off that remote's one URL
 * (`originRepo`) and handed to `gh` as raw fields on `github.com`: `gh` is never left to find a
 * repository from where it was started.
 */
export const PR_FACTS_QUERY = "query($owner: String!, $repo: String!, $number: Int!) { " +
  "repository(owner: $owner, name: $repo) { pullRequest(number: $number) { " +
  "authorAssociation headRefOid isCrossRepository } } }";

/** Every `url.<base>.insteadOf` key, as git config names it: section and variable lower-cased. */
const INSTEAD_OF = "^url\\..*\\.insteadof$";

export class GhPullRequests {
  constructor(
    private readonly runner: SubprocessRunner,
    private readonly git: Pick<UntrustedGit, "call">,
  ) {}

  /** What the forge says of PR `n`, `null` when it names none; a failed call is a throw. */
  async facts(n: number): Promise<unknown> {
    const { owner, name } = await this.#repository();
    const args = ["api", "graphql", "--hostname", GITHUB_HOST, "-f", `query=${PR_FACTS_QUERY}`];
    args.push("-f", `owner=${owner}`, "-f", `repo=${name}`, "-F", `number=${n}`);
    const res = await this.runner.run("gh", args);
    if (res.code !== 0) {
      throw new Error(`gh exited ${res.code}: ${res.stderr.trim().split("\n")[0].slice(0, 300)}`);
    }
    const said = JSON.parse(res.stdout) as { data?: { repository?: { pullRequest?: unknown } } };
    return said?.data?.repository?.pullRequest ?? null;
  }

  /** The remote's every URL and every `insteadOf` prefix, judged by `originRepo`. */
  async #repository(): Promise<GithubRepo> {
    const urls = await this.#values(["-z", "--get-all", `remote.${PR_REMOTE}.url`]);
    const rewrites = await this.#values(["-z", "--get-regexp", INSTEAD_OF]);
    // `<key>\n<value>`; a key with no value has no newline, and is read as the empty prefix.
    const prefixes = rewrites.map((e) => e.includes("\n") ? e.slice(e.indexOf("\n") + 1) : "");
    return originRepo(PR_REMOTE, urls, prefixes);
  }

  /** The values git config prints, each ended by a NUL; none when it holds none (exit 1). */
  async #values(args: string[]): Promise<string[]> {
    const out = await this.git.call("config", args);
    if (out.code === 1) return [];
    if (out.code !== 0) throw new Error(`git config failed: ${out.why || `exit ${out.code}`}`);
    return new TextDecoder().decode(out.stdout).split("\0").slice(0, -1);
  }
}
