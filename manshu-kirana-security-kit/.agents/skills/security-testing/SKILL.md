---
name: security-testing
description: Plans and runs safe local security tests, static analysis, dependency scans, secret scans and regression tests with reproducible evidence.
---

# Security Testing Skill

## Safety gates
- Confirm working directory and local/test environment before every command.
- Inspect scripts and tool help before execution.
- Never run scans against production without explicit authorization and a written scope.
- No destructive tests, DoS, brute force, credential stuffing, live payment/refund, real customer data, or exploit chaining.
- Run scanners in report-only mode first. Do not use auto-fix flags during audit.
- Preserve test data and existing working tree. Record baseline status before any command that might write files.

## Suggested local tool categories
Choose tools only after checking ecosystem compatibility and license:
- SAST: Semgrep rulesets appropriate to JavaScript/TypeScript.
- Dependency: `npm audit` report-only; OSV-Scanner.
- Secret detection: Gitleaks in local repository with redacted output.
- Static code quality: ESLint and TypeScript checks.
- Dynamic tests: existing Jest/Vitest/Supertest/Playwright suites against localhost/test DB only.
- Headers/TLS: inspect preview/local configuration; do not probe production unless explicitly approved.
- SBOM: CycloneDX tooling if needed.

## Test strategy
1. Existing unit/integration tests baseline.
2. Add negative authorization tests.
3. Add crypto/token boundary tests.
4. Add payment/webhook signature and replay tests using mocks.
5. Add validation/injection tests.
6. Add upload tests using harmless fixtures.
7. Add rate-limit tests without load generation.
8. Run full regression suite and build.

## Evidence
Record exact tool versions, commands, exit codes, findings, false positives, files changed and test results. Do not expose secrets in reports.
