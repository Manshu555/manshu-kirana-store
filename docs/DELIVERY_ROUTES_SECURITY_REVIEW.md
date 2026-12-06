# Delivery routes — security review (Phase 7)

Scope: everything added for Telegram-based delivery routes. This covers the admin API and page, the Telegram webhook and bot, the driver Mini App and its API, realtime tickets, routing (OSRM), and the route notifier. It was reviewed on the local working tree on 2026-12-06. Nothing was deployed.

## Trust boundaries

| Caller | How it is authenticated | What it can reach |
|---|---|---|
| Admin (browser) | Existing cookie session; `protect` + `adminOnly` applied once to the whole `/admin` router | `/admin/delivery-persons*`, `/admin/routes*` |
| Telegram (webhook) | `X-Telegram-Bot-Api-Secret-Token`, compared in constant time; 404 when the bot is not configured | `/telegram/webhook` only |
| Driver in the Telegram chat | The Telegram user id on the update must belong to an **active, linked** `DeliveryPerson`; private chats only; bot messages ignored | Their own active route only |
| Driver in the Mini App | initData HMAC checked against the bot token; age ≤ 1 h; repeated keys refused. This is exchanged for a 30-minute HS256 token (`aud mks-driver`, `typ drv`, separate secret). Every request re-checks that the driver is still active and linked to the same Telegram user | `/driver/*`, own route only |
| Driver socket | 60-second single-use ticket (`typ drt`) issued from a driver session; re-checked on connect | Room `driver:<id>` only |

## Checks performed

- **Authorization and object ownership (IDOR)**:
  - Every driver action loads the route with `{ routeId, deliveryPerson: <the authenticated driver> }`. A driver cannot act on another driver's route or stop, whatever id they send.
  - Bot callbacks go through the same service functions.
  - Tests: `driverApp.test.js` (another driver's route is invisible), `driverBot.test.js` (a stranger's callbacks are refused).
- **Admin boundary**:
  - The new admin routes sit behind the router-wide `protect, adminOnly`. Writes also have `checkOrigin` and `adminWriteLimiter`.
  - E2E (`phase7.routes.spec.js`): logged-out requests to the routes and delivery-person APIs return 401, `/admin/routes` redirects to login, and the driver API refuses a request with no driver token.
- **Token confusion**:
  - A JWT signed with the customer/admin secret is refused as a driver token, and a customer cookie is refused on `/driver`. Both are tested.
  - Driver tokens and socket tickets have their own `typ` and audience.
- **Revocation**:
  - Unlinking or deactivating a driver ends their Mini App session and socket on the next request (tested).
  - **Fixed in this phase:** unlinking now also clears any pending fail-note action and any unused link code, so nothing from the old Telegram account carries over (tested).
- **Linking**:
  - Codes are 192-bit random, valid for 30 minutes and single use. Only their SHA-256 hash is stored.
  - Redemption is atomic. A Telegram account already linked to another person is refused.
- **Webhook**:
  - Bad secret → 401. Not configured → 404 (E2E).
  - Duplicates are de-duplicated by `update_id` in `WebhookEvent`.
  - It always answers 200 after processing, so Telegram does not retry and amplify a failure.
  - Rate limit 300/min; JSON body limit 100 kB.
- **Input validation**:
  - zod on every new endpoint. Failure notes are capped at 200 characters (API) and 300 (service).
  - Coordinates are range-checked. Forwarded locations and venue locations are rejected, and live locations are capped at 8 hours.
  - Telegram callback data is parsed strictly.
- **Injection into Telegram messages**:
  - No message uses `parse_mode`, so customer-typed text (landmark, name) and driver notes are shown as plain text. They cannot inject links or markup.
- **Personal data**:
  - Logs carry only update ids, error codes and truncated error messages: no names, addresses, phone numbers or coordinates. I checked every `console.*` in the new code.
  - The driver sees full customer details only for stops still to deliver; finished stops are reduced.
  - Socket payloads carry ids, version and status only; pages re-fetch through authenticated APIs.
  - A driver's last location is cleared when their route ends.
  - Only coordinates are sent to OSRM: no names, addresses or order ids.
- **Secrets in the client**:
  - After the production build, `client/dist` contains none of `TELEGRAM_BOT_TOKEN`, `DRIVER_SESSION_SECRET`, `JWT_ACCESS_SECRET` or `*WEBHOOK_SECRET`.
  - The Telegram SDK script is loaded only on `/driver`.
- **Configuration**: in production, the server refuses to start with a weak or invalid `TELEGRAM_WEBHOOK_SECRET`, a non-https `DRIVER_APP_URL`, or a `DRIVER_SESSION_SECRET` shorter than 32 characters or equal to `JWT_ACCESS_SECRET`.
- **Concurrency**: stop completion and failure run in a transaction with a route-version check. Repeating "delivered" is idempotent (`alreadyDone`). Order changes made by the store update the route and tell the driver.

## Accepted risks / known limits

1. **initData replay window of 1 hour.** A leaked initData string could be exchanged for a session within that hour. Mitigations: it only works for an active, linked driver; the session is re-checked on every request; and unlinking revokes it immediately. (The plan said 5 minutes; the window was raised because the Mini App can stay open for a long time.)
2. **One-time Telegram locations cannot be proven to be the phone's real position.** A driver could send a pinned location. Forwarded and venue locations are refused, but this is a trust-the-staff limit.
3. **The OSRM public demo server** is fair-use (about 1 request/second), with no SLA. It receives coordinates only. `ROUTING_PROVIDER=none` turns it off.
4. **Notifier retries are held in memory.** A server restart drops a pending Telegram card edit. The route data itself is always saved first.
5. **WebSockets through the production proxy are unverified.** If they fail, the pages fall back to polling (15 s for the driver, 20 s for the admin).
6. `signInitData` (used to build test initData) is exported from `utils/telegramInitData.js`. It needs the bot token to produce anything valid, so it is not exploitable. It is kept next to `verifyInitData` so the two stay in step.
7. The shop-owner alert includes the driver's free-text failure note. It goes only to `TELEGRAM_CHAT_ID`, the store's own chat.

## Not tested here

- Real Telegram (webhook delivery, Mini App inside the Telegram client, live location from a phone).
- Real OSRM traffic. The provider is tested with a fake `fetch`.
- The production proxy (Cloudflare Pages Functions or Vercel) with WebSocket upgrade.
