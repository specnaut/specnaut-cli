import { assert, assertEquals } from "@std/assert";
import { fromFileUrl } from "@std/path";
import { parse } from "@std/yaml";
import { verifyReleaseDir } from "../../scripts/verify-release.ts";
import {
  INSTALLER_ASSET_NAME,
  INSTALLER_ATTESTATION_ASSET_NAME,
} from "../../scripts/release/attestation-bundles.ts";
import { ATTESTATION_ASSET_NAME } from "../../src/domain/sigstore/trust_anchor.ts";
import { TARGETS } from "../../scripts/build.ts";

/**
 * Each release publishes its own `install.sh`, staged with the tag and attested in its own bundle,
 * so the binary bundle's subjects are the binaries alone. The order is load-bearing: staged after
 * the check that `dist/` holds exactly the binaries (it would fail on a sixth file), right before
 * its attestation (or it is published unsigned), and every bundle's subjects are checked before
 * the upload.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));

type Step = {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
};

async function buildSteps(): Promise<Step[]> {
  const wf = parse(await Deno.readTextFile(`${ROOT}.github/workflows/release.yml`)) as {
    jobs: Record<string, { steps?: Step[] }>;
  };
  assert(wf.jobs.build?.steps, "the build job was renamed");
  return wf.jobs.build.steps;
}

const isAttest = (s: Step) => String(s.uses ?? "").startsWith("actions/attest@");
const subjectsOf = (s: Step) =>
  String(s.with?.["subject-path"] ?? "").split("\n").map((l) => l.trim()).filter(Boolean);

Deno.test("the binaries and the installer are attested in two steps, one bundle each", async () => {
  const attests = (await buildSteps()).filter(isAttest);
  assertEquals(attests.map(subjectsOf), [["dist/specnaut-*"], [`dist/${INSTALLER_ASSET_NAME}`]]);
});

Deno.test("the installer is staged after the signed-set check and right before its attestation", async () => {
  const steps = await buildSteps();
  const stage = steps.findIndex((s) => (s.run ?? "").includes("stage-installer.sh"));
  const signedSet = steps.findIndex((s) => s.name?.startsWith("The signed set is exactly"));
  assert(stage >= 0 && signedSet >= 0, "the staging or the signed-set step is gone");
  assert(signedSet < stage, "staged before the signed-set check, which would count it");
  assert(isAttest(steps[stage + 1]), "the step after staging is not an attestation");
  assertEquals(subjectsOf(steps[stage + 1]), [`dist/${INSTALLER_ASSET_NAME}`]);
  const run = steps[stage].run!;
  assertEquals(
    run.trim(),
    `bash scripts/release/stage-installer.sh "$GITHUB_REF_NAME" dist/${INSTALLER_ASSET_NAME}`,
  );
  assert(!run.includes("${{"), "the tag must reach the shell as a variable, not an expression");
});

Deno.test("every staged bundle's subjects are checked before the upload", async () => {
  const steps = await buildSteps();
  const check = steps.findIndex((s) =>
    (s.run ?? "").includes("deno run --allow-read scripts/release/attestation-bundles.ts dist")
  );
  const upload = steps.findIndex((s) => s.name === "Create release");
  assert(check >= 0, "nothing checks the bundles' subjects before they are published");
  assert(check < upload, "the subject check runs after the upload");
  const run = steps[check].run!;
  for (const name of [ATTESTATION_ASSET_NAME, INSTALLER_ATTESTATION_ASSET_NAME]) {
    assert(run.indexOf(`dist/${name}`) >= 0, `${name} is not staged where the check reads it`);
    assert(run.indexOf(`dist/${name}`) < run.indexOf("attestation-bundles.ts"), `${name} late`);
  }
});

Deno.test("the installer is not swept into the checksum loop", () => {
  assert(!INSTALLER_ASSET_NAME.startsWith("specnaut-"), "it would gain a .sha256 sidecar");
});

/**
 * A downloaded release whose only bundle is the binaries', and it does not parse: an asset read
 * against its own bundle is then `no-bundle` for the installer and anything else for a binary.
 */
async function releaseWithBinaryBundleOnly(dir: string): Promise<void> {
  await Deno.writeTextFile(`${dir}/${ATTESTATION_ASSET_NAME}`, "not a bundle");
  for (const t of TARGETS) await Deno.writeTextFile(`${dir}/${t.outName}`, t.outName);
  await Deno.writeTextFile(`${dir}/${INSTALLER_ASSET_NAME}`, "#!/usr/bin/env bash\n");
}

const NO_ANCHOR = {
  issuerCertDer: new Uint8Array(),
  expectedOidcIssuer: "",
  rekorPublicKeyDer: new Uint8Array(),
};

Deno.test("the release check reads each asset against its own bundle", async () => {
  const dir = await Deno.makeTempDir({ prefix: "verify-installer-" });
  try {
    await releaseWithBinaryBundleOnly(dir);
    const results = await verifyReleaseDir({ dir, identity: "", anchor: NO_ANCHOR });
    const names = [...TARGETS.map((t) => t.outName), INSTALLER_ASSET_NAME];
    assertEquals(results.map((r) => r.outName), names);
    const installer = results.find((r) => r.outName === INSTALLER_ASSET_NAME);
    assertEquals(installer?.reason, "no-bundle", "the installer was read against another bundle");
    const binaries = results.filter((r) => r.outName !== INSTALLER_ASSET_NAME);
    assert(binaries.every((r) => r.reason !== "no-bundle" && !r.ok), "binaries lost their bundle");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

const VERIFY = "Verify the staged release with the shipped verifier";
const VERIFY_RUN =
  'deno run --allow-read scripts/verify-release.ts --tag "$GITHUB_REF_NAME" --dir dist';
const FORK = "${{ github.event.repository.fork == true && github.repository_id != '1218483524' }}";

Deno.test("the staged release is verified as users verify it, after staging and before upload", async () => {
  const steps = await buildSteps();
  const verify = steps.findIndex((s) => s.name === VERIFY);
  const staged = steps.findIndex((s) => (s.run ?? "").includes("attestation-bundles.ts dist"));
  const upload = steps.findIndex((s) => s.name === "Create release");
  assert(verify >= 0, "the staged release is not verified");
  assert(
    staged < verify && verify < upload,
    "verified before its bundles are staged, or after upload",
  );
  assertEquals(steps[verify].env, { FORK });
  const lines = steps[verify].run!.trim().split("\n");
  assertEquals(lines.length, 2, steps[verify].run);
  assert(
    /^if \[ "\$FORK" = true \]; then echo "::warning::[^"]*"; exit 0; fi$/.test(lines[0]),
    lines[0],
  );
  assertEquals(lines[1], VERIFY_RUN);
});

// Only a proven fork skips the check: an unset or empty FORK, a mistyped or recreated id, must still
// reach the verifier. The step's own text runs, with `deno` a stub that says it was reached.
Deno.test({
  name: "the verify step runs the verifier unless FORK is exactly true",
  // The step runs on a Linux runner; its text is run here by bash with a POSIX PATH.
  ignore: Deno.build.os === "windows",
  fn: async () => {
    const run = (await buildSteps()).find((s) => s.name === VERIFY)!.run!;
    const bin = await Deno.makeTempDir({ prefix: "verify-step-" });
    try {
      await Deno.writeTextFile(`${bin}/deno`, "#!/bin/sh\necho REACHED\n", { mode: 0o755 });
      for (
        const [fork, reached] of [[undefined, true], ["", true], ["false", true], ["true", false]]
      ) {
        const env: Record<string, string> = {
          PATH: `${bin}:/usr/bin:/bin`,
          GITHUB_REF_NAME: "v1.0.0",
        };
        if (fork !== undefined) env.FORK = fork as string;
        const out = await new Deno.Command("bash", { args: ["-c", run], env, clearEnv: true })
          .output();
        const text = new TextDecoder().decode(out.stdout);
        assertEquals(out.code, 0, text);
        assertEquals(text.includes("REACHED"), reached, `FORK=${fork}: ${text}`);
      }
    } finally {
      await Deno.remove(bin, { recursive: true });
    }
  },
});
