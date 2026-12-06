---
name: api-security
description: Audits Express APIs for authorization flaws, IDOR/BOLA, injection, validation gaps, rate limiting, CORS, CSRF, SSRF, mass assignment, and unsafe error handling.
---

# API Security Skill

## Review all routes
Build a route inventory with method, path, authentication middleware, role/ownership checks, validation schema, controller/service, and data access.

## Checklist
- Authentication and authorization on every sensitive route; deny by default.
- BOLA/IDOR: enforce resource ownership in database queries, not just UI checks.
- Function-level authorization: admin/staff/customer permissions enforced server-side.
- Validate params, query, body, headers and content types using allowlists and strict schemas.
- Prevent mass assignment: explicitly map allowed fields; never spread arbitrary request bodies into Mongoose updates.
- MongoDB operator injection: reject unexpected objects/operators; avoid passing raw user objects into filters.
- Pagination, sorting and filters must be bounded and allowlisted.
- Rate limit login, OTP/reset, search, checkout, uploads, address/geocoding proxy and expensive endpoints.
- CSRF for cookie-authenticated mutations; CORS exact origins; CORS is not a CSRF defense.
- SSRF: validate outbound URLs, block private/link-local/metadata IP ranges, constrain redirects and protocols.
- Prevent path traversal and unsafe file names.
- Security headers, content-type enforcement, request size limits, safe error responses.
- Avoid leaking stack traces, internal IDs, tokens, secrets, database details or PII.
- Idempotency and concurrency controls for checkout, payments, inventory and refunds.
- Ensure trust-proxy configuration matches the actual deployment topology; never trust arbitrary forwarded IP headers.
- WebSocket auth, origin validation, message authorization, rate limits and ticket expiry if realtime endpoints exist.

## Tests
Use local fixtures and test DB. Include negative authorization tests for every protected route and boundary tests for validation, limits and malformed input. Never test against production.
