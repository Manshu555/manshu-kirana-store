# Phase 5: inventory, realtime and reviews (integrated with Phase 4)

Branch: `feature/phase-5-inventory-hardening`, based on Phase 4 (`d350bfb`).
This document describes the code as integrated. Phase 4's order, payment and expiry code is unchanged.
It now runs on Phase 5's inventory engine through two compatibility functions.

## 1. Who owns what

| Area | Owner | Files |
|---|---|---|
| Stock ledger model | Phase 5 | `models/InventoryMovement.js` |
| Stock changes (the one write path) | Phase 5 | `services/inventory.service.js` → `change()` |
| Order reserve / restore API | Phase 4 contract, Phase 5 implementation | `reserveStockInTxn`, `restoreOrderStockInTxn` in `inventory.service.js` |
| Order placement, cancellation, payments, refunds | Phase 4 | `order.service.js`, `payment.service.js` (unchanged) |
| Payment-expiry sweep | Phase 4 | `expirySweep.service.js` (unchanged); timer in `server.js` |
| Low stock, realtime, reviews, admin inventory API | Phase 5 | `lowStock.service.js`, `realtime/*`, `review.service.js`, `inventory.controller.js`, `routes/phase5.routes.js` |

## 2. Inventory engine

`change({ variantId, delta | setTo, reason, actor, note, orderId, idempotencyKey, ... }, { session })`
is the only code that changes stock. Each call does all of the following in one MongoDB transaction:
- Checks the stock with a guarded `$inc`, so stock never goes below 0, even under concurrent buyers.
  `setTo` uses compare-and-set.
- Increments `variants[].stockVersion`.
- Writes one append-only `InventoryMovement` with `previousStock + delta === newStock` and the new
  `stockVersion`. The unique index `{variantId, stockVersion}` gives each variant a strict ledger order.
- An optional `idempotencyKey` is unique. A retry returns `replayed: true` and changes nothing.

`reconcileVariant` and `reconcileAll` (`GET /admin/inventory/verify`) check arithmetic, version gaps,
chain breaks, and the movement sum against current stock.

### Phase 4's API: same names, arguments, results and errors

**`reserveStockInTxn({ orderObjectId, items, actorId, actorType, session })`** returns movement ids.
- Phase 4's checks are kept:
  - `QTY_NOT_INTEGER`
  - `404 ITEM_UNAVAILABLE` when the product, its category or the option is inactive
  - `409 ITEM_UNAVAILABLE` when the option changed kind
  - the loose-quantity rule codes
  - `409 INSUFFICIENT_STOCK` with `{ available, unit, name, nameHi }`
- Each line goes through `change()` with the key `order:<orderId>:place:<line>`.
- `soldCount` goes up by the number of packs for packaged items, or by 1 per loose sale.

**`restoreOrderStockInTxn({ order, reason, actorId, actorType, session })`** returns
`{ alreadyRestored, status, movementIds }`.
- It restores from the order's snapshot (`qty`, `kind`, `stockUnit`), never from current product settings.
- **Every restore reason shares one key, `order:<orderId>:restore:<line>`.** Cancellation, payment failure
  and expiry can race or be retried, and each line is still restored at most once. Before integration,
  Phase 4 keyed by reason, so two different paths could each restore once if the order-status guard ever
  failed.
- If an option was deleted, or changed kind or unit, that line is not guessed. `status` becomes `'failed'`
  and Phase 4 stores it in `order.stockRestoration`.
- A restore now also reverses `soldCount`. Phase 4 previously left it unchanged.

### Socket events only after commit

The two functions above buffer their results on the transaction's session. `runInOrderTxn` always ends
its session, and the stock events are published at that point, **only if the final transaction
committed**. `withTransaction` retries run with a new transaction object, so an aborted attempt never
leaks an event. If a later step of the order fails (slot full, order number), shoppers never see the
reserved stock.

Callers that pass their own session must end it (`session.endSession()`), or the events are not sent.

## 3. Payment expiry (Phase 4) and Render Free

- **When it runs:**
  - Phase 4 expires an order lazily whenever it is read (`expireOrderIfDue`).
  - `server.js` also runs the sweep once at boot, so an instance that slept catches up on wake-up.
  - After that it runs every `EXPIRY_SWEEP_INTERVAL_MS` (default 300000).
- **Settings:** `EXPIRY_SWEEP_ENABLED=false` turns the timer off. Both settings are new in `env.js`.
- **Exactly-once expiry:** a conditional status claim in each order transaction, plus the shared restore
  key, means concurrent sweeps expire an order once. The Phase 4 and integration tests both cover this.
- **Late payment:** a payment captured after expiry is refunded (Phase 4's `triggerOrderRefund`).
- **Render Free has no cron.** Expired orders are released at the next wake-up or read. An optional uptime
  ping to `/api/v1/health` keeps the timer running, but correctness doesn't depend on it.

## 4. Low stock

- **Threshold:** the variant's `lowStockThreshold` if set, otherwise the StoreSettings default.
  - Packaged items use `defaultLowStockThreshold`, in packs.
  - Loose items use `defaultLooseLowStock`, per stock unit.
- **Event:** `inventory:low` is emitted to the admin room once, when stock crosses from above the threshold
  to at or below it.
- **List:** `GET /admin/inventory/low-stock` shows items at or below their threshold, lowest stock first.

## 5. Endpoints (mounted in `app.js` before `routes/index.js`)

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/v1/products/stock?ids=a,b` | public | Current stock for 1–60 products (polling fallback). `Cache-Control: no-store` |
| `POST /api/v1/realtime/ticket` | user + origin check | 60 s single-use socket ticket |
| `POST /api/v1/products/:id/reviews` | user + origin check, rate-limited | Verified-purchase review |
| `POST /api/v1/admin/inventory/adjust` | admin + origin check | `{ variantId, delta \| setTo (int or "-150 g"), reason, note?, idempotencyKey? }` |
| `GET /api/v1/admin/inventory/movements` | admin | Movement history, filterable and paged |
| `GET /api/v1/admin/inventory/low-stock` | admin | Low-stock list |
| `GET /api/v1/admin/inventory/verify` | admin | Ledger reconciliation |

`weighing_variance` adjustments are admin-only, loose-only, require a note, and **cannot be linked to an
order**. They correct shelf stock and never change what a customer was charged.

## 6. Socket.IO

Connection details:
- **Path:** `/socket.io`. In development, Vite proxies it.
- **CORS:** limited to `CLIENT_ORIGIN`.
- **Login:** anonymous sockets are allowed for public stock. Logged-in clients call
  `POST /realtime/ticket`, then connect with `auth: { ticket }`.

**Ticket rules:**
- Signed with HS256.
- Valid for 60 seconds, single use.
- On connect the user is re-checked: they must still be active, and their token version must match.

| Room | Joined how | Events | Payload |
|---|---|---|---|
| `product:<id>` | client `stock:subscribe([ids])` (≤60 per call, ≤120 rooms) | `stock:update` | `{ productId, variantId, stock, stockUnit, kind, status }` only |
| `user:<id>` | server-side, from the verified ticket | `order:update` | not emitted yet (see §8) |
| `admin` | server-side, ticket role `admin` | `inventory:low` (live); `order:new`, `order:update`, `payment:late_capture` (reserved) | |

Clients can't join rooms by naming them, and private events are limited to a fixed list.

**Client** (`client/src/realtime/stockFeed.js`, `useLiveStock`) is used on the product page:
- The socket is the primary source of updates.
- While disconnected, it polls `/products/stock` every 30 seconds.
- On reconnect it resubscribes and refetches once.
- It also refetches on window focus or when the tab becomes visible.

## 7. Reviews

Only a customer with an order in status **`Delivered`** whose `items.product` includes the product can
review it. `registerReviewEligibility()` can override this check; tests use it.
- One review per customer per product.
- Links are rejected.
- The public name is shortened ("Asha K.").
- `ratingAvg` and `ratingCount` are recomputed in the same transaction.

## 8. Still open

1. **Order realtime events.** `order:new` / `order:update` need a call in `order.service.js` and
   `payment.service.js` after commit:
   `emitToUser(order.user, 'order:update', …)` and `emitToAdmins('order:new', …)`.
   That is a change to Phase 4's order code, so it was left for your decision.
2. **Index for review eligibility:** `Order { user: 1, status: 1, 'items.product': 1 }` (Phase 4 model).
   The current `{ user, createdAt }` index already narrows the lookup to one customer's orders.
3. **`soldCount` on restore** is now reversed. Confirm this is the intended popularity semantics.
4. **E2E:** `e2e/phase1a.spec.js` "every screen" is split into one test per screen (it went over the
   45 s single-test budget).
