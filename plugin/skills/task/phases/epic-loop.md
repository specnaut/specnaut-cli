# The epic loop — one branch, one commit per child, one merge

Loaded by `phases/implement.md` when the item is an **epic with open sub-issues**. A standalone item
is one commit and one merge; none of this applies to it.

## One plan, one report

**One `plan` for the whole epic** — one brief, one decision table covering every child — and exactly
**one plan report**, which stops nothing. N children used to mean N interruptions, each after the work was
done: the most expensive moment to interrupt anyone, for an answer that is almost always yes.

The whole epic is already on one branch and its card is In progress; this phase creates no branch.

## The loop

**Board sub-issues, one per commit**: one child = one sub-issue = one commit. For each child, in
dependency order:

1. **Move its own card to In progress.**
2. **Implement it**, from the brief's rows that concern it.
3. **Commit it** — one commit, per `phases/epic-commits.md`, its scope carrying `T<NN>`, the
   child's ordinal in dependency order.
4. **Run the fast gate** — the `fast_gate` commands of `.specnaut/gates.yml`
   (`phases/review.md` § Run the gates). A child that fails it is **fixed in place** and the gate re-run; it
   is not an escalation.
5. **Move its card to In review.** Its commit is written; it is not Done, and its issue stays open
   until the epic merges.
6. **Next child.**

**The loop does not return to the user between children** — not for a finding, a failed gate, or
the next child.
A child's review never stops the loop: `phases/review.md` runs once per child, and its findings go
to the lead, who triages, fixes, commits against that child and moves on in the same turn.
**The last child's review is the one checkpoint** before the merge: `phases/review.md` applies to
it exactly as written; the earlier children's reviews are reported and carried, not held.

Re-read the open-children list at each iteration: a child added mid-flight is picked up. A child's
commit holds only that child's work — two children in one commit break the match resume relies on.

## Resuming, without a state file

This is the child rule. Re-entering a stopped chain as a whole is `/task resume <id>`
(`resume.md`, beside the router).

There is no state file: resume reconstructs from git. `bash .specnaut/scripts/bash/epic-status.sh`
reads the branch's commits — one `CHILD T<NN> #<child> <sha>` line per child done, one-to-one by
ordinal — and **resume at the first child with no commit**. This is the loop-context resume: a
branch with no child commit yet reads **14** (not an epic branch), or **16** when it is empty and an
earlier branch of the same epic already landed — either way, start at the first open child. Do not
use issue state as a progress signal — child issues stay open for the whole loop. Any other exit
takes its repair from `phases/merge.md` step 1, which maps them once, then the read runs again.
