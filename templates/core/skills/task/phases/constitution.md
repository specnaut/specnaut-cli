
Read `docs/constitution.md` before anything else: it is this project's binding rules, and no agent edits it unasked.

## User Input

```text
$ARGUMENTS
```

You **MUST** consider the user input before proceeding (if not empty).

## Outline

The project's constitution is `docs/constitution.md`. It is the team's document, not Specnaut's:
Specnaut bootstrapped it once and only reads it since. An amendment is exceptional and happens only
because the user asked for it. An agent never amends it on its own initiative.

The same verb changes the three **gate configs**, which hold the settings the project's gates read:
`.specnaut/size-limits.yml`, `.specnaut/boundaries.yml` and `.specnaut/ui.yml`. They are not the
constitution, so they take no version bump.

### Steps

1. **The reason.** If the request does not say why the change is needed, ask, in one question.
   Nothing is drafted without a reason the user gave: it goes into the commit body.
2. **Read** the current file. If `docs/constitution.md` is missing, run `/specnaut upgrade
   --no-self-update` first, which bootstraps it, then read it. Never recreate it from memory.
3. **Draft** the smallest change that serves the reason:
   - Keep each principle declarative and checkable: a short rule, and a `Check:` line a reviewer
     can apply to a plan or a diff.
   - Keep the constitution to principles. Delivery status, task and epic narratives, and dated
     incident history do not belong in it: link the issue or spec that holds them instead. The file
     is read by every planning and review step, and the size limits hold it to its own
     `constitution` unit.
   - No HTML comments, no change log, no report inside the file: git history is the record.
   - No import: a line holding `@` followed by a path is refused, whoever asks. Claude Code loads
     the file into every session and would follow the import, unguarded, into every one.
4. **Bump `Version:`** (the footer line) for a constitution change, by semantic versioning:
   - MAJOR: a principle removed, or redefined so that existing code may now violate it.
   - MINOR: a principle added, or materially expanded.
   - PATCH: wording, clarification, a typo.

   Shrinking the file never licenses dropping a principle: a removal still takes the MAJOR bump.
   A gate config change has no version.
5. **Write** the change to the file it names. Nothing else is touched.
6. **Commit** it alone. The subject names the change; the body carries the reason, in the user's
   words, and for the constitution the version change:

   ```text
   docs(constitution): <what changed>

   Reason: <the reason the user gave>
   Version: 1.2.0 → 1.3.0
   ```

7. **Report** the diff, the new version (or the config written) and the commit.

If a principle now conflicts with the code, or with another principle, the report names the conflict
and the question it leaves the team. Never resolve it by amending the constitution on your own initiative.
