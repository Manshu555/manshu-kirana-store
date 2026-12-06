---
name: secrets-supply-chain
description: Reviews secret handling, environment configuration, dependency vulnerabilities, lockfiles, CI/CD permissions, build scripts and software supply-chain risks.
---

# Secrets and Supply-Chain Security Skill

## Secrets
- Inspect names and references only; never print secret values or `.env` contents.
- Detect committed secrets using approved local scanners, redact output, and verify false positives.
- Check `.gitignore`, env examples, build artifacts, source maps, logs, error reporting and frontend bundles.
- Ensure VITE_ variables contain public values only; never put server credentials in frontend env.
- Check secret separation across development/test/preview/production and least privilege.
- Do not rotate or revoke keys during audit. If exposure is confirmed, recommend scoped rotation with owner approval.

## Dependencies
- Identify package manager and lockfiles; use frozen/immutable install where supported.
- Run npm audit or ecosystem-native audit in non-fixing mode first.
- Review direct and transitive vulnerable dependencies, abandoned packages, typosquatting risk, install scripts and dependency confusion.
- Do not automatically run `npm audit fix`, upgrade major versions, delete lockfiles or change dependency ranges.
- Pin CI actions to reviewed immutable commit SHAs where practical.
- Limit CI permissions, use protected environments and avoid exposing secrets to untrusted pull requests.
- Check build/deploy workflows for unreviewed code execution with production credentials.

## Output
Provide exact package/version/advisory, reachability assessment, exploit preconditions, fix version, breaking-change risk and regression tests. Do not claim every advisory is exploitable.
