import { armExitTrap } from "../../src/infrastructure/exit_trap.ts";

/**
 * A process for `exit_trap_test.ts`: arms three traps, `first`, `second` and `third`, disarms the
 * second, prints `armed`, then ends as asked (`exit`, or `signal`: it waits to be stopped). Each
 * trap prints its name when it runs. With `throw`, a fourth trap, the newest, of two steps: the
 * first throws an error whose message holds terminal escapes, the second prints `after`; then the
 * process exits.
 */
const [how] = Deno.args;
const traps = ["first", "second", "third"].map((name) => armExitTrap(() => console.log(name)));
traps[1]();
if (how === "throw") {
  const fails = () => {
    throw new Error("\x1b[2Jcleared");
  };
  armExitTrap(fails, () => console.log("after"));
}
console.log("armed");
if (how === "exit" || how === "throw") Deno.exit(0);
if (how === "signal") await new Promise((done) => setTimeout(done, 60_000));
