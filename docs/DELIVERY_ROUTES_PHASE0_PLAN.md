# Telegram Delivery Routes — Phase 0 inspection and plan

Status: **plan only — nothing implemented.** Inspected at `main` `c5af9c6` (2026-12-06).

## 1. What exists today (inspected)

| Area | Finding | Evidence |
|---|---|---|
| Telegram | **Send-only.** One function posts the shop-owner alert with `sendMessage`. No webhook, no inbound updates, no buttons, no bot library. Token + one owner chat id from env. | `server/src/services/shopAlert.service.js`, `config/env.js` (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) |
| Delivery person | **Does not exist.** `User.role` is `customer \| admin` only; no driver/rider/assignment fields anywhere. | `models/User.js:54`; repo-wide search |
| Order lifecycle | `pending_payment → Pending → Confirmed → Packed → Out for Delivery → Delivered`, plus `Cancelled`. Transitions enforced by `NEXT_ALLOWED`; Delivered + COD marks cash collected. `statusHistory.actorType` is `customer \| admin \| system`. Out-for-delivery orders may only be cancelled with `customer_unreachable` / `delivery_failed`. | `models/Order.js:5-13, 210-220`; `services/adminOrders.service.js:13-21, 160-197` |
| Order location | Order snapshot already stores `shippingAddress.coordinates` and server-computed `distanceKm` (geofence work). Daily batch: `deliveryBatch.date` (5 PM batch), indexed. | `models/Order.js:105-110, 159-172, 288` |
| Depot | `StoreSettings.storeCoordinates` + `deliveryRadiusKm` + `geofenceEnabled`. | `models/StoreSettings.js` |
| Realtime | Socket.IO with rooms `user:<id>`, `admin`, `product:<id>`; joins only from a 60 s single-use ticket; all emits go through `realtimeBus`. Browser connects same-origin `/socket.io`. | `realtime/index.js`, `realtime/ticket.js`, `client/src/realtime/stockFeed.js` |
| Auth | httpOnly cookie JWT (`protect`, `adminOnly`, `checkOrigin`). | `middleware/auth.js` |
| Webhook pattern | Razorpay webhook: raw body before `express.json`, HMAC, `WebhookEvent` idempotency (provider enum `razorpay`, 90-day TTL). | `app.js:47-50`, `models/WebhookEvent.js` |
| Money | Integer paise; `sumPaise`, `parseRupees`, limits in `@mks/shared`. | `shared/pricing.js`, `shared/limits.js` |
| Geo | `@mks/shared/geo` (haversine, validation) — straight-line only; fine for sanity checks, **not** used as route cost. Leaflet + OSM tiles already in the client (address picker). | `shared/geo.js`, `client/src/components/location/LocationPicker.jsx` |
| Admin UI | Lazy routes under `/admin/*`, 11 nav sections, en/hi `admin.json`. | `client/src/routes/AppRoutes.jsx`, `layouts/AdminLayout.jsx` |
| Tests | Vitest + Supertest + in-memory Mongo replica set (external keys blanked); Playwright E2E against in-memory dev server. | `server/tests/*`, `server/vitest.config.js`, `e2e/*` |

## 2. Decisions I need from you (recommendation first)

1. **Driver identity.** *Recommended:* a new `DeliveryPerson` record (name, phone, active) managed by the admin, **not** a website login. The driver links Telegram once through a one-time deep link `t.me/<bot>?start=<code>` (random, stored hashed, 30 min expiry, single use). All driver access is then by verified Telegram identity. *Alternative:* add a `delivery` role to `User` (touches web login, cookies and every role check).
2. **Delivery failed.** *Recommended:* the stop is marked `failed` with a required reason; the order **stays "Out for Delivery"** and appears in the admin "Failed deliveries" list, where the admin chooses re-attempt (add to a later route) or cancel with the existing `delivery_failed` / `customer_unreachable` reasons (which restore stock and refund). *Alternative:* auto-cancel on failure.
3. **Eligible orders.** *Recommended:* `home_delivery`, status `Packed`, has a map pin, not already in an active route; default filter = today's batch. Starting the route moves its orders to `Out for Delivery` (existing transition, actor recorded).
4. **Routing provider.** *Recommended:* public OSRM (`router.project-osrm.org`, car profile) behind a provider interface with a configurable base URL. It is free but a **demo service** (fair-use ~1 request/s, no SLA, not intended for production). At one route recalculation per delivery that is very low traffic, but you should know the limit; self-hosting OSRM for Chhattisgarh later only needs `OSRM_BASE_URL` changed. No paid service.
5. **Optimizer.** Google OR-Tools has no maintained Node.js binding, so it does not integrate cleanly. *Recommended:* in-process JS — exact Held-Karp DP up to 10 remaining stops (open path from driver, no return), nearest-neighbour + 2-opt + Or-opt with a time budget above that; hard cap 25 stops per route (public OSRM table size).

## 3. Architecture

```
Admin (web)         ──► /api/v1/admin/routes/*  (protect, adminOnly, checkOrigin)
                          │ create/preview/confirm/cancel/recalculate
                          ▼
                 deliveryRoute.service ──► routeOptimizer (pure)  ◄── routing provider (OSRM table; mock in tests)
                          │                 ▲
   order lifecycle ◄──────┤                 │ recalculation after each successful stop
   (shared transition)    │                 │
                          ▼                 │
                 telegramBot.service ──► Bot API (sendMessage / editMessageText / answerCallbackQuery)
                          ▲
 Telegram ──► POST /api/v1/telegram/webhook  (secret-token header, update_id dedupe)
                          │  /start <code> linking · location / live location · inline buttons
                          ▼
 Mini App (/driver in the existing Vite app, inside Telegram)
      ──► POST /api/v1/driver/session (initData HMAC check → 30 min driver token)
      ──► GET  /api/v1/driver/route, POST stops/:id/deliver|fail  (driver token, route ownership)
      ◄── route updates: Socket.IO room route:<id> when reachable, else 15 s polling with routeVersion
```

No new infrastructure: same Express app, same MongoDB, same bot token, same Socket.IO.

## 4. Files

**New (server)**
- `models/DeliveryPerson.js` — name, phone, active, `telegramUserId` (unique, sparse), `telegramChatId`, link-code hash + expiry, `linkedAt`.
- `models/DeliveryRoute.js` — fields in §5.
- `models/TelegramUpdate.js` — processed `update_id` + callback ids, TTL 7 days (or extend `WebhookEvent.provider` enum with `telegram`; decide during Phase 1 — prefer extending to avoid a duplicate model).
- `services/routing/provider.js` (interface), `services/routing/osrm.provider.js`, `services/routing/mock.provider.js` (tests).
- `services/routeOptimizer.js` — pure functions: open-path TSP, objectives, cost.
- `services/deliveryRoute.service.js` — create/preview/confirm/start/complete/fail/recalculate/cancel; atomic updates; versioning.
- `services/telegramBot.service.js` — Bot API client (send/edit/answer), message builders (en/hi), keyboards; reuses the existing token helper.
- `services/telegramWebhook.service.js` — update router: linking, location, live location, callbacks.
- `utils/telegramInitData.js` — Mini App `initData` verification.
- `middleware/driverAuth.js` — driver bearer token (separate secret/audience, 30 min).
- `routes/deliveryRoutes.admin.routes.js`, `routes/driver.routes.js`, `routes/telegram.routes.js`.
- `scripts/telegram-set-webhook.js` — registers webhook URL + secret (run by you, not by tests).

**New (client)**
- `features/driver/DriverApp.jsx` (+ `RouteMap.jsx`, `useDriverRoute.js`) — Mini App at `/driver`, lazy-loaded, no admin code in its bundle.
- `features/admin/DeliveryRoutesPage.jsx` (+ map/preview components) — "Smart Delivery Routes".
- `i18n/locales/{en,hi}/delivery.json`.

**Modified (minimal)**
- `services/adminOrders.service.js` — extract the transition core into a reusable function so driver completion uses the same rules (Delivered + COD collected, history, realtime events); `Order.statusHistory.actorType` gains `delivery`.
- `models/StoreSettings.js` + admin settings DTO/schema — `routing: { objective, costPerKmPaise, costPerHourPaise, staleLocationMinutes }`.
- `config/env.js` — new optional variables (§9).
- `app.js` / `routes/index.js` — mount the three routers; Telegram webhook gets its own limiter.
- `realtime/index.js` + `ticket.js` — `route:<id>` room joined only via a driver ticket or admin.
- `services/shopAlert.service.js` — share the Bot API client (no behaviour change for owner alerts).
- `layouts/AdminLayout.jsx`, `routes/AppRoutes.jsx`, `admin.json` — new section and routes.

## 5. Database

`DeliveryRoute`
- `routeId` (`ROUTE-<counter>`, unique), `deliveryPerson` (ref), `status`: `draft | assigned | in_progress | completed | cancelled`
- `depot {lat,lng}`, `objective`: `distance | duration | cost`
- `stops[]`: `order` (ref), `orderId` (display), `coordinates`, `sequence`, `status`: `pending | delivered | failed`, `completedAt`, `failureReason`, `failureNote`, `legDistanceMeters`, `legDurationSeconds`, `unreachable` flag
- `currentLocation {lat,lng,accuracy}`, `lastLocationAt`, `locationSource`: `telegram_once | telegram_live | mini_app`, `liveLocationUntil`
- `totalDistanceMeters`, `estimatedDurationSeconds`, `remainingDistanceMeters`, `remainingDurationSeconds`, `totalCostPaise`, `remainingCostPaise`
- `routeVersion` (int), `lastOptimizationError`, `telegramMessage {chatId, messageId, version}`
- `assignedAt`, `startedAt`, `completedAt`, timestamps
- **No** customer names/phones/addresses stored; they are read from the order when needed and only first name + area are shown in Telegram.

Indexes: `{routeId:1}` unique; `{deliveryPerson:1, status:1}`; `{status:1, createdAt:-1}`; **partial unique** `{'stops.order':1}` where `status ∈ {assigned, in_progress}` is not expressible on array elements across documents, so double assignment is prevented by an `activeRoute` field on `Order` (`deliveryRoute: ObjectId|null`) set with an atomic conditional update (`{_id, deliveryRoute: null, status: 'Packed'}`) inside the creation transaction. Location is cleared 24 h after a route ends (no location history kept).

## 6. API

Admin (`protect, adminOnly, checkOrigin`, write limiter):
`GET/POST /admin/delivery-persons`, `PATCH /admin/delivery-persons/:id`, `POST /admin/delivery-persons/:id/link-code` ·
`GET /admin/routes/eligible-orders` · `POST /admin/routes/preview` · `POST /admin/routes` (confirm + assign + notify) ·
`GET /admin/routes`, `GET /admin/routes/:id` · `POST /admin/routes/:id/recalculate` · `POST /admin/routes/:id/cancel`.

Driver (Mini App bearer token, route ownership checked on every call):
`POST /driver/session` (initData) · `GET /driver/route` · `POST /driver/route/start` ·
`POST /driver/stops/:stopId/deliver` and `/fail` (body: `routeVersion`, idempotency key, reason) · `POST /driver/location` (optional, from Mini App with consent).

Telegram: `POST /telegram/webhook` (header `X-Telegram-Bot-Api-Secret-Token`, constant-time compare; 200 fast; dedupe `update_id`).

## 7. Telegram workflow

1. Admin adds driver → gets one-time link → driver taps it → bot receives `/start <code>` → binds `from.id` (private chat only).
2. Admin confirms route → bot sends "🚚 NEW DELIVERY ROUTE ASSIGNED" (route id, count, first name + area per stop) with inline buttons: **Open Live Delivery Map** (`web_app` button), **Start Delivery**, **Share Location**.
3. **Share Location** → bot replies with a reply-keyboard button `request_location` (Telegram only allows location requests from a reply keyboard) and explains one-time vs live sharing. One-time location: stored, marked stale after the configured minutes. Live location: `edited_message` updates accepted until `live_period` ends; expiry/stop recorded. Coordinates validated; messages from unlinked users ignored with a neutral reply.
4. Stop buttons (callback data carries `stopId` + `routeVersion`, ≤ 64 bytes): **Mark Delivered**, **Delivery Failed** (asks for reason from a fixed list + optional note), **Navigate to Next Stop** (Google Maps directions URL, labelled "turn-by-turn by Google Maps; stop order by Manshu Kirana"), **Share Location**, **View Remaining Route**.
5. On success: order → Delivered via shared lifecycle, stop delivered, route re-optimised from the latest **fresh** location (if stale: ask for a location first, keep sequence until then), version+1, existing message edited (`editMessageText`), else new message; one notification per version.

## 8. Optimisation

- Matrix: OSRM `table` (durations + distances) for `[driver, ...pending stops]`; 8 s timeout, one retry.
- Cost per objective: distance (m), duration (s), or cost (paise = `round(m·costPerKmPaise/1000) + round(s·costPerHourPaise/3600)`, integer maths).
- Unreachable pairs (`null`) → stop kept, flagged `unreachable`, placed last, driver + admin told; never dropped.
- Duplicate coordinates → grouped as consecutive stops. 0 stops → route completes. 1 stop → no optimisation call needed beyond leg metrics.
- Provider failure/timeout → keep last valid sequence and version, store `lastOptimizationError`, notify driver/admin; straight-line is never used as the route cost.
- Recalculate only on successful completion/failure or admin request; location updates just store + broadcast (hook left for future deviation-based recalculation).

## 9. Configuration (env, all optional; feature off when missing)

`TELEGRAM_WEBHOOK_SECRET` (random 32+ chars), `TELEGRAM_BOT_USERNAME`, `DRIVER_APP_URL` (e.g. `https://<site>/driver`), `DRIVER_SESSION_SECRET` (≥ 32, distinct), `OSRM_BASE_URL` (default public demo), `ROUTING_TIMEOUT_MS`. Owner must also set the Mini App/menu button URL in **@BotFather** and run the webhook script once. Existing `TELEGRAM_BOT_TOKEN` is reused.

## 10. Security

- Webhook: secret-token header (timing-safe), JSON size limit, per-IP limiter, `update_id` idempotency; respond 200 even for ignored updates (no retry storms).
- Mini App: `initData` verified per Telegram docs — `secret = HMAC_SHA256("WebAppData", botToken)`, `hash = HMAC_SHA256(secret, data_check_string)`, timing-safe compare, `auth_date` ≤ 5 min old; the user id comes only from verified data and must match a linked active `DeliveryPerson`. Bot token never leaves the server.
- Driver token: HS256 pinned, own audience, 30 min, sent as `Authorization` header (no cookie → no CSRF surface); every route/stop id checked against the driver's active route.
- Admin-only route creation/cancel; driver-only completion; atomic conditional updates (`stops.$.status: 'pending'` → `delivered`) + `routeVersion` checks give idempotent, race-safe completion; duplicate callbacks answered "already done".
- Privacy: Telegram shows first name + area only; full address/phone only inside the authenticated Mini App for the driver's own active stops; no location history; location cleared after the route; logs never contain addresses, coordinates, tokens or initData.
- Notification failures logged and retried later; they never roll back a delivery or saved route.

## 11. Testing (all mocked: Telegram API, OSRM; in-memory Mongo; no real messages)

Server (Vitest + Supertest): optimizer unit tests (exact vs heuristic, open path, unreachable, duplicates, 0/1 stops, objectives, integer cost); initData verification (valid, tampered, expired); webhook secret; linking; location (one-time, live, stale, invalid); route create/assign concurrency (two admins, same order); deliver/fail idempotency + duplicate callbacks; recalculation from driver location, completed stops never re-added, failed stays visible; provider outage keeps last route; notification failure keeps completion; version prevents stale writes; regression: existing order/checkout/COD/pickup suites unchanged.
Client (Vitest): route state reducer, version handling, en/hi keys present.
E2E (Playwright, isolated env): admin creates and confirms a route; Mini App page with a test-signed initData shows the map and updates after a completion without refresh.

## 12. Delivery plan (after your approval)

Phase 1 models + services → 2 bot/webhook/linking/location → 3 optimiser + provider → 4 Mini App → 5 admin page → 6 notifications/sync → 7 tests + security review → 8 docs. I will report after each phase and stop before any commit, push or deploy.

## 13. Known limits / risks to accept

- Public OSRM and OSM tiles are free community services with usage policies and no uptime guarantee.
- Render free tier sleeps; the first Telegram update after idle waits for a cold start (Telegram retries, so no update is lost, but replies can be ~30–60 s late).
- How Vercel forwards `/api` and whether WebSockets reach Render from the storefront domain is unverified (audit item I-3); the Mini App therefore always has polling as a fallback.
- Road data for rural Chhattisgarh in OSM may be incomplete; unreachable stops are flagged, not hidden.
