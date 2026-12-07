import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { type Backend, type Project, project } from "./backlog_tracker_fixture.ts";
import { CLEAN_BODY, CRLF_SAMPLE, ENV_VALUE, HIDDEN_SAMPLES } from "./secret_samples.ts";

/**
 * cli#866: `secret-scan.sh` cleans what the agent can clean itself — hidden text, and a quick
 * action where the backend runs one — in the file, names each class on a `CLEANED` line, then
 * judges the file it wrote and prints `CLEAN`. A credential-like value is still refused, with the
 * lines it is on and the repair. `--no-clean` judges and changes nothing: an append's combined
 * body holds an old body that is not the agent's to rewrite.
 */

const TOKEN = `ghp_${"a".repeat(36)}`;

/** Writes `text`, scans it, and returns the verdict with the file as the scan left it. */
async function scan(p: Project, text: string, flags: string[] = [], env?: Record<string, string>) {
  await p.write("body.md", text);
  const r = await p.run("secret-scan.sh", [...flags, "body.md"], env);
  const bytes = await Deno.readFile(`${p.dir}/body.md`);
  return { ...r, after: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
}

async function within<T>(backend: Backend, body: (p: Project) => Promise<T>): Promise<T> {
  const p = await project(backend);
  try {
    return await body(p);
  } finally {
    await p.cleanup();
  }
}

const HIDDEN_CLEANED: [string, string][] = [
  ["first line\rsecond line", "first linesecond line"],
  [CRLF_SAMPLE, "first line\nsecond line\n"],
  ["a\u0000b", "ab"],
  ["\u001b[31mred", "[31mred"],
  ["zero\u200bwidth", "zerowidth"],
  ["tag\u{e0041}char", "tagchar"],
  ["\ufeffbom", "bom"],
  ["Keep <!-- a note --> this", "Keep  this"],
  ["one\n<!-- a\nnote -->\ntwo", "one\n\ntwo"],
  ["open <!-- to the end", "open  to the end"],
  // A character inside a comment's opener goes first, so the opener is then found.
  ["<!-\u200b- rebuilt -->", ""],
  ["\n[ref]: https://example.com/x\n", "\n\\[ref]: https://example.com/x\n"],
  ["\n  [ref]: x\n", "\n  \\[ref]: x\n"],
];

Deno.test("secret-scan.sh cleans hidden text in the file, says so, and passes what it wrote", async () => {
  await within("github", async (p) => {
    for (const [text, want] of HIDDEN_CLEANED) {
      const r = await scan(p, text);
      const label = JSON.stringify(text);
      assertEquals([r.code, r.stdout, r.after], [0, "CLEAN\n", want], `${label}\n${r.stderr}`);
      assert(r.stderr.startsWith("CLEANED hidden: "), `${label}: ${r.stderr}`);
    }
  });
});

Deno.test("secret-scan.sh leaves every hidden sample clean, valid UTF-8, and judged clean as it is", async () => {
  await within("github", async (p) => {
    for (const text of [...HIDDEN_SAMPLES, CRLF_SAMPLE]) {
      const r = await scan(p, text);
      const label = JSON.stringify(text);
      assertEquals([r.code, r.stdout], [0, "CLEAN\n"], `${label}\n${r.stderr}`);
      const again = await p.run("secret-scan.sh", ["--no-clean", "body.md"]);
      assertEquals([again.code, again.stdout, again.stderr], [0, "CLEAN\n", ""], label);
    }
  });
});

/** A removed comment can close up the bytes of an invisible character: passes run until none changes. */
Deno.test("secret-scan.sh cleans again what a removal closed up", async () => {
  await within("github", async (p) => {
    const enc = (t: string) => new TextEncoder().encode(t);
    const zwsp = enc("​");
    const bytes = [...enc("a"), ...zwsp.slice(0, 2), ...enc("<!-- x -->"), zwsp[2], ...enc("b")];
    await Deno.writeFile(`${p.dir}/body.md`, new Uint8Array(bytes));
    const r = await p.run("secret-scan.sh", ["body.md"]);
    assertEquals([r.code, r.stdout, await p.read("body.md")], [0, "CLEAN\n", "ab"], r.stderr);
  });
});

Deno.test("secret-scan.sh escapes a quick action on GitLab, and leaves the line alone elsewhere", async () => {
  const cases: [string, string][] = [
    ["Done.\n/close\n", "Done.\n\\/close\n"],
    ["\t/move Status::Done", "\t\\/move Status::Done"],
    ["  /move Status::Done\n", "  \\/move Status::Done\n"],
    ["a\n  /label ~x", "a\n  \\/label ~x"],
    ["/task implement 42\n", "\\/task implement 42\n"],
  ];
  await within("gitlab", async (p) => {
    for (const [text, want] of cases) {
      const r = await scan(p, text);
      assertEquals([r.code, r.stdout, r.after], [0, "CLEAN\n", want], r.stderr);
      assert(r.stderr.startsWith("CLEANED quick-action: "), r.stderr);
    }
    // A CR or an invisible character in front of the slash is removed first: the line then opens
    // with the command, and is escaped in the same run.
    const behind = await scan(p, "x\r\n\u200b/close");
    assertEquals([behind.code, behind.after], [0, "x\n\\/close"], behind.stderr);
    assertStringIncludes(behind.stderr, "CLEANED hidden: ");
    assertStringIncludes(behind.stderr, "CLEANED quick-action: ");
    const long = await scan(p, "/close\n" + "plain line of text\n".repeat(200_000));
    assertEquals([long.code, long.after.slice(0, 8)], [0, "\\/close\n"], long.stderr);
  });
  await within("github", async (p) => {
    const r = await scan(p, "Done.\n/close\n");
    assertEquals([r.code, r.stderr, r.after], [0, "", "Done.\n/close\n"]);
  });
});

Deno.test("secret-scan.sh leaves clean text untouched and says nothing on stderr", async () => {
  await within("gitlab", async (p) => {
    const r = await scan(p, CLEAN_BODY);
    assertEquals([r.code, r.stdout, r.stderr, r.after], [0, "CLEAN\n", "", CLEAN_BODY]);
  });
});

Deno.test("secret-scan.sh --no-clean changes nothing, and its refusal names the class and the fix", async () => {
  await within("gitlab", async (p) => {
    for (
      const [text, cls] of [["Old <!-- note --> body.", "hidden"], ["/close", "quick-action"]]
    ) {
      const r = await scan(p, text, ["--no-clean"]);
      assertEquals([r.code, r.stdout, r.after], [1, "", text]);
      assert(r.stderr.startsWith(`REFUSED ${cls}: `), r.stderr);
      assertStringIncludes(r.stderr, "scan the file again");
    }
  });
});

Deno.test("secret-scan.sh refuses a credential-like value with the lines it is on and the repair, never the text", async () => {
  await within("github", async (p) => {
    const two = await scan(
      p,
      `Line one.\nThe key is ${TOKEN} here.\nLine three.\npass${"word"}=plainwords1234\n`,
    );
    assertEquals([two.code, two.stdout], [1, ""]);
    assert(two.stderr.startsWith("REFUSED secret on lines 2, 4: "), two.stderr);
    for (const fix of ["Delete", "scan the file again", "CLEAN"]) {
      assertStringIncludes(two.stderr, fix);
    }
    assert(!two.stderr.includes(TOKEN) && !two.stderr.includes("plainwords1234"), two.stderr);

    const env = await scan(p, "a\nb\nsee it here\n".replace("it", ENV_VALUE), [], {
      ACME_TOKEN: ENV_VALUE,
    });
    assert(env.stderr.startsWith("REFUSED secret on line 3: "), env.stderr);

    // A zero-width character inside a token hid it from the patterns; cleaned first, it is found.
    const split = await scan(p, `ok\nghp_aaaa\u200b${"a".repeat(16)}\n`);
    assertEquals(split.code, 1, split.stderr);
    assertStringIncludes(split.stderr, "CLEANED hidden: ");
    assertStringIncludes(split.stderr, "REFUSED secret on line 2: ");
  });
});

Deno.test("secret-scan.sh cleans the same in a UTF-8 locale", async () => {
  await within("github", async (p) => {
    const env = { LC_ALL: "en_US.UTF-8" };
    for (
      const [text, want] of [["zero\u200bwidth", "zerowidth"], ["tag\u{e0041}char", "tagchar"]]
    ) {
      const r = await scan(p, text, [], env);
      assertEquals([r.code, r.stdout, r.after], [0, "CLEAN\n", want], r.stderr);
    }
  });
});

/** A cleaning that could not run is no verdict: the file is left as it was, and nothing says CLEAN. */
Deno.test("secret-scan.sh gives no verdict, and keeps the file, when its cleaning cannot run", async () => {
  await within("github", async (p) => {
    await Deno.mkdir(`${p.dir}/broken`);
    await p.write("broken/sed", "#!/usr/bin/env bash\nexit 2\n");
    await p.write("body.md", "zero\u200bwidth");
    const r = await p.sh(
      'chmod +x broken/sed; PATH="$PWD/broken:$PATH" bash .specnaut/scripts/backlog/secret-scan.sh body.md',
    );
    assertEquals([r.code, r.stdout, r.stderr], [2, "", "secret-scan.sh: the scan could not run\n"]);
    assertEquals(await p.read("body.md"), "zero\u200bwidth");
  });
});
