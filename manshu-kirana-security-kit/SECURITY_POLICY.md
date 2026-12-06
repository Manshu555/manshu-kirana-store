# Project Security Policy for AI Coding Agents

## Default authorization
The default mode is READ-ONLY. The user must explicitly approve each remediation phase.
Approval to audit is not approval to modify. Approval to modify locally is not approval
to commit, push, deploy, run migrations, or change production/cloud settings.

## Hard prohibitions unless separately approved
- No production database connections, queries, writes, migrations, seeds or exports.
- No production payment, refund, webhook replay, customer messaging or order placement.
- No production secret rotation/revocation or cloud-console changes.
- No git commit, push, PR creation, merge, release or deployment.
- No destructive, denial-of-service, brute-force or intrusive tests.
- Never reveal secrets, private keys, access tokens, password hashes, payment credentials,
  personal customer data or full sensitive request bodies.

## Required process
1. Confirm repo root, branch, commit and clean/dirty working tree.
2. Read project docs and scripts; treat docs as claims to verify.
3. Create a baseline inventory and threat model.
4. Produce an evidence-backed audit report before editing.
5. Propose a phased remediation plan with file list, risk, migration impact and tests.
6. Wait for explicit approval for a named phase.
7. Make the smallest local changes; no unrelated refactors.
8. Run targeted tests, then full tests/build; report exact outcomes.
9. Review diff for secrets, unintended files and behavior changes.
10. Stop before commit/push/deploy and request separate approval.

## Finding quality
A finding must include title, severity, confidence, affected component, exact evidence,
attack preconditions, impact, remediation, regression test and residual risk. Separate
confirmed vulnerabilities from suspected risks and missing evidence.

## Stop conditions
Stop and ask if tests require production credentials, a real payment, real customer data,
a destructive migration, external scanning, key rotation, or any irreversible action.
