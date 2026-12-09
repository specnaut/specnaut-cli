import { parse } from "@std/yaml";

/**
 * Every way a workflow can read a stored secret, judged against the one exception this public
 * repository allows (see no_secrets_in_public_repo_test.ts).
 *
 * A reference is any expression that mentions `secrets`: a `${{ … }}` anywhere, or an `if:`,
 * which is an expression without the braces. Only two shapes pass, both in dot form:
 * `secrets.GITHUB_TOKEN`, the run-scoped token GitHub mints for the job, anywhere; and one of the
 * three mail secrets as a step's `env` value, in release-mail.yml, in a job bound to the
 * `release-mail` environment. Everything else is an offender: another name, `secrets[…]`,
 * `toJSON(secrets)`, a mail secret in a job-level or workflow-level `env`, a job without the
 * environment, and a job-level `secrets:` key (`inherit` or a map), which hands a called workflow
 * the caller's secrets.
 */

export const MAIL_FILE = "release-mail.yml";
export const MAIL_ENVIRONMENT = "release-mail";
export const MAIL_SECRETS = [
  "RELEASE_MAIL_CLOUDFLARE_TOKEN",
  "RELEASE_MAIL_CLOUDFLARE_ACCOUNT_ID",
  "RELEASE_MAIL_RECIPIENTS",
];

type Path = (string | number)[];
type Workflow = { jobs?: Record<string, { environment?: unknown; secrets?: unknown }> };

/** The expressions a value holds: its `${{ … }}`, and the whole of an `if:`. */
function expressions(value: string, path: Path): string[] {
  const braced = [...value.matchAll(/\$\{\{([\s\S]*?)\}\}/g)].map((m) => m[1].trim());
  return path.at(-1) === "if" && !value.includes("${{") ? [value.trim()] : braced;
}

/** A mail secret, read in dot form as a step's env value inside the mail environment's job. */
function mailStepEnv(name: string, wf: Workflow, path: Path, expr: string): boolean {
  const [jobs, job, steps, , env] = path;
  const m = expr.match(/^secrets\.([A-Za-z_][A-Za-z0-9_]*)$/);
  return name === MAIL_FILE && jobs === "jobs" && steps === "steps" && env === "env" &&
    !!m && MAIL_SECRETS.includes(m[1]) &&
    wf.jobs?.[String(job)]?.environment === MAIL_ENVIRONMENT;
}

/** Every string in a parsed document, with its path. */
function* strings(value: unknown, path: Path = []): Generator<[string, Path]> {
  if (typeof value === "string") yield [value, path];
  else if (Array.isArray(value)) {
    for (const [i, v] of value.entries()) yield* strings(v, [...path, i]);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) yield* strings(v, [...path, k]);
  }
}

/** Every secret reference in workflow `name` that the exception does not cover. */
export function secretOffenders(name: string, raw: string): string[] {
  const wf = (parse(raw) ?? {}) as Workflow;
  const out: string[] = [];
  for (const [job, j] of Object.entries(wf.jobs ?? {})) {
    if (j && "secrets" in j) out.push(`${name}: jobs.${job}.secrets`);
  }
  for (const [value, path] of strings(wf)) {
    for (const expr of expressions(value, path)) {
      if (!/\bsecrets\b/.test(expr) || expr === "secrets.GITHUB_TOKEN") continue;
      if (!mailStepEnv(name, wf, path, expr)) out.push(`${name}: ${path.join(".")}: ${expr}`);
    }
  }
  return out;
}

/** The mail secrets `name` reads where the exception allows them. */
export function allowedMailSecrets(name: string, raw: string): string[] {
  const wf = (parse(raw) ?? {}) as Workflow;
  const found = [...strings(wf)].flatMap(([value, path]) =>
    expressions(value, path).filter((e) => mailStepEnv(name, wf, path, e))
  );
  return [...new Set(found.map((e) => e.slice("secrets.".length)))].sort();
}
