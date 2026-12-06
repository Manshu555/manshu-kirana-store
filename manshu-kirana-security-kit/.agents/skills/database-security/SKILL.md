---
name: database-security
description: Audits MongoDB/Mongoose schemas, queries, tenant boundaries, injection, indexes, data minimization, backups, transactions and access controls.
---

# Database Security Skill

## Review
- Mongoose schemas use strict field definitions, validation, enums, bounds and safe defaults.
- Query filters are constructed from validated primitives; never pass untrusted objects/operators directly.
- Use explicit projections/DTOs to prevent password hashes, reset tokens, internal notes, secrets and unnecessary PII from leaving the server.
- Check ownership in query predicates for customer-owned resources.
- Review unique indexes and race conditions for users, idempotency keys, payment events, inventory movements and order numbers.
- Check transaction boundaries for checkout, stock deduction/restoration, payment and refund workflows.
- Verify database credentials are least privilege and environment-specific; TLS enabled; network access restricted.
- No production data copied to local fixtures or logs.
- Review retention, deletion, backup encryption, restore tests and audit logging.
- Check exports/admin search for PII overexposure and unrestricted bulk export.
- Review aggregation pipelines for user-controlled stages/operators and resource exhaustion.
- Check soft-delete/deactivation semantics and authorization after account state changes.

## Tests
Use isolated local MongoDB/test database. Verify cross-user access denied, injection payloads rejected, sensitive fields excluded, uniqueness/idempotency under concurrency, and transactional rollback behavior.
