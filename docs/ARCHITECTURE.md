# Manshu Kirana Store — Architecture & Development Plan

Status: **Revision 2 — draft for approval** (no application code written yet)
Date: 2026-12-05

## Revision history

| Rev | Date | Summary |
|---|---|---|
| 1 | 2026-12-05 | Initial architecture, schema, API, phases |
| 2 | 2026-12-05 | Free-tier hosting policy (Cloudflare Pages replaces Vercel), InventoryMovement + low-stock, Excel/CSV import/export, WhatsApp click-to-chat, Socket.IO stock updates, refunds & cancellation tracking, store operations (open/pause, delivery windows, packing queue), deployment review, security hardening details, expanded test plan. See §20 for the full change list. |

---

## 0. Project inspection

| Item | Finding |
|---|---|
| `D:\Github\Manshu Kirana store` | Empty apart from this document (not a git repo yet) |
| Node.js / npm | v22.18.0 / 10.9.3 — OK |
| Git | 2.50.1 — OK |
| MongoDB | **Not installed locally** (no `mongod` / `mongosh`) |

Database modes:
1. **MongoDB Atlas M0** (free) via `MONGODB_URI` — used for staging/production.
2. **Zero-setup local development**: if `MONGODB_URI` is empty and `NODE_ENV=development`, the server starts an in-process **MongoDB replica set** with `mongodb-memory-server` (`MongoMemoryReplSet`, so transactions work exactly as on Atlas) and seeds it. Data resets on restart. This mode refuses to start when `NODE_ENV=production`.

---

## 1. High-level architecture

```
                         Cloudflare Pages (free)                        Render free web service
┌──────────────────────────────────────────────┐            ┌──────────────────────────────────┐
│ Static React build (Vite + Tailwind + RTK)   │            │ Express API  /api/v1/...         │
│                                              │  /api/*    │ Socket.IO    /socket.io          │
│ Pages Function  functions/api/[[path]].js ───┼──proxy────▶│ Mongoose ──▶ MongoDB Atlas M0    │
│  (same-origin proxy → first-party cookies)   │            │                                  │
└───────┬──────────────────────────────────────┘            └──┬──────────┬──────────┬─────────┘
        │ Socket.IO (direct, ticket-authenticated)             │          │          │
        └──────────────────────────────────────────────────────┘          │          │
        │ Razorpay Checkout.js (public key id only)                        ▼          ▼
        ▼                                                            Cloudinary   Email HTTP API
   Razorpay ──── webhook (direct to Render, raw-body HMAC) ────▶     (images)     (Brevo/Resend,
                                                                                    optional)
   WhatsApp: wa.me click-to-chat links (free, no API) │ Cloud API optional, off by default
```

Key principles
- **Backend is the source of truth** for prices, discounts, coupons, delivery fees, delivery slots, stock and order totals. The client only sends `{variantId, qty}`, a coupon code and choices (address, slot, payment method).
- **Thin controllers, fat services**: routes → validation (zod) → controller → service → models. Business rules live in services and are unit-testable.
- **Secrets only on the server** (Render env vars). The client only receives the Razorpay *key id* from an API call.
- **Feature-based frontend**: each feature owns its slice, API calls and components.
- **Free-tier first** (§11): no paid service is introduced without your written approval.

---

## 2. Tech decisions (within your requested stack)

| Concern | Choice | Reason |
|---|---|---|
| State | **Redux Toolkit** | Cart/wishlist/auth/realtime stock shared across pages |
| Validation | **zod** on server (and client forms) | One schema style, clear error messages |
| Auth | JWT access token (15 min) + refresh token (7 days) in **httpOnly, Secure, SameSite=Lax cookies**, served first-party through the Pages proxy (§15.3); bcrypt (12 rounds) | No tokens in localStorage; works in Safari/Chrome without third-party cookies |
| Forgot password | 32-byte random token, **SHA-256 hashed** in DB, 15-min expiry, single use; sent via an **email HTTP API** (Brevo/Resend free tier) because Render Free blocks SMTP ports 25/465/587 | See §15.2 for production rules |
| Search | MongoDB **text index** + regex prefix fallback + small **fuzzy layer** (normalized names, synonyms like "aata→atta", "dahi→curd", Levenshtein on suggestions) | No extra infrastructure |
| Images | Cloudinary signed upload from server (`multer` memory storage, 5 MB limit, image MIME check) | Secret never leaves server |
| Payments | Razorpay Orders API + Checkout.js + **HMAC verification** + webhook + Refunds API | Real flow, no fake success |
| Realtime | **Socket.IO** (server + client) with fallback polling/refetch | Live stock & order updates (§13) |
| Excel/CSV | **exceljs** (xlsx read/write) + **csv-parse / csv-stringify** | Maintained libraries; avoids the outdated `xlsx` npm package |
| Notifications | WhatsApp **click-to-chat** (free) by default; WhatsApp Cloud API optional & disabled (§12) | Honest, zero cost |
| Security | helmet, cors (whitelist), express-rate-limit, express-mongo-sanitize, hpp, cookie-parser | §15 |
| Testing | **Vitest + Supertest** against `MongoMemoryReplSet`; React Testing Library for key components; manual browser walkthroughs | §16 |
| Icons | lucide-react | as requested |

---

## 3. Folder structure

```
Manshu Kirana store/
├── README.md
├── docs/ARCHITECTURE.md, docs/DEPLOYMENT.md, docs/OPERATIONS.md (daily shop guide)
├── package.json                  # root scripts: dev (runs both), seed, test, create-admin
├── client/
│   ├── index.html
│   ├── vite.config.js            # /api + /socket.io proxy to :5000 in dev
│   ├── tailwind.config.js        # brand tokens
│   ├── .env.example              # VITE_SOCKET_URL, VITE_STORE_WHATSAPP (public values only)
│   ├── functions/api/[[path]].js # Cloudflare Pages Function: same-origin proxy to Render
│   ├── public/  (favicon, logo.svg, _headers, _redirects for SPA routing)
│   └── src/
│       ├── main.jsx, App.jsx
│       ├── app/store.js                     # Redux store
│       ├── api/axios.js                     # instance, refresh-token interceptor, cold-start notice
│       ├── realtime/socket.js, useLiveStock.js, usePollingFallback.js
│       ├── routes/  AppRoutes.jsx, ProtectedRoute.jsx, AdminRoute.jsx
│       ├── layouts/ StoreLayout.jsx, AdminLayout.jsx
│       ├── components/
│       │   ├── ui/        Button, Input, Badge, Modal, Drawer, Skeleton, Spinner,
│       │   │              EmptyState, ErrorState, Pagination, QuantityStepper, Price, Rating
│       │   ├── brand/     Logo.jsx (original SVG)
│       │   ├── layout/    Header, SearchBar, LocationSelector, MobileBottomNav, Footer,
│       │   │              StoreStatusBanner (closed / paused / waking up)
│       │   └── product/   ProductCard, ProductGrid, ProductCarousel, VariantSelector, StockBadge
│       ├── features/
│       │   ├── auth/      authSlice, Login, Register, ForgotPassword, ResetPassword
│       │   ├── cart/      cartSlice (localStorage + server sync), CartPage, CartDrawer,
│       │   │              ShareCartOnWhatsApp
│       │   ├── wishlist/  wishlistSlice, WishlistPage
│       │   ├── catalog/   HomePage, CategoryPage, ProductListPage, ProductDetailPage,
│       │   │              SearchResultsPage, Filters
│       │   ├── checkout/  CheckoutPage, AddressForm, DeliverySlotPicker, PaymentStep, razorpay.js
│       │   ├── orders/    OrdersPage, OrderDetailPage, OrderSuccessPage, StatusTimeline,
│       │   │              CancelOrderDialog, RefundStatus
│       │   ├── account/   ProfilePage, AddressesPage
│       │   ├── content/   About, Terms, Privacy, Refund & Cancellation Policy, DeliveryInfo, Contact
│       │   └── admin/     Dashboard, Products(List/Form), Categories, Inventory(History/LowStock),
│       │                  ImportExport (Templates/Upload/Preview/Report), Orders(List/Detail),
│       │                  PackingQueue (pick list, packing slips), Customers, Coupons,
│       │                  Settings (store, operations, delivery windows, pickup, payments)
│       ├── hooks/  useDebounce, useStoreSettings, useStoreStatus, ...
│       └── utils/  format (₹), validators, whatsappLinks.js
└── server/
    ├── package.json
    ├── .env.example
    ├── src/
    │   ├── server.js            # boot: env check, DB connect + transaction probe, Socket.IO, listen
    │   ├── app.js               # express app; webhook raw-body route mounted BEFORE express.json
    │   ├── config/   env.js (zod-validated env), db.js, cloudinary.js, razorpay.js, email.js
    │   ├── realtime/ io.js (Socket.IO setup, rooms, ticket auth), emitters.js
    │   ├── models/   User, Address, Category, Product, Review, Cart, Wishlist, Order, Coupon,
    │   │             StoreSettings, Counter, InventoryMovement, ImportJob, WebhookEvent,
    │   │             DeliverySlotBooking
    │   ├── validators/ (zod schemas per resource, CSV row schema)
    │   ├── middleware/ auth.js (protect, adminOnly), validate.js, rateLimit.js, upload.js,
    │   │               proxyTrust.js, error.js, notFound.js
    │   ├── services/  pricing.service.js     # cart → totals (single source of truth)
    │   │              inventory.service.js   # atomic stock change + InventoryMovement
    │   │              order.service.js       # create, cancel, state machine, stock restore
    │   │              payment.service.js     # Razorpay order, verify, webhook, refunds
    │   │              storeStatus.service.js # open/closed/paused, hours, slots, capacity
    │   │              importExport.service.js# templates, parse, validate, preview, apply, export
    │   │              coupon.service.js, search.service.js, whatsapp.service.js (links + optional API),
    │   │              email.service.js, jobs.service.js (payment-expiry sweep)
    │   ├── controllers/  (one per resource)
    │   ├── routes/       (one per resource, mounted under /api/v1)
    │   ├── utils/  ApiError, asyncHandler, orderId.js, slugify, csvSafe.js (formula-injection guard)
    │   ├── scripts/ create-admin.js, backup.js (mongodump wrapper), verify-atlas.js
    │   └── seed/   seed.js, data/categories.js, data/products.js (~120 products)
    └── tests/  (see §16)
```

---

## 4. Database schema (Mongoose)

Money is stored as **integers in paise** (₹49.50 → 4950). Times are stored in UTC and shown in **Asia/Kolkata**.

### User
| Field | Type / rules |
|---|---|
| name | String, required, 2–60 |
| email | String, required, unique, lowercase, indexed |
| phone | String, 10-digit Indian mobile, unique (sparse) |
| password | String, bcrypt hash, `select:false` |
| role | enum `customer` \| `admin`, default customer |
| isActive | Boolean |
| whatsappOptIn | { granted: Boolean, at: Date, source } — explicit consent, required before any API message (§12) |
| failedLoginCount, lockUntil | brute-force lockout |
| resetPasswordTokenHash, resetPasswordExpires | forgot-password (hash only) |
| refreshTokenVersion | Number (bumped on logout-all / password change / reset) |
| timestamps | |

### Address  (separate collection, `user` ref, indexed)
name, phone, line1, line2, landmark, city, state, pincode (6 digits), type (home/work/other), isDefault.

### Category
name (unique), slug (unique, indexed), description, image, icon, sortOrder, isActive, parent (ref Category, optional).

### Product
| Field | Notes |
|---|---|
| name, slug (unique), brand (indexed), category (ref, indexed) | |
| description, images[] {url, publicId} | |
| tags[], searchKeywords[] | used by search / synonyms |
| **variants[]** (embedded) | `{ _id, label:"5 kg", unitValue:5, unit: enum[kg,g,l,ml,packet,piece,dozen], sku (unique, uppercase), mrp, price, stock (min 0), lowStockThreshold (null → use store default), isActive }` |
| isFeatured, isBestSeller, isDailyEssential | homepage sections |
| soldCount | popularity sort |
| ratingAvg, ratingCount | from genuine reviews only; hidden when 0 |
| isActive | soft-delete / hide |
| Indexes | text(name, brand, tags, searchKeywords) weighted; {category, isActive}; {"variants.sku"} unique; {createdAt}; {soldCount} |

Stock status is derived: `in_stock` / `low_stock` (stock ≤ threshold) / `out_of_stock`. Admin can mark a variant out of stock (stock 0, recorded as a movement) or hide it (`isActive:false`).

### InventoryMovement  *(new)*
| Field | Notes |
|---|---|
| product (ref), variantId, sku, productName, variantLabel | snapshot for readable history |
| previousStock, newStock, delta | `newStock = previousStock + delta`; taken from the result of the atomic update, so it is exact even under concurrency |
| reason | enum `initial`, `order_placed`, `order_cancelled`, `payment_failed`, `payment_expired`, `admin_adjustment`, `restock`, `mark_out_of_stock`, `csv_import`, `damage_or_expiry`, `correction` |
| order (ref, optional), importJob (ref, optional) | link to source |
| performedBy (ref User, null for system/customer actions), actorType `admin` \| `customer` \| `system` | |
| note | free text (required for `correction` / `damage_or_expiry`) |
| createdAt | |
| Indexes | {product, variantId, createdAt:-1}, {reason, createdAt}, {order} |

Movements are **append-only** (no update/delete API). Written in the **same transaction** as the stock change.

### Review
user, product, rating 1–5, comment, **verifiedPurchase** (only allowed after a Delivered order containing the product). Unique {user, product}.

### Cart  (server-side, logged-in users)
user (unique), items[] {product, variantId, qty}. Guests keep cart in localStorage; it merges on login. **No prices stored.**

### Wishlist
user (unique), products[] (refs).

### Coupon
code (unique, uppercase), description, type (`percent` \| `flat`), value, maxDiscount, minOrderValue, validFrom, validTo, usageLimit, usedCount, perUserLimit, isActive.

### Order
| Field | Notes |
|---|---|
| orderId | Human-readable unique, e.g. `MKS-261205-0042` (date + atomic counter) |
| user (ref, indexed) | |
| items[] | **snapshot**: product, variantId, sku, name, variantLabel, image, mrp, price, qty, lineTotal |
| shippingAddress | snapshot + deliveryInstructions |
| deliveryMethod | `home_delivery` \| `store_pickup` |
| deliverySlot | { date, windowId, label "7:00–10:00 AM" } or pickup window *(new)* |
| pricing | itemsTotal, mrpTotal, couponDiscount, deliveryFee, grandTotal (paise) |
| coupon | {code, discount} |
| payment | method `cod` \| `razorpay`; status `pending` \| `paid` \| `failed` \| `partially_refunded` \| `refunded`; razorpayOrderId, razorpayPaymentId, attempts[] {paymentId, status, errorCode, errorDescription, at}, paidAt, codCollected (bool, set on delivery) |
| status | `pending_payment` (internal, online only) → **Pending → Confirmed → Packed → Out for Delivery → Delivered**, or **Cancelled** |
| statusHistory[] | {status, at, by, actorType, note} |
| **cancellation** *(new)* | { reasonCode (enum, §6.2), reasonNote, cancelledBy (ref), actorType `customer` \| `admin` \| `system`, cancelledAt } |
| **stockRestoration** *(new)* | { status `not_required` \| `restored` \| `failed`, restoredAt, movementIds[] } |
| **refund** *(new)* | { status `not_applicable` \| `pending` \| `initiated` \| `processed` \| `failed`, amount (paise), reference (Razorpay refund id `rfnd_…` or manual UPI/bank ref), mode `razorpay` \| `manual`, initiatedBy, initiatedAt, processedAt, failureReason, confirmedVia `webhook` \| `api_fetch` \| `admin_manual_confirmation` } |
| packing *(new)* | { packedItems[] {variantId, qty}, packedBy, packedAt } |
| idempotencyKey | unique compound {user, idempotencyKey} → duplicate order prevention |
| whatsappLog[] *(new)* | { status, sentVia `click_to_chat_link` \| `cloud_api`, by, at } — click-to-chat entries mean "admin opened the link", **not** "delivered" |
| Indexes | {user, createdAt}, {status, createdAt}, {orderId}, {"payment.razorpayOrderId"}, {"deliverySlot.date", status}, {"refund.status"} |

### StoreSettings  (singleton) — *extended*
| Group | Fields |
|---|---|
| Identity | storeName, logoUrl, contactPhone, whatsappNumber, email, address, mapLink |
| Status | `mode`: `auto` (follow hours) \| `force_open` \| `force_closed`; `ordersPaused` (bool), `pauseMessage`, `pausedUntil` (auto-resume) |
| Hours | timezone (Asia/Kolkata), businessHours[] {day, open, close, closed}, closedDates[] {date, reason} (holidays) |
| Delivery availability | deliveryEnabled, deliveryDays[] (weekdays delivery runs), deliveryBlackoutDates[], `acceptOrdersWhenClosed` (allow scheduling for the next available window) |
| Delivery windows | deliveryWindows[] { id, label, start "07:00", end "10:00", days[], cutoffMinutes (order before window start), capacity (max orders, 0 = unlimited), isActive }, maxDaysAhead (e.g. 2) |
| Charges | deliveryFee, freeDeliveryAbove, minOrderAmount, (optional) per-pincode fee override |
| Areas | deliveryPincodes[] {pincode, area, fee?, isActive} |
| Pickup | pickupEnabled, pickupInstructions, pickupAddress, pickupWindows[] (same shape as delivery windows) |
| Payments | codEnabled, codMaxAmount (optional), onlinePaymentEnabled (only effective if Razorpay keys exist), paymentTimeoutMinutes (default 30) |
| Inventory | defaultLowStockThreshold (default 5) |
| Content | banners[] (hero promotions) |

### DeliverySlotBooking  *(new)*
{ date, windowId, method, count } unique {date, windowId, method}. Incremented with a conditional atomic `$inc` (count < capacity) inside the order transaction, decremented on cancellation.

### ImportJob  *(new)*
{ uploadedBy, fileName, fileHash (SHA-256), type `products` \| `stock_price`, mode (§9), status `previewed` \| `applied` \| `expired` \| `failed`, summary {total, create, update, unchanged, errors, warnings}, rows[] (normalized, validated row + action + diff + errors), appliedAt, expiresAt (TTL 24 h for un-applied previews) }

### WebhookEvent  *(new)*
{ provider `razorpay`, eventId (unique, from `x-razorpay-event-id`), event, payloadHash, processedAt, result } — **idempotency** for webhooks; TTL 90 days.

### Counter
{_id: "order-YYMMDD", seq} for atomic order numbers.

---

## 5. Critical flows

### 5.1 Pricing (server only)
`pricing.service.computeCart(items, {couponCode, deliveryMethod, pincode, slot, user})` loads products, validates variants are active and in stock, computes items total, coupon discount, delivery fee (free above threshold / pickup = 0 / per-pincode override), minimum order, pincode serviceability, slot availability and store status. Cart, checkout and order creation all call this function.

### 5.2 Order placement & stock (no overselling)
1. Client sends `{ items:[{variantId, qty}], addressId | address, deliveryMethod, slot, couponCode, paymentMethod, idempotencyKey }`.
2. Reject early if store is `force_closed`/paused (unless scheduling allowed), pincode not served, below minimum, coupon invalid, slot past cutoff or full.
3. `session.withTransaction()` (auto-retries `TransientTransactionError`):
   - For each item: `findOneAndUpdate({_id, variants:{$elemMatch:{_id:variantId, isActive:true, stock:{$gte:qty}}}}, {$inc:{"variants.$.stock":-qty, soldCount:qty}}, {new:true, session})`. No match → abort → **409** "Only N left of X".
   - Write `InventoryMovement` (reason `order_placed`, previous/new from the returned document).
   - Book slot via `DeliverySlotBooking` conditional `$inc`.
   - Insert order with `{user, idempotencyKey}` unique index; duplicate key → return the existing order (HTTP 200, same orderId).
4. **COD** → status Pending. **Razorpay** → status `pending_payment`, stock reserved, Razorpay order created for the server-computed amount.
5. After commit: emit Socket.IO stock + new-order events (§13), clear cart.

### 5.3 Razorpay payment
- Client opens Checkout.js with the server's `razorpayOrderId` and public key id.
- `POST /payments/verify`: HMAC-SHA256(`order_id|payment_id`, key secret) compared with `crypto.timingSafeEqual`; then the payment is **fetched from Razorpay** to confirm `status=captured` (or authorized → capture) and `amount`/`order_id` match the order. Only then `payment.status=paid`, order → Pending.
- **Webhook** `POST /payments/webhook` handles `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed` (§15.4).
- **Payment failure**: attempt recorded in `payment.attempts`; order stays `pending_payment` so the customer can retry until `paymentTimeoutMinutes`; they may also cancel. On timeout the sweep cancels it (reason `payment_timeout`, actor system) and restores stock (`payment_expired` movements).
- **Late capture** (payment captured after the order expired): order is **not** revived; an automatic full refund is initiated and the admin dashboard flags it.
- **Expiry sweep** runs on server start, every 5 min while awake, and lazily whenever such an order is read — necessary because Render Free sleeps (§17).
- Without Razorpay keys, online payment is hidden and the API returns 503 — never a fake success.

### 5.4 Cancellation & refunds  *(extended)*
| Who | Allowed while | Reason codes |
|---|---|---|
| Customer | `pending_payment`, Pending, Confirmed | `changed_mind`, `ordered_by_mistake`, `delivery_slot_unsuitable`, `want_to_change_items`, `other` (note required) |
| Admin | up to Packed (Out for Delivery only with reason `customer_unreachable` / `delivery_failed`) | `out_of_stock`, `outside_delivery_area`, `store_closed`, `customer_unreachable`, `delivery_failed`, `suspected_fraud`, `customer_request`, `other` |
| System | `pending_payment` | `payment_timeout`, `payment_failed` |

On cancel, in one transaction: status → Cancelled, `cancellation` filled, stock restored atomically with `order_cancelled` movements, `stockRestoration.status=restored`, slot booking released.

Refund rules:
- **COD** (nothing collected) → `refund.status = not_applicable`.
- **Online paid** → `refund.status = pending`, then Razorpay Refunds API is called → `initiated` with `reference = rfnd_…`.
- `processed` is set **only** when the `refund.processed` webhook arrives or an API fetch of the refund returns `processed`. `payment.status` becomes `refunded` / `partially_refunded` only then. Never earlier.
- `refund.failed` webhook → `failed` + admin alert; admin can retry.
- If Razorpay is unavailable, the admin can record a **manual refund** (UPI/bank reference + confirmation checkbox). It is stored as `mode: manual, confirmedVia: admin_manual_confirmation` with the admin's id, and shown as "Refunded manually (confirmed by admin)" — clearly distinguishable from gateway-confirmed refunds.
- Customer sees a refund timeline on the order page.

### 5.5 Status transitions
A whitelist state machine on the backend; each transition appends `statusHistory`. Delivered COD orders set `payment.codCollected=true`.

---

## 6. API surface (`/api/v1`)

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `/login`, `/logout`, `/refresh`, `/forgot-password`, `/reset-password/:token`, `GET /auth/me` |
| Profile | `PATCH /users/me`, `PATCH /users/me/password`, `PATCH /users/me/whatsapp-consent`, CRUD `/users/me/addresses` |
| Catalog | `GET /categories`, `GET /products?category&brand&minPrice&maxPrice&sort&page&limit&inStock`, `GET /products/:slug`, `GET /products/sections/home`, `GET /products/stock?ids=` (polling fallback), `GET /search?q=`, `GET /search/suggest?q=`, `GET /brands?category=` |
| Reviews | `GET /products/:id/reviews`, `POST /products/:id/reviews` |
| Cart | `GET /cart`, `PUT /cart`, `PATCH /cart/items/:variantId`, `DELETE /cart/items/:variantId`, `POST /cart/quote` |
| Wishlist | `GET /wishlist`, `POST/DELETE /wishlist/:productId` |
| Store | `GET /store/status` (open/closed/paused, next opening), `GET /store/slots?method&pincode`, `GET /delivery/check?pincode=`, `GET /settings/public` |
| Orders | `POST /orders`, `GET /orders`, `GET /orders/:orderId`, `POST /orders/:orderId/cancel` {reasonCode, note}, `POST /orders/:orderId/retry-payment` |
| Payments | `GET /payments/config`, `POST /payments/verify`, `POST /payments/webhook` (raw body) |
| Realtime | `POST /realtime/ticket` (60-second signed socket ticket) |
| Admin – core | `GET /admin/stats`, CRUD `/admin/products` (+ variants, image upload), CRUD `/admin/categories`, `GET /admin/customers`, `GET /admin/customers/:id`, CRUD `/admin/coupons`, `GET/PUT /admin/settings` |
| Admin – orders | `GET /admin/orders?status&q&date&slot&page`, `PATCH /admin/orders/:id/status`, `POST /admin/orders/:id/cancel`, `POST /admin/orders/:id/refund` (initiate/retry), `POST /admin/orders/:id/refund/manual`, `GET /admin/orders/:id/whatsapp-link?template=`, `POST /admin/orders/:id/whatsapp-log` |
| Admin – packing | `GET /admin/packing-queue?date&slot`, `GET /admin/packing-queue/pick-list`, `PATCH /admin/orders/:id/packing` |
| Admin – inventory | `POST /admin/inventory/adjust` {variantId, delta \| setTo, reason, note}, `GET /admin/inventory/movements?product&sku&reason&from&to`, `GET /admin/inventory/low-stock` |
| Admin – import/export | `GET /admin/import/templates/:type.(xlsx\|csv)`, `POST /admin/import/preview` (multipart), `GET /admin/import/:jobId`, `POST /admin/import/:jobId/apply`, `GET /admin/import/:jobId/errors.csv`, `GET /admin/export/products.(xlsx\|csv)`, `GET /admin/export/orders.(xlsx\|csv)?from&to`, `GET /admin/export/inventory-movements.csv` |
| Admin – store ops | `POST /admin/store/pause` {message, until}, `POST /admin/store/resume`, `PUT /admin/store/mode` |

All admin routes: `protect` + `adminOnly`. Rate limits: auth 10/15 min per IP + per-account lockout, imports 20/hour, general 300/15 min.

---

## 7. Design system & brand

- **Logo**: original SVG — a stylised basket whose handle forms a leaf, "Manshu" wordmark, "KIRANA STORE" small caps. No resemblance to other brands.
- **Colours**: `brand-600 #1F8A3B` primary, `brand-700 #176B2E` hover, `brand-50 #EEF8F0` / `brand-100 #D6F0DC` accent, `ink-900 #1F2328` text, `ink-500 #5F6670` muted, `surface #F6F7F5` background, white cards, `saffron-500 #F2A51A` for offer badges only.
- **Type**: Plus Jakarta Sans (UI) + Inter (body/numbers), tabular numerals for prices.
- **Feel**: dense-but-airy grid, 12px radius cards, 1px borders, subtle hover lift, skeleton loaders, sticky header, slide-in cart drawer.
- **Store status banner**: "Closed now — opens 7:00 AM", "Orders paused: <message>", or "Waking up the store server… (can take up to a minute)" during a Render cold start.
- **Mobile**: compact header, bottom nav (Home · Categories · Search · Wishlist · Cart), sticky "View cart ₹X" bar, full-screen filter sheet, single-column checkout.
- **Images**: realistic, freely licensed seed images with category-colour fallbacks; replaced by real shop photos via Cloudinary.

---

## 8. Development phases  *(updated)*

| Phase | Deliverable | Done when |
|---|---|---|
| **1. Setup, design system, homepage** | Monorepo, Vite+Tailwind client, Express skeleton with `MongoMemoryReplSet` / Atlas, env validation, logo, header, hero banners, category grid, product sections, footer, mobile bottom nav, store status banner | Homepage renders API data on desktop & mobile |
| **2. Catalogue, search, filters** | Models + seed (~10 categories, ~120 products with variants & SKUs), listing, filters, sorting, pagination, product detail, live suggestions, fuzzy search, empty states | Verified in browser + API tests |
| **3. Cart, wishlist, auth** | Register/login/logout, refresh tokens, lockout, forgot/reset password (email API or dev-only log), protected routes, cart with stock caps, coupon preview, wishlist, **WhatsApp "share cart / order on WhatsApp" link** | Guest→login cart merge works; tests pass |
| **4. Checkout, addresses, orders** | Address book, pincode check, **store status / pause enforcement, delivery windows & capacity, pickup with instructions**, order summary, COD placement, confirmation, history/detail/timeline, **cancellation with reasons** | COD end-to-end; duplicate-order test passes |
| **5. Backend hardening & inventory** | Transactions + `InventoryMovement`, idempotency, expiry sweep, **low-stock thresholds**, **Socket.IO stock/order events + polling fallback**, reviews, indexes | **Concurrency test** passes; movements reconcile with stock |
| **6. Admin dashboard** | Stats, product CRUD + variants + Cloudinary, categories, **inventory adjust/history/low-stock**, orders (search/filter/accept/reject/status), **packing queue + pick list + packing slips**, customers, coupons, **store operations settings**, **Excel/CSV templates, import preview, apply, error report, export**, **admin WhatsApp status-update links** | Every admin action verified in browser; non-admin gets 403 on every admin route |
| **7. Razorpay, refunds, notifications** | Razorpay order/verify/webhook (raw-body), payment failure & retry, late-capture auto-refund, **refund lifecycle**, optional WhatsApp Cloud API (off by default) | Tested with Razorpay **test-mode keys** if provided; otherwise built, documented, hidden |
| **8. Testing, security, deployment** | Full test suite (§16), security review, **Atlas transaction verification (§10.2)**, Lighthouse pass, Cloudflare Pages + Pages Function proxy, Render blueprint (`render.yaml`), backup script, README + DEPLOYMENT.md + OPERATIONS.md | All tests green locally and against an Atlas test database; production build runs |

At the end of each phase: list files changed, explain what was built, run the app, test it in the browser, report remaining issues.

---

## 9. Excel / CSV import & export  *(new)*

**Templates** (downloadable `.xlsx` with a header row, a data-validation dropdown for `unit` and `category_slug`, an "Instructions" sheet, and an equivalent `.csv`):

| Template | Columns |
|---|---|
| `products` (full catalogue) | `sku`*, `product_name`*, `brand`, `category_slug`*, `variant_label`*, `unit_value`*, `unit`*, `mrp`*, `price`*, `stock`*, `low_stock_threshold`, `is_active`, `description`, `tags` (comma-sep), `image_url`, `product_group` (links variants of one product, e.g. `aashirvaad-atta`) |
| `stock_price` (quick bulk update) | `sku`*, `price`, `mrp`, `stock`, `stock_adjustment` (+/-), `is_active` |

Prices in the sheet are rupees (e.g. `52.50`); converted to paise on import.

**Flow**
1. **Upload** (`.xlsx` / `.csv`, ≤ 2 MB, ≤ 5,000 rows, MIME + extension + magic-byte check). File parsed in memory; never stored on disk (Render has no persistent disk anyway).
2. **Validate every row** (zod): required fields, numeric ranges, `price ≤ mrp`, `stock ≥ 0`, unit enum, category exists, URL format, text length. Values starting with `= + - @` are treated as text.
3. **Match by SKU** (case-insensitive, trimmed). Action per row: `create`, `update`, `unchanged`, `error`, `skip`.
4. **Duplicate detection**: same SKU twice in the file (all occurrences flagged as errors); SKU that exists under a *different* product group; same `product_group + variant_label` with different SKUs; identical file re-uploaded (same SHA-256 within 24 h → warning).
5. **Preview** (stored as `ImportJob`): summary counts, per-row diff ("price ₹52 → ₹49, stock 12 → 40"), errors and warnings. Nothing is written to products yet.
6. **Apply** with a chosen mode:
   - **Safe update (default)**: updates existing SKUs only; never creates, never deletes; rows with errors are skipped; empty cells mean "no change".
   - **Create + update**: also creates new products/variants.
   - **Stock mode**: `set` (stock = value) or `adjust` (stock += value).
   - Optional "Apply only if no errors" switch.
   - Applied in batches inside transactions; each stock change writes an `InventoryMovement` (reason `csv_import`, linked to the job). Re-applying the same job is blocked. Stock changes use the same atomic logic as orders, so an import never makes stock negative even if orders arrive meanwhile.
7. **Error report**: downloadable CSV of failed rows with an `error` column, ready to fix and re-upload.
8. **Nothing is deleted by import.** Removing products stays a deliberate admin action.

**Export**: products (same columns as the template, so export → edit → import round-trips), orders (date range), inventory movements. Exported cells are formula-injection-safe (`'` prefix).

---

## 10. Database operations  *(new)*

### 10.1 Local development
`MongoMemoryReplSet` (1-node replica set, WiredTiger) so `withTransaction` behaves as in Atlas. Tests also use it. First run downloads a MongoDB binary (~100 MB, cached).

### 10.2 Atlas transaction verification (before production)
- Atlas M0 runs as a 3-node replica set, which is what multi-document transactions need. Free-tier docs list restrictions (no server-side JS, no sharding, ops limits) but no transaction ban — this will be **verified, not assumed**:
  - `npm run verify:atlas` connects to the Atlas URI, checks `hello.setName`, runs a probe transaction (insert + update + abort and insert + update + commit in a scratch collection) and reports the server version.
  - The full API test suite is run once against a separate Atlas **test database** in Phase 8.
  - On boot in production the server repeats the `hello`/probe check and **refuses to start** if transactions are unavailable (fail-safe instead of silently risking overselling).
- M0 limits relevant here: ~100 operations/second, 512 MB storage, 10 GB in/out per rolling 7 days; may be deactivated if idle. Comfortable for one shop (~thousands of products, tens of thousands of orders), but storage must be watched (§17).

---

## 11. Free-tier policy  *(new)*

**Rule:** only free plans are used. Any paid subscription, paid add-on, domain purchase, or switch from a free to a paid instance requires your explicit approval first. Payment-gateway **transaction fees are not subscriptions** but are a real cost; they are listed separately below.

| Service | Plan | Free quota (as published, verify before launch) | Commercial use | Notes |
|---|---|---|---|---|
| **Cloudflare Pages** | Free | Unlimited static requests & bandwidth; ~500 builds/month, 1 concurrent build, 20,000 files; Pages Functions share the Workers Free quota of **100,000 requests/day** (resets 00:00 UTC) | No restriction found on the Free plan for business sites; to be confirmed in Cloudflare's terms before launch | Replaces Vercel: Vercel Hobby is limited to personal, non-commercial use |
| **Render** | Free web service | **750 instance-hours/month per workspace**; sleeps after **15 min** without inbound traffic; cold start ~30–60 s; may be restarted at any time; no persistent disk; single instance; **outbound SMTP ports 25/465/587 blocked** | Allowed, but Render's own docs advise **against production use** of Free instances | Main reliability weak point (§17) |
| **MongoDB Atlas** | M0 | 512 MB storage, ~100 ops/s, 10 GB in/out per 7 days, 1 free cluster per project; backups: docs indicate daily snapshot with 4 retained when enabled — to be confirmed in the console | Allowed (free tier usable for production by terms; verify) | Own backups planned anyway (§17.5) |
| **Cloudinary** | Free | **25 credits/month** (1 credit = 1 GB storage *or* 1 GB bandwidth *or* 1,000 transformations), 10 MB/image | Cloudinary states the Free plan can be used in production within credits | Images auto-resized (`f_auto,q_auto,w_…`) to stay within credits |
| **GitHub** | Free | Unlimited private repos; Actions 2,000 min/month on private repos | Allowed | Code hosting + CI tests |
| **Email (optional)** | Brevo or Resend free tier | Daily caps (e.g. ~100–300 emails/day) | Check provider terms | Only for password-reset mail; HTTP API, not SMTP |
| **WhatsApp click-to-chat** | `wa.me` links | Free, no API | Yes | Default notification method |
| **WhatsApp Cloud API** | Meta | Per-message charges for template messages outside the 24-h customer-service window (India utility ≈ ₹0.11–0.15 per message reported; verify Meta rate card) | Yes | **Off by default; enabling it is a paid decision needing approval** |

**Transaction fees (not subscriptions):**
- **Razorpay Standard**: no setup fee, no annual maintenance; **~2% per successful domestic transaction + 18% GST on the fee** (cards, UPI, netbanking, wallets). New-merchant promotional offers may apply — check the live pricing page during KYC. Whether fees are reversed on refunds must be checked in Razorpay's terms; assume not.
- **COD**: no gateway fee.
- The admin dashboard will show gross online sales; Razorpay settlement amounts come from the Razorpay dashboard (not duplicated).

---

## 12. WhatsApp  *(new)*

**Default (free) — click-to-chat:**
- Customer: "Order on WhatsApp / Share cart" button builds a `https://wa.me/<storeNumber>?text=<encoded message>` link with cart lines (name, variant, qty, price) and server-quoted total; on the order success page, "Send order details to store on WhatsApp" with orderId, items, total, address, slot.
- Admin: each order has "Send update on WhatsApp" buttons for Confirmed / Packed / Out for Delivery / Delivered / Cancelled (with reason and refund status). Clicking opens WhatsApp (app or Web) with a prefilled message to the **customer's** number; the admin presses Send in WhatsApp. The system logs "link opened by admin X" — it does **not** claim delivery.
- Message text is built server-side from templates editable in Settings; URL-encoded; length-capped.

**Optional — WhatsApp Cloud API:**
- Disabled unless `WHATSAPP_ENABLED=true` **and** `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and approved template names are set.
- Sends only to customers with `whatsappOptIn.granted=true` (explicit checkbox at checkout/profile, unticked by default, with timestamp).
- Every send result (accepted / failed + error) is stored; UI shows "Sent via WhatsApp API" only when Meta accepted it, and "Delivered" only if a delivery status webhook confirms it.
- When not configured, the settings page says so plainly and no automatic-message wording appears anywhere in the customer UI.

---

## 13. Inventory & realtime  *(new)*

- **Atomic stock changes only** through `inventory.service.change({variantId, delta | setTo, reason, actor, session})` — the single code path for orders, cancellations, expiry, admin adjustments and imports. `setTo` is implemented as a compare-and-set loop (read current → conditional update on that value → retry) so movements still record the exact previous value.
- **Low stock**: threshold per variant or store default; dashboard card + `/admin/inventory/low-stock` list; Socket.IO `inventory:low` alert to admins when a change crosses the threshold.
- **History**: InventoryMovement viewer per product/SKU with filters and CSV export; a reconciliation check (`sum(delta) == current − initial`) runs in tests and via an admin "Verify inventory" button.
- **Socket.IO**:
  - Public room `product:<id>` → `stock:update {productId, variantId, stock, status}` after commit; product cards, PDP and cart subscribe to the products on screen.
  - `user:<id>` → `order:update` (status, refund status).
  - `admin` → `order:new`, `order:update`, `inventory:low`, `payment:late_capture`.
  - Auth: client gets a 60-second signed ticket from `POST /realtime/ticket` (cookie-authenticated via the same-origin proxy) and passes it in the Socket.IO handshake `auth`; public rooms need no ticket. CORS on Socket.IO restricted to the frontend origin.
- **Fallback**: when the socket is disconnected (Render cold start, network change, proxy issues), the client polls `GET /products/stock?ids=` every 30 s on cart/checkout/PDP and refetches on window focus/reconnect; admin order lists poll every 20 s. Checkout always re-quotes server-side before placing the order, so stale UI cannot cause overselling.
- Note: an open Socket.IO connection's heartbeats count as inbound traffic on Render, so an open admin tab keeps the free instance awake (and consumes instance-hours) — acceptable: one service running 24/7 uses ~744 of the 750 monthly hours.

---

## 14. Store operations  *(new)*

- **Open/closed status**: `auto` (business hours + holidays in IST), `force_open`, `force_closed`. Shown in the header banner with the next opening time.
- **Pause orders**: one switch in the admin header (with message and optional auto-resume time) for rush hours, stock-taking or emergencies. Browsing continues; checkout is blocked with the message; enforced by the API, not just the UI.
- **Daily delivery availability**: delivery days of week + blackout dates; delivery can be off while pickup stays on (or vice versa).
- **Delivery windows**: e.g. 7–10 AM, 5–8 PM; cutoff minutes before start; capacity per window; customers pick today/tomorrow (up to `maxDaysAhead`). Full or past-cutoff windows are shown disabled. Capacity enforced atomically (`DeliverySlotBooking`).
- **Estimated delivery** = chosen window. Nothing is promised for pincodes outside the configured list — checkout shows "We don't deliver to <pincode> yet" and offers pickup if enabled.
- **Charges**: delivery fee, free-delivery threshold, minimum order, optional per-pincode fee.
- **Pickup**: enable/disable, pickup address, map link, instructions ("Show order ID at counter"), pickup windows; shown on checkout, confirmation, and in WhatsApp messages.
- **Packing queue** (admin): Confirmed orders grouped by date + window, oldest first; **consolidated pick list** (total qty per SKU across the selected window); per-order checklist to tick items as packed → "Mark Packed"; printable packing slip (order ID, customer, phone, address, slot, items, COD amount to collect).
- **Admin order acceptance**: Pending → Confirm (accept) or Cancel with reason (reject); new-order sound + badge via Socket.IO, polling fallback.

---

## 15. Security  *(extended)*

### 15.1 Admin bootstrap
- No default admin account exists. `npm run create-admin` (run once locally or in a Render shell) reads `ADMIN_EMAIL` / `ADMIN_PASSWORD` **or** prompts interactively (preferred; nothing stored).
- Creates an admin only if none exists (`--force-additional` to add another, still prompting).
- Password policy: ≥ 12 chars, not equal to email, not in a common-password list, not the `.env.example` placeholder; bcrypt-hashed.
- Production boot warns loudly if `ADMIN_PASSWORD` is still present in the environment; README instructs removing it after bootstrap.
- Admin login: stricter rate limit + account lockout (5 failures → 15 min), generic error messages, `refreshTokenVersion` bump on password change logs out other sessions.

### 15.2 Password reset
- Token: 32 random bytes, only its SHA-256 hash stored, 15-min expiry, single use, all sessions revoked after reset.
- `/forgot-password` always returns the same generic message (no account enumeration), rate-limited per IP and per email.
- **Production never returns, logs or displays the token.** The console reset link exists only when `NODE_ENV=development` **and** `DEV_LOG_RESET_LINKS=true`; the server refuses to boot in production with that flag set.
- If no email provider is configured in production: the page says "Contact the store on WhatsApp to reset your password", and the admin can generate a one-time reset link from the customer's page (shown once to the admin, same expiry rules, logged).

### 15.3 Cookies with Cloudflare Pages + Render
- Problem: `*.pages.dev` and `*.onrender.com` are different sites (both on the Public Suffix List), so cookies set by the API would be **third-party** and blocked by Safari and increasingly by other browsers.
- Solution: a **Pages Function** at `/api/*` proxies to the Render API, so the browser only talks to the shop's own origin → cookies are first-party: `HttpOnly; Secure; SameSite=Lax; Path=/`, refresh cookie `Path=/api/v1/auth`.
- The proxy forwards method, body, cookies, `Set-Cookie` and adds `X-Client-IP` (from `CF-Connecting-IP`) plus `X-Proxy-Secret`. Express trusts `X-Client-IP` for rate limiting **only** when `X-Proxy-Secret` matches `PROXY_SHARED_SECRET`.
- Proxy responses are `Cache-Control: no-store`.
- CSRF: SameSite=Lax + server-side `Origin` check on state-changing requests + JSON-only bodies (except authenticated multipart uploads, which also check Origin).
- Socket.IO connects directly to Render with the short-lived ticket (§13), so no cookie is needed cross-site.
- If a custom domain is bought later (needs approval), `shop.example.in` + `api.example.in` are same-site and the proxy becomes optional.
- Cost: every API call counts against the 100,000 Functions requests/day; ample for a local shop, and the dashboard will warn if usage nears the cap.

### 15.4 Razorpay webhook raw-body verification
- Route mounted **before** `express.json()`: `app.post('/api/v1/payments/webhook', express.raw({ type: 'application/json', limit: '1mb' }), handler)`.
- Signature: `HMAC-SHA256(rawBodyBuffer, RAZORPAY_WEBHOOK_SECRET)` hex, compared with `X-Razorpay-Signature` using `crypto.timingSafeEqual` (length-checked first). Body parsed only after verification.
- The webhook is called by Razorpay **directly on the Render URL** (not through the Pages proxy) so the body bytes are untouched.
- **Idempotency**: `x-razorpay-event-id` inserted into `WebhookEvent` (unique). Duplicate → 200 without reprocessing. Handlers are also state-idempotent (paid → paid is a no-op; refund processed twice is a no-op).
- Returns 2xx quickly; unknown events acknowledged and ignored.

### 15.5 Other
helmet with a CSP allowing only self, Razorpay checkout, Cloudinary, Google Fonts; CORS whitelist; mongo-sanitize; hpp; request size limits; zod on every input; centralized error handler (no stack traces in production); env validated at boot (missing secrets → refuse to start); dependency audit (`npm audit`) in CI.

---

## 16. Testing plan  *(extended)*

All API tests run with Vitest + Supertest against `MongoMemoryReplSet`; selected suites re-run against an Atlas test DB in Phase 8. Razorpay calls are tested with **signed fixtures** (real HMAC with a test secret) and a stubbed HTTP layer — no fake success paths exist in application code.

| Test | What it proves |
|---|---|
| **Inventory concurrency** | 20 parallel orders for a variant with stock 5 → exactly 5 succeed, 15 get 409, stock = 0, never negative, 5 `order_placed` movements, Σdelta reconciles |
| Concurrent admin adjust + order | Stock and movement history stay consistent |
| **Payment failure** | `payment.failed` webhook records attempt, order stays `pending_payment`, retry works; timeout sweep cancels and restores stock with `payment_expired` movements |
| Payment verify | Wrong signature → 400; amount/order mismatch → 400; correct → paid |
| **Webhook idempotency** | Same event id delivered 3× → processed once; bad signature → 400; tampered body → 400; raw body preserved |
| Late capture | Capture after expiry → order not revived, refund initiated, admin flagged |
| **COD cancellation** | Customer cancel in Pending/Confirmed restores stock, reason stored, refund `not_applicable`; cancel after Packed → 409 |
| **Online refund status** | Cancel paid order → `pending` → `initiated` (with `rfnd_` ref); stays not refunded until `refund.processed` webhook → `processed`, payment `refunded`; `refund.failed` → `failed`; manual refund flagged as manual |
| **Duplicate order prevention** | Same idempotency key twice (also in parallel) → one order, one stock decrement |
| **CSV/Excel import** | Template round-trip; row validation errors; duplicate SKU detection; safe-update mode doesn't create; set vs adjust stock; formula-injection cells kept as text; error report contents; re-apply blocked; movements written |
| **Admin authorization** | Every `/admin/*` route: no auth → 401, customer → 403, admin → 2xx (route table auto-enumerated so new routes can't be missed) |
| Pricing integrity | Client-sent prices ignored; coupon rules; delivery fee/free threshold; minimum order |
| Store operations | Paused / closed → order rejected; full or past-cutoff slot rejected; slot capacity under concurrency |
| Auth & reset | Lockout, token single-use/expiry, generic responses, no token in production responses/logs |
| Frontend | Cart reducer, quantity caps, checkout form validation; manual browser walkthroughs of every customer and admin flow on desktop + mobile viewport |

---

## 17. Deployment review — free tier for a commercial grocery shop  *(new)*

### 17.1 Verdict
The free stack is **suitable to launch and run a small local shop**, with one important caveat: **Render Free is not an always-on server.** It sleeps after 15 minutes without traffic; the first customer after a quiet period waits ~30–60 s while it wakes; Render may restart it at any time; and Render recommends against Free instances for production. **24/7 instant availability is not promised on this setup.** If slow first loads or missed late-night orders become a problem, the fix is moving the API to a paid always-on instance — only with your approval.

### 17.2 What sleeping means in practice
- The storefront (Cloudflare Pages) always loads instantly; product data appears after the API wakes. The UI shows a "waking up" banner rather than an error.
- A Razorpay webhook arriving while asleep wakes the service; Razorpay retries failed deliveries, and the payment is also confirmed through `/payments/verify` when the customer returns.
- Background work (payment-expiry sweep) only runs while awake; it also runs at boot and lazily, so correctness doesn't depend on timers.
- Optional keep-awake ping (e.g. a free external cron every 10–14 min during business hours only) reduces cold starts; it consumes instance-hours and is documented as a choice, not enabled silently. Pinging only during business hours keeps usage well under 750 h/month.

### 17.3 Persistence
- Render: no persistent disk; nothing is stored on the server filesystem (uploads go straight to Cloudinary, imports are parsed in memory).
- All state is in Atlas (512 MB). Estimated usage: products + images metadata ≪ 50 MB; orders ~2–4 KB each → ~100k orders before 512 MB. Dashboard shows DB size (`dbStats`) with a warning at 70%.

### 17.4 Environment variables
| Where | Variables |
|---|---|
| Render (server, secret) | `NODE_ENV`, `PORT`, `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SOCKET_TICKET_SECRET`, `PROXY_SHARED_SECRET`, `CLIENT_ORIGIN`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM`, `WHATSAPP_ENABLED`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `ADMIN_EMAIL`/`ADMIN_PASSWORD` (bootstrap only, then remove) |
| Cloudflare Pages Function (secret) | `API_ORIGIN` (Render URL), `PROXY_SHARED_SECRET` |
| Cloudflare Pages build (public) | `VITE_SOCKET_URL`, `VITE_STORE_WHATSAPP` |
| Local only | `DEV_LOG_RESET_LINKS` |

`.env.example` files contain placeholders only; real values never committed (`.gitignore` + a pre-commit secret check).

### 17.5 Backups
- Atlas M0 backup support must be confirmed in the console; regardless, own backups are planned:
  - `npm run backup` → `mongodump` (gzip archive) to the owner's computer, recommended daily/weekly; restore instructions documented.
  - Admin CSV exports (products, orders, inventory movements) as a human-readable backup.
- Backups containing customer data are **not** stored in GitHub or other public places.
- Limitation: free tier offers no point-in-time recovery; worst-case data loss = time since last backup.

### 17.6 Domain & HTTPS
- Free: `manshu-kirana.pages.dev` and `manshu-kirana-api.onrender.com`, both with automatic HTTPS.
- Custom domain (e.g. `manshukirana.in`) costs a yearly registration fee — **needs your approval**. If approved: connect to Cloudflare (free DNS + automatic HTTPS), point `shop.` at Pages and optionally `api.` at Render (Render free supports custom domains with managed TLS).

### 17.7 Monitoring
Free options documented: Render logs, Atlas metrics, Cloudflare analytics, and a `/api/v1/health` endpoint for any free uptime monitor.

---

## 18. What I'll need from you (can come later)

| Item | Needed for | Without it |
|---|---|---|
| MongoDB Atlas connection string (M0) | Persistent data, production | Dev uses in-memory replica set (resets on restart) |
| Razorpay **test** Key ID + Secret + webhook secret | Phase 7 live testing | Online payment hidden; COD works |
| Cloudinary cloud name / key / secret | Admin image upload | Admin can paste image URLs |
| Email HTTP API key (Brevo/Resend free) | Password-reset emails | WhatsApp-assisted reset via admin (§15.2) |
| WhatsApp business number | Click-to-chat links | Links disabled until set in Settings |
| WhatsApp Cloud API credentials (optional, paid per message) | Automatic messages | Off; click-to-chat only |
| Store details: address, phone, delivery pincodes, timings, delivery windows, pickup instructions | Footer, delivery, operations | Placeholder values editable in admin Settings |

## 19. Assumptions to confirm

1. Single store, single admin role (no separate staff roles); first admin created via `npm run create-admin`.
2. English UI (Hindi later).
3. Delivery in one city by pincode list.
4. Prices are GST-inclusive retail prices (no separate tax line / GST invoice in v1).
5. Returns of delivered items are out of scope for v1 (cancellations and refunds of undelivered orders are in scope).

---

## 20. Revision 2 — list of modifications

1. **Free-tier policy** — new §11; Vercel replaced by **Cloudflare Pages** (§1, §3, §17); quotas, commercial-use status, sleep behaviour and fees researched; transaction fees separated from subscriptions; paid items flagged as approval-required.
2. **Database** — `MongoMemoryReplSet` kept for dev/tests (§0, §10.1); Atlas transaction verification script + boot-time probe (§10.2); new **InventoryMovement** model (§4); also new `ImportJob`, `WebhookEvent`, `DeliverySlotBooking` models.
3. **Excel/CSV** — new §9: templates, preview, SKU matching, duplicate detection, row validation, error reports, safe-update mode, bulk stock/price updates, export; new admin endpoints (§6) and UI (§3).
4. **WhatsApp** — new §12: free click-to-chat for cart/order (customer) and status updates (admin, manual send); Cloud API optional, off, consent-gated, honest status wording; `User.whatsappOptIn`, `Order.whatsappLog`.
5. **Inventory** — §13: single atomic stock path, transactions, Socket.IO events, polling/refetch fallback, low-stock thresholds and alerts, movement history and reconciliation; concurrency tests (§16).
6. **Orders/refunds** — §4 Order: `cancellation`, `refund` (status, amount, reference, mode, confirmation source), `stockRestoration`, `payment.attempts`; §5.3–5.4 lifecycle: refunded only after webhook/API/admin-manual confirmation.
7. **Store operations** — §14 + StoreSettings: open/closed modes, pause orders, hours and holidays, daily delivery availability, delivery windows with cutoff and capacity, fees/threshold/minimum, pickup instructions, packing queue with pick list and slips.
8. **Deployment** — new §17: suitability verdict, sleeping behaviour, persistence, env vars, backups, domain/HTTPS, monitoring; no 24/7 promise.
9. **Security** — §15: admin bootstrap, production-safe reset tokens, first-party cookies via Pages Function proxy, trusted client IP, CSRF origin checks, raw-body webhook verification and idempotency.
10. **Testing** — §16: inventory concurrency, payment failure, webhook idempotency, COD cancellation, online refund status, duplicate orders, CSV imports, admin authorization (auto-enumerated), plus store-ops and auth tests.
11. **Phases** (§8) updated to include all of the above; nothing from Revision 1 was removed.
