import { assertEquals } from "@std/assert";
import { allowedMailSecrets, MAIL_FILE, secretOffenders } from "./workflow_secrets.ts";

/**
 * The secret scanner the public-repository guard runs, fed workflows written for the purpose: the
 * one allowed shape passes, and each other way of reading a secret is caught.
 */

/** A mail workflow whose sending step's env, job env and job keys are the given lines. */
function mail(opts: { stepEnv?: string; jobEnv?: string; job?: string; environment?: string }) {
  return `on:
  workflow_call:
jobs:
  mail:
    runs-on: ubuntu-latest
${opts.environment ?? "    environment: release-mail"}
${opts.job ?? ""}
${opts.jobEnv ? `    env:\n      ${opts.jobEnv}` : ""}
    steps:
      - name: send
        env:
          ${opts.stepEnv ?? "RELEASE_MAIL_RECIPIENTS: ${{ secrets.RELEASE_MAIL_RECIPIENTS }}"}
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: echo sent
`;
}

Deno.test("a mail secret in dot form, in the sending step's env, inside the environment, passes", () => {
  assertEquals(secretOffenders(MAIL_FILE, mail({})), []);
  assertEquals(allowedMailSecrets(MAIL_FILE, mail({})), ["RELEASE_MAIL_RECIPIENTS"]);
});

const CAUGHT: [string, string, string][] = [
  ["another name", MAIL_FILE, mail({ stepEnv: "X: ${{ secrets.OTHER_TOKEN }}" })],
  ["index form", MAIL_FILE, mail({ stepEnv: "X: ${{ secrets['RELEASE_MAIL_RECIPIENTS'] }}" })],
  ["the whole context", MAIL_FILE, mail({ stepEnv: "X: ${{ toJSON(secrets) }}" })],
  [
    "inside a larger expression",
    MAIL_FILE,
    mail({ stepEnv: "X: ${{ secrets.RELEASE_MAIL_RECIPIENTS || 'a' }}" }),
  ],
  ["a job-level env", MAIL_FILE, mail({ jobEnv: "X: ${{ secrets.RELEASE_MAIL_RECIPIENTS }}" })],
  ["a job without the environment", MAIL_FILE, mail({ environment: "" })],
  ["another environment", MAIL_FILE, mail({ environment: "    environment: other" })],
  ["another file", "ci.yml", mail({})],
  [
    "secrets: inherit",
    "release.yml",
    "jobs:\n  a:\n    uses: ./.github/workflows/x.yml\n    secrets: inherit\n",
  ],
  [
    "a secrets map",
    "release.yml",
    "jobs:\n  a:\n    uses: ./.github/workflows/x.yml\n    secrets:\n      T: x\n",
  ],
  ["an if without braces", "ci.yml", "jobs:\n  a:\n    if: secrets.T != ''\n    runs-on: x\n"],
  ["a workflow-level env", "ci.yml", "env:\n  T: ${{ secrets.T }}\njobs: {}\n"],
];

for (const [what, name, raw] of CAUGHT) {
  Deno.test(`a secret read through ${what} is an offender`, () => {
    const found = secretOffenders(name, raw);
    assertEquals(found.length > 0, true, raw);
    assertEquals(found.some((f) => f.includes("GITHUB_TOKEN")), false, found.join("\n"));
  });
}
