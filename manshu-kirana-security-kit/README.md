# Manshu Kirana Store — Security Skills Kit

This kit provides shared Agent Skills for Claude Code and Google Antigravity.
It does not audit or modify the application by itself. It supplies repeatable
instructions and a safe execution plan for agents working inside the repository.

## Install
Copy BOTH folders into the project root:
- `.agents/skills/` for Antigravity
- `.claude/skills/` for Claude Code

The duplicated skill definitions are intentional so both agents use the same policy.
After copying, restart/reload the agent and verify the skills appear in its skill list.

## First run: READ-ONLY audit
Open the project root in either agent and paste `prompts/01-read-only-audit.md`.
Do not authorize code edits until you have reviewed the audit report.

## After audit
Use `prompts/02-remediation-execution.md` only after reviewing and approving the
specific findings and phase. Run changes on a separate local branch or worktree.
No production deployment, push, cloud configuration mutation, production database
access, real payment/refund, secret rotation, or destructive migration is authorized.

## Standards and references
- OWASP ASVS 5.0.0: https://github.com/OWASP/ASVS
- OWASP Cheat Sheet Series: https://cheatsheetseries.owasp.org/
- Trail of Bits skills: https://github.com/trailofbits/skills
- Google Antigravity skills: https://antigravity.google/docs/skills
- Claude Code skills: https://docs.anthropic.com/en/docs/claude-code/skills

## Important limitation
Skills guide the coding agent; they are not a security product, certification,
penetration test, or guarantee against all attacks. Use independent review for
critical payment, authentication, cryptographic, and production changes.
