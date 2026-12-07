import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { git } from "../templates/hooks/hook_sandbox.ts";
import { box } from "./report_upstream_fixture.ts";

/**
 * The literals a report is scanned for are read through a pipe, never a temporary file: with no
 * file allowed to grow, a remote's name is still a literal. The remote list is past a pipe's
 * buffer, so every bash would need such a file to hold it.
 */

Deno.test({
  name: "a remote is a literal when no file may be written",
  ignore: Deno.build.os === "windows", // ulimit -f and XFSZ are POSIX
  fn: async () => {
    const b = await box();
    try {
      await git(b.sb, b.project, "init", "-q");
      await git(b.sb, b.project, "remote", "add", "origin", "git@git.example.org:acme-corp/w.git");
      await git(b.sb, b.project, "remote", "add", "pad", `https://pad.test/${"p".repeat(100_000)}`);
      const which = await new Deno.Command("bash", {
        args: ["-c", "command -v bash"],
        env: b.sb.env,
        clearEnv: true,
      }).output();
      const bash = new TextDecoder().decode(which.stdout).trim();
      const limit = join(b.sb.dir, "limit");
      await Deno.mkdir(limit);
      const body = `#!/bin/sh\ntrap '' XFSZ\nulimit -f 1\nexec '${bash}' "$@"\n`;
      await Deno.writeTextFile(join(limit, "bash"), body, { mode: 0o755 });
      const path = `${limit}:${join(b.sb.dir, "bin")}:${b.sb.env.PATH}`;
      const report = "A title\n\n## Summary\n\nseen at acme-corp\n";
      const r = await b.run(["prepare", "--kind", "bug"], report, { PATH: path });
      assertEquals(r.stdout, "REFUSED literal remote\n", r.stderr);
    } finally {
      await b.cleanup();
    }
  },
});
