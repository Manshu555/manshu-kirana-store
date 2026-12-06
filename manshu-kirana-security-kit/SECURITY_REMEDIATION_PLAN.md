# Manshu Kirana Store — Proposed Security Remediation Plan

This is a proposed sequence, not a claim that any issue has already been found.

## Phase 0 — Baseline and read-only audit
- Establish current repo/branch/worktree, stack, scripts and test baseline.
- Map routes, middleware, models, external integrations and trust boundaries.
- Produce evidence-backed report and ASVS 5.0.0 mapping.
- No application changes.

## Phase 1 — Critical exposure containment (only if confirmed)
- Remove exposed credentials from code/history through an owner-approved process.
- Correct authorization bypasses, public admin functions, unauthenticated sensitive routes.
- Fail closed on payment signature verification.
- Do not rotate production credentials without a separate approval and coordinated plan.

## Phase 2 — Authentication, authorization and sessions
- Fix role escalation, object ownership checks, JWT validation, refresh rotation,
  logout/revocation, cookie/CSRF protections, password reset and admin hardening.
- Add negative tests for customer/admin and cross-customer access.

## Phase 3 — Cryptography and secret management
- Fix weak randomness, unsafe token storage, algorithm/configuration mistakes,
  password hashing issues, signature comparison and encryption misuse.
- Establish key separation, environment separation and rotation runbooks.
- Avoid incompatible token/hash changes without migration plan.

## Phase 4 — API and database
- Strict validation, mass-assignment prevention, Mongo operator injection defenses,
  pagination bounds, rate limits, safe projections, ownership filters and transactions.
- Add concurrency/idempotency tests for order and inventory flows.

## Phase 5 — Payments, uploads and external integrations
- Verify Razorpay raw-body signature and event idempotency.
- Verify amount/currency/order linkage and server-authoritative state.
- Harden upload validation, file limits, MIME handling, signed access and provider config.
- Mock external services in tests; no real payments/messages.

## Phase 6 — Frontend, infrastructure and supply chain
- XSS/CSP/security headers, CORS, HTTPS, proxy trust, secure cookies.
- Dependency and secret scanning, lockfile integrity, CI least privilege.
- Review Render/Vercel settings without changing cloud state.

## Phase 7 — Regression and independent verification
- Full unit/integration/build suite, safe SAST/dependency/secret scans.
- Verify all accepted findings closed with tests.
- Produce residual risk register and operational checklist.

## Release gate
No push, PR, production database change, migration, secret rotation, cloud setting
change, payment test, or deployment until explicitly approved by the user.
