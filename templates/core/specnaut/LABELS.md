# Specnaut semantic labels

Specnaut ships a canonical set of generic, semantic labels that every
project should agree on. They are deliberately stack-agnostic — no
`frontend`, `backend`, `ios`, etc. Pick those per project and add them
on top of this baseline if you need them.

| Label         | Color     | Purpose                                                        |
|---------------|-----------|----------------------------------------------------------------|
| `bug`         | `#d73a4a` | Defect / regression (GitHub default — already present)         |
| `security`    | `#b60205` | Security-sensitive work (auth, secrets, RCE, supply chain)     |
| `refactor`    | `#0e8a16` | Internal cleanup with no behavior change                       |
| `docs`        | `#0075ca` | Documentation-only change                                      |
| `tech-debt`   | `#fbca04` | Known shortcut to repay later                                  |
| `dx`          | `#5319e7` | Developer experience (tooling, onboarding, ergonomics)         |
| `performance` | `#e99695` | Latency, throughput, or memory improvements                    |
| `dependency`  | `#cccccc` | Dependency bump or vendoring                                   |

## Bootstrapping the set

### GitHub backend

Create each missing label once, never editing or deleting an existing one:
`gh label create <name> --repo <repo> --color <hex> --description "<text>"` for each row above
that `gh label list --repo <repo>` does not show. GitHub ships `bug` by default.

### GitLab backend

The same, with `glab label create --name <name> --color '#<hex>' --description "<text>"`.

### Local Markdown backend

There are no labels — the local backend tracks tags in task-file
frontmatter (`tags:` array). When in doubt, draw from the same vocabulary
above so projects that later migrate to a remote backend keep continuity.

## Conventions

- **Don't rename Specnaut's labels.** The `product-owner` agent
  recognises them by name when grooming.
- **Add domain labels in addition** — `frontend`, `auth`, `billing` —
  but keep this base set stable.
- **`priority:*` and `size:*` labels are deprecated.** Specnaut now
  writes those to native Project V2 fields (`Priority` / `Size`) when
  available — see `set-status.sh`. Existing label-only projects still
  work via the same fallback path.
