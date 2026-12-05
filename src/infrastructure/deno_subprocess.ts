import type {
  SubprocessOptions,
  SubprocessResult,
  SubprocessRunner,
} from "../application/ports.ts";
import { type Dropped, type FilteredPath, filterGitPath, gitMissing } from "./git_path.ts";
import { startOutside } from "./neutral_folder.ts";
import { programOnPath } from "./program_on_path.ts";

export type RunnerOptions = {
  /**
   * An `env` given is the child's whole environment, not additions to ours. A call that gives
   * none keeps ours either way.
   */
  readonly wholeEnv?: boolean;
  /**
   * The tree the runner keeps its programs out of, the PATH they are found on and the folder they
   * start in: the working folder's when not given.
   */
  readonly tree?: string;
};

/** The child's environment, and its PATH as kept outside the tree. */
type Launch = { readonly env: Record<string, string>; readonly path: FilteredPath };

/**
 * Programs started by their bare name (`gh`, the toolchain `specnaut check` probes), looked up
 * as every git the binary starts is: only on PATH entries outside the runner's tree
 * (`git_path.ts`), so a `gh` a checkout carries in its folders is never the one that runs. The
 * spawn is handed the file found there (`programOnPath`), never the bare name: Windows would look
 * in the working folder first. It starts outside that tree too (`neutral_folder.ts`).
 */
export class DenoSubprocessRunner implements SubprocessRunner {
  constructor(readonly options: RunnerOptions = {}) {}

  async run(cmd: string, args: string[], opts?: SubprocessOptions): Promise<SubprocessResult> {
    const { env, path } = this.launch(opts);
    const { kept, dropped } = path;
    // No entry left finds nothing: a child with no PATH is looked up on ours, unfiltered.
    const { program, refused } = programOnPath(cmd, path);
    if (program === undefined) return notFound(gitMissing(missing(cmd, kept), dropped, refused));
    const p = new Deno.Command(program, {
      args,
      ...startOutside(path.top, env),
      stdin: opts?.stdin ? "piped" : "null",
      stdout: "piped",
      stderr: "piped",
    });
    try {
      return await output(p.spawn(), opts?.stdin);
    } catch (err) {
      return failed(err, cmd, dropped);
    }
  }

  private launch(opts?: SubprocessOptions): Launch {
    const whole = this.options.wholeEnv === true && opts?.env !== undefined;
    const given = whole ? opts?.env : { ...Deno.env.toObject(), ...opts?.env };
    return outsideTree(given ?? {}, this.options.tree ?? Deno.cwd());
  }
}

/**
 * `given` with its PATH kept outside the tree `tree` is in, under one spelling: Windows would see
 * `Path` and `PATH` as two. No entry left, no PATH at all, never an empty one.
 */
function outsideTree(given: Record<string, string>, tree: string): Launch {
  const entries = Object.entries(given);
  const rest = Object.fromEntries(entries.filter(([k]) => k.toUpperCase() !== "PATH"));
  const path = entries.findLast(([k]) => k.toUpperCase() === "PATH")?.[1] ?? "";
  const filtered = filterGitPath(path, tree);
  if (filtered.kept === "") return { env: rest, path: filtered };
  return { env: { ...rest, PATH: filtered.kept }, path: filtered };
}

/** Why `cmd` was not found on the entries `kept`. */
const missing = (cmd: string, kept: string) =>
  kept === "" ? "no PATH entry outside the repository" : `${cmd} is not on the PATH`;

async function output(child: Deno.ChildProcess, stdin?: string): Promise<SubprocessResult> {
  if (stdin) {
    const writer = child.stdin.getWriter();
    await writer.write(new TextEncoder().encode(stdin));
    await writer.close();
  }
  const { code, stdout, stderr } = await child.output();
  return {
    code,
    stdout: new TextDecoder().decode(stdout),
    stderr: new TextDecoder().decode(stderr),
  };
}

/**
 * Synthesise POSIX-style exit codes for the failure modes that surface as exceptions on
 * `Deno.Command.spawn()`, so probes can render a clean fail/warn row instead of a stack trace.
 */
function failed(err: unknown, cmd: string, dropped: Dropped | undefined): SubprocessResult {
  // 127: not on the PATH, which names the entry left out: the program may sit there.
  if (err instanceof Deno.errors.NotFound) {
    return notFound(gitMissing(`${cmd} is not on the PATH`, dropped));
  }
  if (err instanceof Deno.errors.PermissionDenied || err instanceof Deno.errors.NotCapable) {
    // 126: the program exists but cannot be executed (chmod 000, --allow-run denial, SELinux).
    return { code: 126, stdout: "", stderr: `${cmd}: permission denied` };
  }
  throw err;
}

const notFound = (stderr: string): SubprocessResult => ({ code: 127, stdout: "", stderr });
