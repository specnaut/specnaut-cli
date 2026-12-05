import { assertEquals } from "@std/assert";
import { bashFile } from "./bash_file.ts";

// A test drives a backlog script with arguments an agent's own shell would pass whole: a brace, a
// glob, a quote, a space, a newline. Each reaches bash as one positional parameter, byte for byte,
// on Windows too.

const ARGS = [
  "/tasks?projectKey={project}&number=4",
  "*.json",
  "it's",
  'say "hi" \\ there',
  "two\nlines",
  "a {b,c} [x]",
  "",
  "$HOME `id` $(id)",
];

Deno.test("bashFile: every argument reaches the script whole, a brace, a glob and a quote included", async () => {
  const cwd = await Deno.makeTempDir({ prefix: "bash-file-" });
  try {
    const out = await bashFile(`printf '%s\\0' "$@"`, ARGS, { cwd });
    const dec = new TextDecoder();
    assertEquals(out.code, 0, dec.decode(out.stderr));
    assertEquals(dec.decode(out.stdout).split("\0").slice(0, -1), ARGS);
  } finally {
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("bashFile: the script runs in the directory given, with the environment given", async () => {
  const cwd = await Deno.makeTempDir({ prefix: "bash-file-" });
  try {
    await Deno.writeTextFile(`${cwd}/here`, "");
    const out = await bashFile('[ -f here ] && printf "%s" "$BASH_FILE_PROBE"', [], {
      cwd,
      env: { BASH_FILE_PROBE: 'a "quoted" value' },
    });
    assertEquals(new TextDecoder().decode(out.stdout), 'a "quoted" value');
  } finally {
    await Deno.remove(cwd, { recursive: true });
  }
});
