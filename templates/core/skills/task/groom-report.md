# Groom report — the output contract

Loaded by the task skill's `groom` pass at its end. Split out of `groom.md`
under #562: the pass and the shape of its report change for different reasons,
and the report is a contract worth reading on its own.

End with a single summary block. **The per-ticket lines and the
size/priority-missing escalation block are mandatory contract output,
not optional** — they are how the user verifies the sizing + priority
contract was honoured.

Per-ticket lines should note when a value was persisted as a label
fallback rather than a native field — typically because the project
has no `Priority` / `Size` field, or because `priority:P3` does not
match a 3-level field. This makes the field-vs-label routing visible
in the report.

## The field-capabilities block

The **field capabilities** block is mandatory too, and **unconditional**: printed on a clean run
exactly as on a failing one. It says which fields the board had when the run read them (GitHub:
`gh project field-list`, once at the start), so a reader can tell "skipped: the board has no such
field" from "skipped: the field appeared after the read".

```
specnaut-groom report
─────────────────────
⚠  groom completed with <K> un-sized/un-prioritised tickets — re-run or fix manually
    (only emitted when K > 0, at the very top of the summary)

Fields:     read once at the start of this run
            Priority=<present|absent>   Size=<present|absent>   Estimate=<present|absent>
            StartDate=<present|absent>  TargetDate=<present|absent>
            (ALWAYS emitted — including when every field is present and nothing
             was skipped. Its absence would be the same silence it exists to remove.)

Columns:    intake=<name>  ready=<name | none — grooming without promoting>
            (from backlog-config.yml; "none" is the user's recorded choice)

Backlog:    <N> items reviewed, <P> promoted to <ready>, <C> awaiting clarification
            <R> body rewrites, <S> sized, <Z> prioritised

Per-ticket:
  ↳ <backlog-reference> → promoted/comment/closure-recommended
       size=<X> + priority=<P> (field)
  ↳ <backlog-reference> → comment
       size=<X> (field) + priority=P3 (label fallback — no native option)
  ↳ ...

⚠ promotion failed — groomed but still in <intake>:
  ↳ <backlog-reference> — <the failed move's error>
  (omit when every promotion landed; never omitted when one did not — a
   groomed item left in intake is exactly what grooming exists to prevent)

⚠ size / priority missing:
  ↳ <backlog-reference> — <reason: e.g. gh label create failed (rate-limited)>
  ↳ <backlog-reference> — <what the final read found missing>
  ↳ ...
  (omit this whole section when K == 0 — K counts every item the final read
   found incomplete; when that read failed, the run is "not verified", never K == 0)

⚠ Roadmap dates missing (GitHub backend, soft):
  ↳ <backlog-reference> — Ready since <date>, no target date set
  ↳ <backlog-reference> — In progress, no start date set
  ↳ ...
  (omit this whole section when the board has no such field — nothing is
   missing — and when the fields exist but no dates are missing)

WIP:        <wip-audit.sh's summary line, verbatim — or "not classified: <its stderr>">
  ↳ <backlog-reference> → moved to <review|ready> | commented (idle|blocked)
       | left (active|epic|blocked|idle, ready column|no promotion|epic check failed)
       | move failed: <the failed move's error>
       <the line it acted on, e.g. LANDED 12 <sha>>
  ↳ ...
  (every audited item gets a line; DEFERRED items are counted, not listed)

Stale PRs:  <S> open PRs idle > 48h
Orphan specs: <O> spec directories missing the next artefact

Next action: <one-line recommendation, or "no action needed">
```

If nothing needed action, say so explicitly. The point of the skill is
to be a **no-op when the project is healthy**.

