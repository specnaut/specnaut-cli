**Specnaut 10 is the Markdown, and less around it.** It keeps what your harness reads — the
constitution, the skills, the agents and the phase documents — with `init`, `upgrade`, `scan`,
`self-update`, the Cloud client and all four backlog backends. The enforcement machinery around them
is gone: strong harnesses ship their own sandboxes, permission prompts and review flows. Run
`specnaut upgrade` once; `UPGRADING.md` says what it removes and what replaces it.

**Removed:** `specnaut gate`, `specnaut review`, `specnaut sandbox`, `specnaut verify-scripts`,
`record-approvals` and `record-checkout`; the PowerShell copies of the bundled scripts; the gate
runner scripts. The review phase runs your `gates.yml` commands itself, and the merge shows any
changed agent instruction file and asks once.

**`/ship` is `/release`**, because Claude Code's built-in `/ship` shadows it. `upgrade` moves the
skill and any addendum, your edits included.

**The backlog runs from `backlog.md`**: each of GitHub, GitLab, local Markdown and Specnaut Cloud is
driven by the exact `gh`, `glab` or `request.sh` commands it names, and five small scripts remain
where prose cannot be exact (the secret scan, item reads, GitHub status options, the Cloud request).

**Upgrades start from 9.x.** A project an older release wrote is refused before anything is written:
upgrade it with 9.x first.
