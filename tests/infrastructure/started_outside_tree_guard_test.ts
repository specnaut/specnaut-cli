import { assertEquals } from "@std/assert";
import { walk } from "@std/fs";
import { fromFileUrl, relative, SEPARATOR } from "@std/path";

/**
 * Every program the binary starts starts outside the tree it works on (`neutral_folder.ts`). Each
 * module under `src/` that can start a process is a spawn home: it takes the neutral folder and
 * gives a spawn no folder of its own. The one exception is named here: the sandboxed run's
 * launcher starts the folder its spec names, since it runs the branch's code there on purpose.
 */

const SRC = fromFileUrl(new URL("../../src/", import.meta.url));

/** The generated bundle holds the templates' text, never code the binary runs. */
const GENERATED = "templates_bundle.ts";

const SPAWN_HOMES = [
  "infrastructure/deno_git.ts",
  "infrastructure/deno_subprocess.ts",
  "infrastructure/fs_sandbox_host.ts",
  "infrastructure/git_branch_fetch.ts",
  "infrastructure/sandbox_process.ts",
  "infrastructure/untrusted_git.ts",
];

/**
 * Any way to start a process: the API by any reference (`Deno.Command`, `Deno["Command"]`, or
 * `Deno` itself or its members bound to a name: `const { Command } = Deno`, `const D = Deno`,
 * through `globalThis` too), or node's module.
 */
const SPAWNS = new RegExp(
  [
    String.raw`\bDeno\s*\??\.\s*Command\b`,
    String.raw`\bDeno\s*\??\.?\s*\[`,
    String.raw`=\s*(?:globalThis\s*\??\.\s*)?Deno\b(?!\s*\??\.)`,
    String.raw`["']node:child_process["']`,
  ].join("|"),
);

/**
 * A `cwd` given to an object, as a key with its value or as a shorthand property (read as
 * `cwd: cwd`); a type's field is not one.
 */
const CWD_GIVEN = /(?<!readonly\s)\bcwd\s*:\s*([^,}\s]+)|[{,]\s*(cwd)\s*[,}]/g;

/** The folder named on purpose, by its file and its text. */
const NAMED: Record<string, string[]> = {
  "infrastructure/sandbox_process.ts": ["spec.cwd"],
};

/** Each `.ts` file under `src/` but the generated bundle, by its path from `src/` with `/`. */
async function sources(): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for await (const e of walk(SRC, { exts: [".ts"], includeDirs: false })) {
    const path = relative(SRC, e.path).split(SEPARATOR).join("/");
    if (path !== GENERATED) found.set(path, await Deno.readTextFile(e.path));
  }
  return found;
}

Deno.test("the modules that can start a process are the spawn homes, and only they", async () => {
  const starting = [...(await sources())].filter(([, text]) => SPAWNS.test(text)).map(([p]) => p);
  assertEquals(starting.sort(), SPAWN_HOMES);
});

Deno.test("the API is a spawn by any reference, through an alias of it or of Deno too", () => {
  const spawns = [
    'new Deno.Command("git")',
    'new Deno?.Command("git")',
    'new Deno["Command"]("git")',
    'const { Command } = Deno;\nnew Command("git")',
    'const { Command: C } = Deno;\nnew C("git")',
    'const D = Deno;\nnew D.Command("git")',
    "let d;\nd = Deno;",
    "const D = globalThis.Deno;",
    'const { Command } = globalThis.Deno;\nnew Command("git")',
    'import { spawn } from "node:child_process";',
  ];
  assertEquals(spawns.filter((text) => !SPAWNS.test(text)), []);
  const none = [
    "Deno.cwd()",
    "type Os = typeof Deno.build.os;",
    "x === Deno.build.os",
    "a Deno run",
    "const os = globalThis.Deno.build.os;",
  ];
  assertEquals(none.filter((text) => SPAWNS.test(text)), []);
});

Deno.test("each spawn home takes the neutral folder and names no folder but the sandbox's", async () => {
  const all = await sources();
  for (const home of SPAWN_HOMES) {
    const text = all.get(home) ?? "";
    assertEquals(
      /import \{[^}]*\bstartOutside\b[^}]*\} from "\.\/neutral_folder\.ts"/.test(text),
      true,
      home,
    );
    const given = [...text.matchAll(CWD_GIVEN)].map((m) => m[1] ?? m[2]);
    assertEquals(given, NAMED[home] ?? [], home);
  }
});

Deno.test("PWD is set in the neutral folder's module alone", async () => {
  const setting = [...(await sources())].filter(([, text]) =>
    /\bPWD\s*[:=]|["']PWD["']/.test(text)
  );
  assertEquals(setting.map(([p]) => p), ["infrastructure/neutral_folder.ts"]);
});
