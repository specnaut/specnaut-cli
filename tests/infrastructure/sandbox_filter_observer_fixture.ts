import { dirname, join } from "@std/path";
import type {
  ProcessLauncher,
  ProcessSpec,
  Started,
} from "../../src/infrastructure/sandbox_process.ts";

/** What `sandbox_filter_observer_test.ts` runs its observer on: a launcher standing in for one. */

/** What the probe's launch does: answers, cannot start, or never ends until it is stopped. */
export type Answer = { code: number; stdout: string; stderr?: string } | Error | "hangs";
/** The probe's answer; how every removal ends; whether the probe's folder can be removed. */
export type Fake = { answer: Answer; removal?: { code: number; stderr: string }; stuck?: boolean };

/** A process that has ended with `code`, having printed `stdout` and `stderr`. */
function ended(code: number, stdout = "", stderr = ""): Started {
  const end = Promise.resolve(code);
  const [out, err] = [stdout, stderr].map((t) => Promise.resolve(t));
  return { pid: 4001, ended: end, exited: end, stdout: out, stderr: err, stop() {}, release() {} };
}

/** A process that ends, with 137, only once it is stopped. */
function hanging(): Started {
  let stop = () => {};
  const end = new Promise<number>((ok) => (stop = () => ok(137)));
  const none = Promise.resolve("");
  return { pid: 4001, ended: end, exited: end, stdout: none, stderr: none, stop, release() {} };
}

/**
 * A launcher whose first launch, the probe's, does as `answer` says, having read the probe file it
 * is handed (and, when `stuck`, left a folder in its folder that cannot be emptied); every later
 * one, a removal, ends as `removal` says.
 */
export function probeLauncher({ answer, removal = { code: 0, stderr: "" }, stuck = false }: Fake) {
  const launches: ProcessSpec[] = [];
  const probe: { bytes?: Uint8Array; mode?: number | null; dirMode?: number | null } = {};
  const launcher: ProcessLauncher = {
    start(spec): Started {
      launches.push(spec);
      if (launches.length > 1) return ended(removal.code, "", removal.stderr);
      if (answer instanceof Error) throw answer;
      const file = spec.args.at(-1)!;
      [probe.bytes, probe.mode] = [Deno.readFileSync(file), Deno.statSync(file).mode];
      probe.dirMode = Deno.statSync(dirname(file)).mode;
      if (stuck) stuckIn(dirname(file));
      return answer === "hangs" ? hanging() : ended(answer.code, answer.stdout, answer.stderr);
    },
    runSync: () => 0,
  };
  return { launcher, launches, probe };
}

/** A folder in `dir` holding a file, and closed to writes: `dir` cannot be removed. */
function stuckIn(dir: string): void {
  Deno.mkdirSync(join(dir, "stuck"));
  Deno.writeTextFileSync(join(dir, "stuck", "file"), "");
  Deno.chmodSync(join(dir, "stuck"), 0o500);
}
