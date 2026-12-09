---
name: backlog-reference-contract
description: Defines how a backlog item is named when shown to the user — number, title, and a backend-resolved link. Preloaded, not user-invocable.
user-invocable: false
constitution-exempt: an output-format contract preloaded by entry points that already read the constitution first
---

# backlog-reference-contract

This skill defines the **backlog reference** — the way a task, user story, or
epic is written whenever it is shown to the user. It exists so the rule is
stated **once**. Every agent, skill, phase, command, and project document that
mentions an item points here; none of them restates it.

A bare `#42` is opaque. The reader has to leave the conversation and look the
item up in the tracker just to know what the sentence is about — and worse, to
decide whether to approve an action taken on it. The number identifies the item
to the tracker; the title identifies it to the human.

## Format

```text
[#<number> — <title>](<url>)      link resolves
#<number> — <title>               no url resolvable
#<number>                         title unavailable — last resort only
```

Examples:

```text
[#42 — Add pagination to the export endpoint](https://github.com/acme/my-app/issues/42)
#42 — Add pagination to the export endpoint
```

## Rules

- **Never a number alone** when the title is available. The pair is the unit.
- **Title verbatim.** Do not paraphrase, re-case, or summarise it. Truncate only
  past 80 characters, with a trailing `…`.
- **Link the whole pair**, not just the number — the title is the click target a
  reader actually aims at.
- **Applies to every rendering**: prose, tables, lists, status blocks, commit
  bodies, and prompts that seek the user's approval for something. A confirmation
  prompt naming a bare number is the worst case, because the user is being asked
  to authorise an action on an item they cannot identify.
- **One reference per mention is enough.** In a table, the reference belongs in
  one column; do not repeat the number in a neighbouring one.
- **Never fabricate a URL.** If it cannot be resolved from configuration, fall
  back — see below. A wrong link is worse than no link.

## Resolving the URL

The backlog backend is whatever the project configured: the backend recorded in
`.specnaut/installed.lock`, its coordinates in `.specnaut/backlog-config.yml`.
Resolve the URL by this table and nothing else.

| Backend | Resolves to | From |
|---|---|---|
| `github` | `https://github.com/<repo>/issues/<n>` | `repo` |
| `gitlab` | `<host>/<path>/-/issues/<n>` | `host` + `project_id` |
| `local` | relative path `.specnaut/backlog/<n>-<slug>.md` | the task file on disk |
| `project` | the task's `url`, as the API returns it | the item's `url:` line in the items file |

**GitLab `project_id` is the `group/project` path**, never a numeric id, so it
links directly.

**Specnaut Project gives the address; nothing builds it.** On Specnaut Project the number is written
the way the board writes it, `<project_key>-<n>`, so the reference reads
`[PROJECT-42 — <title>](https://app.example.com/t/PROJECT-42)`, its link the task's
`url`. `read-items.sh` writes that `url` on the item's `url:` line when the task
carries a plain http(s) address. A task with no `url` — a deployment with no
public origin configured — takes the no-link fallback, `PROJECT-42 — <title>`, and
that is defined behaviour: nothing reports an error.

> **Never construct a browser URL from the API host.** An API base is not a web
> origin; the guess is wrong more often than right, and a wrong link sends the
> user somewhere that does not exist. The `url` the API returns is the only Specnaut Project
> link.

## Degradation

Resolution is best-effort and must never block. Walk down until something works:

1. `[#<n> — <title>](<url>)` — full reference.
2. `#<n> — <title>` — URL unresolvable: unknown backend, missing or half-filled
   config, a backend with no web address, or a failed lookup.
3. `#<n>` — the title itself is unavailable. Last resort.

Never raise an error, never stall a workflow, and never omit the reference
entirely because it could not be made perfect. A degraded reference is still
more useful than none.
