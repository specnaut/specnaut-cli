import { assertEquals } from "@std/assert";
import { dirname, fromFileUrl, join } from "@std/path";
import { exists, killNamed } from "./sandbox_live_fixture.ts";
import { POSIX } from "./sandbox_runner_fixture.ts";

/**
 * A container run stopped by a signal removes its containers on the way out, and with them what
 * was written for the run where nothing still reads it. Stopped in its client, docker's folder
 * goes, as its client read the profile when the run started; podman's is kept, as the watchdog's
 * removal, which outlives the CLI, still reads the containers.conf in it. Stopped before its client
 * started, in the filter probe or before it, no watchdog exists and the folder goes for both. The
 * probe's own container and folder go first: what was set up last is torn down first.
 */

/** Seconds no other test sleeps, so the fake engine's `run` can be found and ended. */
const MARKER = "sleep 30.241";
const NAME = "specnaut-sandbox-i1";

/**
 * A fake engine, handed first the file it stands in for. On `run` it records the command's last
 * word in `<base>/command`, then the profile it is handed in `<base>/handed`, then hangs; on `rm`,
 * it appends that file and its words to `<base>/removed`.
 */
function fakeEngine(base: string): string {
  const at = (file: string) => `"${join(base, file)}"`;
  return [
    "#!/bin/sh",
    "program=$1; shift",
    "seccomp=; last=",
    'for a in "$@"; do case "$a" in seccomp=*) seccomp=$a;; esac; last=$a; done',
    'if [ "$1" = --default-mounts-file ]; then shift 2; fi',
    `case "$1" in rm) echo "$program $*" >> ${at("removed")} ;; run)`,
    `  printf '%s' "$last" > ${at("command")}`,
    `  printf '%s' "$seccomp" > ${at("handed.tmp")} && mv ${at("handed.tmp")} ${at("handed")}`,
    `  exec ${MARKER} ;;`,
    "esac",
    "",
  ].join("\n");
}

/** Waits until `path` exists, failing past `ms`. */
async function appeared(path: string, ms = 15_000): Promise<void> {
  for (const until = Date.now() + ms; !exists(path);) {
    if (Date.now() > until) throw new Error(`${path} never appeared`);
    await new Promise((done) => setTimeout(done, 50));
  }
}

const CHILD = fromFileUrl(new URL("./sandbox_interrupted_runner.ts", import.meta.url));
const FLAGS = ["--allow-read", "--allow-write", "--allow-run", "--allow-env"];

type Stopped = { code: number; folder: string; command: string; removed: string[] };

/** A run on `engine` stopped by SIGTERM at `stage` (`sandbox_interrupted_runner.ts`). */
async function stopped(engine: string, stage: string, check: (s: Stopped) => void) {
  const base = await Deno.makeTempDir({ prefix: "specnaut-interrupt-" });
  const fake = join(base, "engine");
  await Deno.writeTextFile(fake, fakeEngine(base), { mode: 0o755 });
  const child = new Deno.Command(Deno.execPath(), {
    args: ["run", ...FLAGS, CHILD, engine, fake, stage],
    stdout: "null",
    stderr: "null",
  }).spawn();
  let folder = "";
  try {
    await appeared(join(base, "handed"));
    folder = dirname(Deno.readTextFileSync(join(base, "handed")).slice("seccomp=".length));
    child.kill("SIGTERM");
    const code = (await child.status).code;
    const read = (file: string) =>
      exists(join(base, file)) ? Deno.readTextFileSync(join(base, file)) : "";
    const removed = read("removed").split("\n").filter((l) => l !== "");
    check({ code, folder, command: read("command"), removed });
  } finally {
    if (folder !== "" && exists(folder)) await Deno.remove(folder, { recursive: true });
    await Deno.remove(base, { recursive: true });
    killNamed(MARKER);
  }
}

/** The words of `engine`'s removal of container `name`, started at the engine's file. */
const removal = (engine: string, name: string) =>
  [`/opt/engines/${engine}`, "rm", "--force", ...(engine === "podman" ? ["--ignore"] : []), name]
    .join(" ");

for (const [engine, kept] of [["podman", true], ["docker", false]] as const) {
  Deno.test({
    name: `engine interrupt: a ${engine} run stopped by SIGTERM ${kept ? "keeps" : "removes"} ` +
      "its folder",
    ignore: !POSIX,
    fn: () =>
      stopped(engine, "client", ({ code, folder, removed }) => {
        assertEquals(code, 143);
        assertEquals(exists(folder), kept);
        assertEquals(removed, [removal(engine, NAME)]);
      }),
  });

  Deno.test({
    name: `engine interrupt: a ${engine} run stopped in its filter probe removes the probe's ` +
      "container and folder, then the run's, and its folder",
    ignore: !POSIX,
    fn: () =>
      stopped(engine, "probe", ({ code, folder, command, removed }) => {
        assertEquals(code, 143);
        assertEquals(removed, [removal(engine, `${NAME}-filter`), removal(engine, NAME)]);
        assertEquals(dirname(command).includes("specnaut-filter-probe-"), true, command);
        assertEquals(exists(dirname(command)), false, "the probe's folder is left");
        assertEquals(exists(folder), false, "the run's folder is left");
      }),
  });

  Deno.test({
    name: `engine interrupt: a ${engine} run stopped before its probe starts removes its folder`,
    ignore: !POSIX,
    fn: () =>
      stopped(engine, "before", ({ code, folder, removed }) => {
        assertEquals(code, 143);
        assertEquals(removed, [removal(engine, NAME)]);
        assertEquals(exists(folder), false, "the run's folder is left");
      }),
  });
}
