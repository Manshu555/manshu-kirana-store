# Prompt 2 — Execute one approved remediation phase locally

Use the approved phase and finding IDs supplied by the user. If no phase/finding IDs
are specified, do not edit; ask for approval.

Before editing:
- Confirm repo root, branch, commit and working tree.
- Re-read relevant findings and inspect exact code paths.
- List files expected to change and explain compatibility/migration risks.
- Confirm no production credentials or live services are needed.

Implementation:
- Work locally only, preferably on a dedicated branch/worktree.
- Fix only approved findings; avoid unrelated refactors.
- Preserve existing business behavior and data compatibility.
- Add regression tests proving the vulnerability is blocked.
- Never hardcode secrets or weaken security controls to make tests pass.
- Do not rotate production keys, alter production data, or run migrations against
  production.
- Do not commit, push, open PR, merge, or deploy.

Validation:
- Run targeted tests, then the full existing test suite and build where feasible.
- Run report-only security scans.
- Inspect the complete diff and scan changed files for accidental secrets.
- Report modified files, findings addressed, commands, test results, failures,
  compatibility concerns and remaining risks.

Stop before any external or irreversible action and request separate approval.
