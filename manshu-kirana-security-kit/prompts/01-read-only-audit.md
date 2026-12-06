# Prompt 1 — Read-only complete security audit

You are auditing Manshu Kirana Store. Follow `SECURITY_POLICY.md` and all relevant
skills under your agent's skill directory. This is READ-ONLY.

Do not edit, create, delete, format or migrate application files. Do not run auto-fix.
Do not access production databases, production secrets, live payments, or production
endpoints. Do not commit, push, create a PR, or deploy.

First verify the actual repository architecture and current state. Expected stack may
include React/Vite/Tailwind, Express/Node, MongoDB/Mongoose, JWT/cookie authentication,
Render, Vercel, Razorpay, Cloudinary and WhatsApp; verify from code rather than assuming.

Audit:
1. Threat model and trust boundaries.
2. Authentication, authorization, session/JWT, password reset and admin bootstrap.
3. Cryptography, randomness, encryption, signatures, key management and TLS.
4. Express routes, IDOR/BOLA, injection, validation, mass assignment, CSRF, CORS, SSRF,
   rate limits and WebSocket security if present.
5. MongoDB/Mongoose query safety, data exposure, ownership, transactions and indexes.
6. Razorpay amount authority, signature verification, webhook raw body, replay and
   idempotency, refunds and order state transitions.
7. File uploads, Cloudinary configuration and signed access.
8. Frontend XSS, CSP, cookie/token storage and browser security.
9. Secrets, dependencies, lockfiles, CI/CD, Render/Vercel/proxy configuration.
10. Logging, privacy, backups, retention and operational response.

Run only safe local report-only tools after inspecting their help and confirming scope.
Run existing tests only if they are local and non-destructive. Do not install packages
or alter lockfiles just to run a scanner.

Deliver:
- `SECURITY_AUDIT_REPORT.md`
- `SECURITY_REMEDIATION_PLAN.md`
- route/authz inventory
- crypto and secret-handling inventory (names only, no values)
- exact commands/tests run and results
- limitations and items needing human/cloud-owner verification

Rank findings Critical/High/Medium/Low/Informational with evidence, confidence,
preconditions, impact and regression-test recommendation. Map relevant items to OWASP
ASVS 5.0.0 without inventing requirement IDs.

End with a proposed phase plan. Do not start fixes. Wait for explicit approval.
