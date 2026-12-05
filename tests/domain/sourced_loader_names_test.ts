import { assertEquals } from "@std/assert";
import { commandPaths } from "../../src/domain/command_targets.ts";

/**
 * A builtin bash loads, a module zsh loads, and the program zsh runs for a command of redirects
 * alone are found by a name the text does not hold: a source that sets or binds one is not read
 * whole. A file named by its path is a candidate as written, and a here-doc's body is read line by
 * line as well.
 */

const enc = (s: string) => new TextEncoder().encode(s);
/** A slash command's ```! block: read through the shell's words alone. */
const block = (command: string) =>
  commandPaths(".claude/commands/c.md", enc(`\`\`\`!\n${command}\n\`\`\`\n`), () => false);

Deno.test("a source that sets or binds a name a builtin, a module or zsh's null command is found by is not read whole", () => {
  const sets = [
    "module_path=(mods); zmodload x",
    "module_path+=(mods); zmodload x",
    "MODULE_PATH=mods",
    "export MODULE_PATH=mods",
    "BASH_LOADABLES_PATH=mods enable -f x x",
    "BASH_LOADABLES_PATH+=:mods; enable -f x x",
    "read BASH_LOADABLES_PATH",
    "NULLCMD=x",
    "READNULLCMD=x",
    "export READNULLCMD=x",
  ];
  assertEquals(sets.filter((command) => block(command).whole), []);
});

Deno.test("the same forms with a name no loader reads leave the reading whole", () => {
  const neutral = [
    "foo_path=(mods); zmodload x",
    "foo_path+=(mods); zmodload x",
    "FOO=mods",
    "export FOO=mods",
    "FOO=mods enable -f x x",
    "FOO+=:mods; enable -f x x",
    "read FOO",
    "zmodload x",
    "export FOO=x",
  ];
  assertEquals(neutral.filter((command) => !block(command).whole), []);
});

Deno.test("a builtin or a hashed program named by its path is a candidate as written", () => {
  const named: [string, string][] = [
    ["hash -p tools/x lint; lint", "tools/x"],
    ["enable -f ./x.so foo", "x.so"],
    ["enable -f x x", "x"],
  ];
  for (const [command, path] of named) {
    const found = block(command);
    assertEquals([found.whole, found.paths.includes(path)], [true, true], command);
  }
});

Deno.test("a here-doc's body is read line by line as well", () => {
  const body = "npm run build\n. ./env.sh\nEOF";
  const plain = block(`cat <<EOF\n${body}`);
  assertEquals([plain.whole, plain.paths.includes("package.json"), plain.sourced], [
    true,
    true,
    ["env.sh"],
  ]);
  const quoted = block(`cat <<EOF\n'"( \`$(\n${body}`);
  assertEquals([quoted.whole, quoted.paths.includes("package.json"), quoted.sourced], [
    false,
    true,
    ["env.sh"],
  ]);
});

Deno.test("a quote inside a command substitution leaves the reading not whole", () => {
  const quoted = [": $(printf ')') ; ./x.sh", '"$(echo ")")"; ./x.sh'];
  assertEquals(quoted.filter((command) => block(command).whole), []);
});
