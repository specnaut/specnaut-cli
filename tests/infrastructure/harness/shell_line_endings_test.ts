// cli#878: a shell script Specnaut scaffolds is run by /bin/sh or bash, which stop on the first
// `\r`. Under `core.autocrlf=true` (Git for Windows' default) git checks every text file out with
// CRLF unless a `.gitattributes` says otherwise, so each folder of scripts carries its own, nested
// one: git applies it to that folder only, and the project's root `.gitattributes` is never edited.
//
// A sweep, not a list: every harness, every install option, every script in the bundle. A harness
// that starts shipping a script in a new folder fails here until that folder is covered.

import { assertEquals } from "@std/assert";
import { HARNESSES } from "../../../src/cli/harnesses.ts";
import { everyBundleOption } from "../../../src/application/bundle_options.ts";
import { CORE_BUNDLE } from "../../../src/templates_bundle.ts";
import type { Bundle } from "../../../src/domain/template.ts";

/** A `*` line that keeps LF on checkout: normalised to LF, or never converted. */
const KEEPS_LF = /^\*\s+(?:.*\beol=lf\b.*|-text)\s*$/m;

/** The `.gitattributes` git reads last for `dest`: the nearest one above it, below the root. */
function nearestAttributes(bundle: Bundle, dest: string): string | null {
  const parts = dest.split("/").slice(0, -1);
  for (let n = parts.length; n > 0; n--) {
    const candidate = `${parts.slice(0, n).join("/")}/.gitattributes`;
    if (candidate in bundle) return candidate;
  }
  return null;
}

/** Each scaffolded script whose folder keeps no LF rule, as `<harness> <path>: <why>`. */
function uncovered(): string[] {
  const out = new Set<string>();
  for (const harness of HARNESSES) {
    for (const opts of everyBundleOption()) {
      const bundle = harness.mapBundle(CORE_BUNDLE, opts);
      for (const [dest, file] of Object.entries(bundle)) {
        if (!dest.endsWith(".sh") && !file.executable) continue;
        const rule = nearestAttributes(bundle, dest);
        if (rule === null) out.add(`${harness.key} ${dest}: no .gitattributes above it`);
        else if (!KEEPS_LF.test(bundle[rule].content)) {
          out.add(`${harness.key} ${dest}: ${rule} has no '*' line keeping LF`);
        }
      }
    }
  }
  return [...out].sort();
}

Deno.test("every script a harness scaffolds sits under a .gitattributes that keeps it LF", () => {
  assertEquals(uncovered(), []);
});
