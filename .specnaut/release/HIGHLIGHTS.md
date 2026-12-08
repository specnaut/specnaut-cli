**The chain stops less.** Under `merge: auto`, a change to an instruction file or a gate no longer
asks before merging, and the plan decides an open product question and records it, instead of
stopping to ask. Every bundled phase now ends by invoking the next one or saying why it cannot. A
review seat that does not report is reviewed by the session itself. A finding already filed is
counted apart, so it no longer fails the verdict.

**Every refusal names its repair.** `land-feature.sh`, the spec-folder scripts, `epic-status.sh` and
the intake gate now say what to run next when they stop you. The intake gate settles a pending
landing itself. A hook that cannot run lets the call through instead of blocking it.

**The Cloud backlog holds up at size and under load.** The list, column, board and open-children
reads follow every page past 200 tasks. A 429 or 503 from the backend is waited out and retried
instead of failing the row. Any Cloud task can be labelled, and its state is read from the board's
done column.

**Windows checkouts stay working.** Specnaut ships a line-ending rule for `.claude/hooks` and
`.claude/scripts`, so a Windows checkout keeps them LF. `specnaut upgrade` rewrites a CRLF copy of a
file it wrote instead of keeping it as customised. On Windows, a PATH entry next to the repository
is no longer judged as inside it.

**On Codex, trust the hooks again after upgrading.** Every command in `.codex/hooks.json` changed,
and Codex runs none of them until you approve them in `/hooks`. The upgrade notes say more.
