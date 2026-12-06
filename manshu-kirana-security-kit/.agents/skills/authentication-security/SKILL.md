---
name: authentication-security
description: Reviews and hardens authentication, authorization, passwords, JWTs, cookies, sessions, account recovery, admin access, and role escalation.
---

# Authentication and Authorization Security Skill

## Review
- Registration must never accept a client-supplied privileged role. Server assigns customer/default role.
- Admin routes must enforce authentication and authorization server-side on every request.
- Check object ownership and tenant/account boundaries for orders, addresses, carts, wholesale accounts, uploads and customer records.
- Check JWT algorithm allow-list, issuer/audience, expiry, token version/revocation, refresh rotation, reuse detection and logout semantics.
- Cookies: HttpOnly, Secure in production, appropriate SameSite, narrow Path/Domain; assess CSRF protections for cookie-authenticated state changes.
- CORS is not authorization. Verify exact allowed origins and credential behavior.
- Password policy, password hashing, login throttling, generic errors, lockout abuse resistance, MFA options for admins, session invalidation after password/role changes.
- Password reset tokens: secure entropy, hash at rest, expiry, single-use, rate limits, no token in logs/referrers, safe response behavior.
- Verify email/phone changes require re-authentication or proof of control.
- Check account enumeration, timing differences, insecure direct object references, privilege escalation, mass assignment and race conditions.
- Verify admin account bootstrap is one-time/controlled and cannot be triggered by unauthenticated users.

## Safe test cases
Use local test users and isolated test DB only:
- Customer cannot call admin endpoints.
- Customer A cannot read/update Customer B's order/address.
- Client cannot set `role=admin` during registration/profile update.
- Deactivated user and revoked token are rejected.
- Expired, malformed, wrong-audience, wrong-issuer and wrong-algorithm tokens are rejected.
- Reset token cannot be reused or used after expiry.
- CSRF protection is tested where cookie auth is used.

## Change controls
Do not change role schemas, token formats, cookie names, secrets, or password-hash parameters until migration and session invalidation implications are documented. Preserve existing legitimate accounts and sessions unless an approved remediation requires otherwise.
