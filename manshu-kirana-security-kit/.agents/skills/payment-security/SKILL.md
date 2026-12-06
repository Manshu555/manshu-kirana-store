---
name: payment-security
description: Audits Razorpay checkout, order creation, payment capture, webhook signature verification, replay protection, idempotency, refunds and payment state transitions.
---

# Payment Security Skill

## Core invariants
- Server calculates authoritative amount from database prices, discounts, taxes, shipping and quantities. Never trust client totals.
- Client payment success is not proof of payment.
- Verify provider signatures using the official Razorpay SDK/documented algorithm and exact required bytes.
- Webhook route must preserve raw request bytes for signature verification; ensure body parser ordering is correct.
- Webhook secret must be configured in production; fail closed for verification, but do not crash unrelated app startup unless architecture explicitly requires it.
- Make webhook processing idempotent; store provider event/payment/order identifiers with unique constraints.
- Handle duplicate, delayed, out-of-order and replayed webhook events.
- Verify payment/order linkage, currency, amount, merchant account and final state before marking paid.
- Do not fulfill orders solely from a browser redirect/callback.
- Refunds and cancellations require server-side authorization and state checks.
- Never log API secrets, webhook secrets, full signatures, card data, UPI PINs, CVVs or sensitive payment payloads.
- Do not store card data unless an approved PCI-compliant architecture explicitly requires it.

## Tests
Mock provider SDK and webhooks in local tests:
- invalid signature rejected;
- missing secret fails closed;
- raw-body mismatch rejected;
- duplicate webhook processed once;
- event for another order rejected;
- amount/currency mismatch rejected;
- out-of-order event cannot regress a terminal state;
- client cannot forge paid status;
- concurrent checkout/payment callback cannot double fulfill or double deduct inventory.

Never initiate real payments, refunds, or dashboard changes during audit.
