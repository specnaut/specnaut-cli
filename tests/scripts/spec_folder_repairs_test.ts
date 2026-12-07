import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { git } from "./git_sandbox.ts";
import { BASH, entry, SCRIPTS } from "./script_runner.ts";

/**
 * cli#867 — a spec-folder script that refuses names the repair the agent applies before it runs
 * the script again (`SKILL.md` § A refusal names its repair). One case per refusal of
 * `check-prerequisites.sh` and `create-new-feature.sh`: each exits 1, and its stderr carries the
 * `Repair:` the phase hands on — asserted as the line the path prints, never as an absence.
 */

type Case = {
  label: string;
  script: "check-prerequisites" | "create-new-feature";
  args: string[];
  /** Builds the refusing state in a fresh repository on `main`, holding `.specnaut/`. */
  setup: (dir: string) => Promise<void>;
  repair: string;
};

const write = async (dir: string, file: string, text: string) => {
  await Deno.mkdir(join(dir, file, ".."), { recursive: true });
  await Deno.writeTextFile(join(dir, file), text);
};

const CASES: Case[] = [
  {
    label: "an unknown option",
    script: "check-prerequisites",
    args: ["--bogus"],
    setup: async () => {},
    repair: "Repair: run it with the options --help lists.",
  },
  {
    label: "HEAD is no feature branch",
    script: "check-prerequisites",
    args: ["--json"],
    setup: async () => {},
    repair:
      "Repair: check out the feature's branch, the last segment of feature_directory in .specnaut/feature.json (named like 001-feature-name or 20260319-143022-feature-name), or run /task plan to create one.",
  },
  {
    label: "the feature directory does not exist",
    script: "check-prerequisites",
    args: ["--json"],
    setup: async (dir) => void await git(dir, "checkout", "-q", "-b", "012-thing"),
    repair: "Repair: run /task plan for the item, which creates it, then run this again.",
  },
  {
    label: "the feature directory holds no plan.md",
    script: "check-prerequisites",
    args: ["--json"],
    setup: async (dir) => {
      await git(dir, "checkout", "-q", "-b", "012-thing");
      await write(dir, ".specnaut/specs/012-thing/notes.md", "x\n");
    },
    repair: "Repair: run /task plan for the item, which writes it, then run this again.",
  },
  {
    label: "feature.json names another feature than the branch",
    script: "check-prerequisites",
    args: ["--json"],
    setup: async (dir) => {
      await git(dir, "checkout", "-q", "-b", "012-thing");
      await write(
        dir,
        ".specnaut/feature.json",
        '{ "feature_directory": ".specnaut/specs/013-other" }\n',
      );
    },
    repair:
      "Repair: check out the branch feature.json names, or fix .specnaut/feature.json to name the current feature (SPECIFY_FEATURE_DIRECTORY overrides deliberately).",
  },
  {
    label: "two spec directories share the branch's prefix",
    script: "check-prerequisites",
    args: ["--json"],
    setup: async (dir) => {
      await git(dir, "checkout", "-q", "-b", "012-thing");
      await write(dir, ".specnaut/specs/012-a/plan.md", "x\n");
      await write(dir, ".specnaut/specs/012-b/plan.md", "x\n");
    },
    repair:
      "Repair: name the feature's own directory as feature_directory in .specnaut/feature.json.",
  },
  {
    label: "the numbered branch already exists",
    script: "create-new-feature",
    args: ["--json", "--number", "5", "--short-name", "thing", "a thing"],
    setup: async (dir) => void await git(dir, "branch", "005-thing"),
    repair: "Repair: run this again without --number, which takes the next free number.",
  },
  {
    label: "git cannot create the branch",
    script: "create-new-feature",
    args: ["--json", "--number", "5", "--short-name", "thing", "a thing"],
    // A held ref lock: the branch does not exist, and git refuses to create it.
    setup: async (dir) => {
      await Deno.mkdir(join(dir, ".git/refs/heads"), { recursive: true });
      await Deno.writeTextFile(join(dir, ".git/refs/heads/005-thing.lock"), "");
    },
    repair:
      "Repair: once no other git command holds the repository (.git/index.lock), run this again.",
  },
  {
    label: "the existing branch cannot be switched to over local changes",
    script: "create-new-feature",
    args: [
      "--json",
      "--allow-existing-branch",
      "--number",
      "5",
      "--short-name",
      "thing",
      "a thing",
    ],
    setup: async (dir) => {
      await git(dir, "checkout", "-q", "-b", "005-thing");
      await write(dir, "README.md", "the branch\n");
      await git(dir, "commit", "-qam", "branch");
      await git(dir, "checkout", "-q", "main");
      await write(dir, "README.md", "uncommitted\n");
    },
    repair:
      "Repair: set the uncommitted changes aside (git stash push --include-untracked), run this again, and report the stash; a branch checked out in another worktree (git worktree list) is planned from there.",
  },
];

for (const c of CASES) {
  Deno.test(`${c.script}: ${c.label} exits 1 and names its repair`, async () => {
    const dir = await Deno.makeTempDir({ prefix: "specnaut-repairs-" });
    try {
      await git(dir, "init", "-q", "-b", "main");
      await git(dir, "config", "user.name", "t");
      await git(dir, "config", "user.email", "t@example.test");
      await git(dir, "config", "commit.gpgsign", "false");
      await write(dir, "README.md", "base\n");
      await write(dir, ".specnaut/.keep", "");
      await git(dir, "add", "-A");
      await git(dir, "commit", "-qm", "base");
      await c.setup(dir);
      const r = await entry(SCRIPTS, c.script, c.args, dir);
      const detail = `${BASH} ${c.script}: ${r.stderr}`;
      assertEquals(r.code, 1, detail);
      const repairs = r.stderr.split(/\r?\n/).flatMap((l) => {
        const at = l.indexOf("Repair: ");
        return at === -1 ? [] : [l.slice(at)];
      });
      assertEquals(repairs, [c.repair], detail);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  });
}
