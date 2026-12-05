import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { UNREADABLE_OK } from "./script_runner.ts";
import {
  inSandbox,
  INSTALL,
  install,
  type Sandbox,
  stubLog,
  type World,
  writeExecutable,
} from "./install_sh_sandbox.ts";

/**
 * Where `install.sh` puts the binary: only onto a free name or a regular file, never through a link
 * or into a folder, as root and as the user alike; and with the flag that keeps `mv` off a link,
 * so one planted after the check is replaced, never followed. Every case needs a folder the user
 * cannot write, so none runs as root.
 */

/**
 * `fn` given a sandbox whose sudo may write a folder the user cannot, `plant` run on it first, and
 * a folder `elsewhere` outside it; all removed after.
 */
async function inLocked(
  plant: (locked: string, elsewhere: string) => Promise<void>,
  fn: (s: Sandbox, locked: string, elsewhere: string) => Promise<void>,
  world: (locked: string) => Promise<World> = () => Promise.resolve({}),
) {
  const [locked, elsewhere] = await Promise.all(
    ["locked", "elsewhere"].map((p) => Deno.makeTempDir({ prefix: `install-sh-${p}-` })),
  );
  await plant(locked, elsewhere);
  await Deno.chmod(locked, 0o555);
  try {
    const w = { ...await world(locked), sudoWrites: locked };
    await inSandbox(w, (s) => fn(s, locked, elsewhere));
  } finally {
    await Deno.chmod(locked, 0o755);
    for (const dir of [locked, elsewhere]) await Deno.remove(dir, { recursive: true });
  }
}

const none = () => Promise.resolve();

/** The sudo calls that moved a file to `dest`: the probes move files of their own. */
async function movesTo(s: Sandbox, dest: string): Promise<string[]> {
  const calls = (await stubLog(s, "sudo")).trim().split("\n");
  return calls.filter((c) => c.startsWith("mv ") && c.endsWith(dest));
}

/** Every name under `dir` with its text, a folder's as `/`, in order. */
async function snapshot(dir: string): Promise<string[]> {
  const out: string[] = [];
  for await (const e of Deno.readDir(dir)) {
    const at = join(dir, e.name);
    out.push(e.isFile ? `${e.name}=${await Deno.readTextFile(at)}` : `${e.name}/`);
  }
  return out.sort();
}

Deno.test({
  name:
    "install.sh sets the mode before the sudo move, moves with mv's no-link flag, runs no chmod",
  ignore: !UNREADABLE_OK, // root writes every folder, so never needs sudo for one
  fn: () =>
    inLocked(none, async (s, locked) => {
      const { code, out } = await install(s, { PREFIX: locked });
      assertEquals(code, 0, out);
      assertStringIncludes(out, `${locked} requires admin access`);
      assertEquals((await Deno.stat(join(locked, "specnaut"))).mode! & 0o777, 0o755);
      const moves = await movesTo(s, join(locked, "specnaut"));
      assertEquals(moves.length, 1, moves.join("\n"));
      assert(/^mv -f -[Th] /.test(moves[0]), moves[0]); // as the host's mv takes it
      assert(!(await stubLog(s, "sudo")).includes("chmod"), await stubLog(s, "sudo"));
    }),
});

/** What sits at the destination: a link into `elsewhere`, or a folder. */
const DESTINATIONS: [string, (dest: string, elsewhere: string) => Promise<void>][] = [
  ["a link to a folder", (dest, elsewhere) => Deno.symlink(elsewhere, dest)],
  ["a link to a file", async (dest, elsewhere) => {
    await Deno.writeTextFile(join(elsewhere, "f"), "kept\n");
    await Deno.symlink(join(elsewhere, "f"), dest);
  }],
  ["a folder", (dest) => Deno.mkdir(dest)],
];

/** `install.sh` run on `prefix`: refused, naming `dest`, which and `elsewhere` are as they were. */
async function assertRefused(s: Sandbox, prefix: string, dest: string, elsewhere: string) {
  const watched = async () => [await snapshot(elsewhere), (await Deno.lstat(dest)).isSymlink];
  const before = await watched();
  const { code, out } = await install(s, { PREFIX: prefix });
  assertEquals(code, 1, out);
  assertStringIncludes(out, `${dest} is a link or not a regular file`);
  assert(!out.includes("installed"), out);
  assertEquals(await watched(), before, "the binary went through it");
  if ((await Deno.lstat(dest)).isDirectory) assertEquals(await snapshot(dest), []);
}

for (const [what, plant] of DESTINATIONS) {
  Deno.test({
    name: `install.sh refuses ${what} at the destination, as root and as the user`,
    ignore: !UNREADABLE_OK, // root writes every folder, so never needs sudo for one
    fn: async () => {
      await inLocked((locked, e) => plant(join(locked, "specnaut"), e), async (s, locked, e) => {
        await assertRefused(s, locked, join(locked, "specnaut"), e);
        assertEquals(await movesTo(s, join(locked, "specnaut")), [], "a move was tried");
      });
      await inLocked(none, async (s, _, e) => {
        await Deno.mkdir(join(s.home, "bin"));
        await plant(join(s.home, "bin", "specnaut"), e);
        await assertRefused(s, join(s.home, "bin"), join(s.home, "bin", "specnaut"), e);
        assertEquals(await stubLog(s, "sudo"), "", "a writable PREFIX reached sudo");
      });
    },
  });
}

Deno.test({
  name: "install.sh replaces a link planted between its check and the sudo move, never follows it",
  ignore: !UNREADABLE_OK, // root writes every folder, so never needs sudo for one
  fn: () =>
    inLocked(none, async (s, locked, elsewhere) => {
      const dest = join(locked, "specnaut");
      // The move to the destination, and only it, finds a link there that was not there before.
      const plant = `case "$*" in "mv "*"${dest}") /bin/ln -s '${elsewhere}' '${dest}' ;; esac`;
      const run = `'; "$@"; rc=$?`;
      const sudo = await Deno.readTextFile(join(s.bin, "sudo"));
      assertStringIncludes(sudo, run);
      await writeExecutable(join(s.bin, "sudo"), sudo.replace(run, `'; ${plant}; "$@"; rc=$?`));
      const { code, out } = await install(s, { PREFIX: locked });
      assertEquals(code, 0, out);
      assertEquals(await snapshot(elsewhere), [], "the move followed the link");
      assert((await Deno.lstat(dest)).isFile, "the planted link is still there");
    }),
});

/** Replaces the sandbox's `mv` with one that takes neither -T nor -h, as some systems' mv does. */
async function plainMv(s: Sandbox) {
  const real = await Deno.readLink(join(s.bin, "mv"));
  await Deno.remove(join(s.bin, "mv"));
  const refuse = `echo "mv: illegal option" >&2; exit 1`;
  await writeExecutable(
    join(s.bin, "mv"),
    `#!/bin/sh\ncase " $* " in *" -T "* | *" -h "*) ${refuse} ;; esac\nexec '${real}' "$@"\n`,
  );
}

const PLAIN = "sudo's mv cannot be kept off a link";

Deno.test({
  name:
    "install.sh refuses a sudo move whose mv cannot be kept off a link; an explicit PREFIX aborts",
  ignore: !UNREADABLE_OK, // root writes every folder, so never needs sudo for one
  fn: () =>
    inLocked(none, async (s, locked) => {
      await plainMv(s);
      const { code, out } = await install(s, { PREFIX: locked });
      assertEquals(code, 1, out);
      assertStringIncludes(out, `${PLAIN} at ${join(locked, "specnaut")}`);
      assertStringIncludes(out, "you set PREFIX explicitly");
      assertEquals(await snapshot(locked), [], "the binary was moved without the flag");
    }),
});

Deno.test({
  name: "install.sh falls back to ~/.local/bin when the default PREFIX's sudo mv has no such flag",
  ignore: !UNREADABLE_OK, // root writes every folder, so never needs sudo for one
  fn: () =>
    inLocked(none, async (s, locked) => {
      await plainMv(s);
      const { code, out } = await install(s, { PREFIX: "" }); // unset: the default, here `locked`
      assertEquals(code, 0, out);
      assertStringIncludes(out, PLAIN);
      assertStringIncludes(out, `installed to ${join(s.home, ".local/bin")} instead of ${locked}`);
      assertEquals(await snapshot(locked), [], "the binary was moved without the flag");
    }, async (locked) => ({
      // The default PREFIX is the sandbox's own locked folder, never the host's.
      script: (await Deno.readTextFile(INSTALL)).replaceAll("/usr/local/bin", locked),
    })),
});
