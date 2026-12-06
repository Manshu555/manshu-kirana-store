---
name: cryptography-audit
description: Audits cryptographic implementation including password hashing, tokens, randomness, encryption, signatures, key management, TLS, nonce/IV handling, and cryptographic protocol misuse.
---

# Cryptography Audit Skill

## Scope
Review cryptography used by authentication, password reset, email verification, session/JWT signing, payment/webhook verification, data encryption, signed URLs, upload authorization, and any custom token generation.

## Rules
- Never invent custom cryptographic algorithms or protocols.
- Prefer maintained, well-reviewed platform/library primitives and documented provider SDK verification methods.
- Do not rotate, revoke, regenerate, or replace production keys during audit.
- Never print secret values, private keys, raw tokens, password hashes, or full payment signatures.
- Do not decrypt real user data or test against production systems.
- Report algorithm/configuration evidence and safe remediation; distinguish absent evidence from confirmed misuse.

## Review checklist
1. Inventory every crypto call and dependency. Search for hashing, HMAC, JWT, encryption/decryption, random bytes, UUIDs, password reset, OTP, API signatures, TLS and cookie signing.
2. Password storage: verify a dedicated password-hashing KDF (prefer Argon2id where compatible; bcrypt/scrypt acceptable when configured appropriately); inspect cost parameters, salts, migration compatibility, timing behavior and reset flows. Never use plain SHA-256/MD5 for passwords.
3. Randomness: verify security-sensitive tokens/nonces use a cryptographically secure RNG (`crypto.randomBytes`, `crypto.randomUUID` where appropriate), not `Math.random`, timestamps, counters or predictable IDs.
4. JWT: pin allowed algorithms; verify issuer/audience/subject/expiry/not-before as appropriate; reject `none` and algorithm confusion; use appropriate key sizes; separate token purposes and keys; short access lifetime; rotate/revoke refresh tokens; prevent replay and token reuse.
5. HMAC/signatures: use constant-time comparison for MAC/signature bytes where appropriate; validate exact signed bytes and encoding; reject malformed, truncated, duplicate, or stale signatures.
6. Encryption: use authenticated encryption (e.g. AES-GCM or ChaCha20-Poly1305 via vetted libraries); unique nonce per key; correct tag verification; no unauthenticated encryption; no hard-coded keys; key separation and rotation plan.
7. Password reset/OTP: high entropy, single use, short expiry, stored hashed where feasible, invalidate after use, rate-limit issuance and attempts, avoid account enumeration.
8. Payment webhooks: use provider's official signature verification over the exact raw request body; validate timestamp/replay window if supported; idempotency; never trust client payment status.
9. TLS: enforce HTTPS at edge and secure internal connections; validate certificates; review HSTS and secure cookies; do not disable TLS verification.
10. Key management: environment/secret manager, least privilege, separation by environment/purpose, no source control, no logs, documented rotation and incident revocation.
11. Compare implementation to current OWASP Cryptographic Storage and Password Storage Cheat Sheets and relevant provider documentation.

## Findings format
For each issue include file/line, crypto primitive, observed configuration, attack preconditions, impact, severity, confidence, remediation, compatibility/migration risks, and regression tests.

## Do not
- Replace algorithms or key formats without compatibility analysis.
- perform live key rotation.
- suggest "encrypt everything" without a threat model.
- claim cryptography alone solves authorization, data exposure, or business logic flaws.
