# Delivery routes (Telegram)

The store groups packed orders into a **route** and assigns it to a **delivery person**, who works it from Telegram. Stops are put in a good order, and the route re-plans itself as deliveries happen. The admin follows progress live.

- **Delivery people need no website account.** They use the shop's existing Telegram bot (the same `TELEGRAM_BOT_TOKEN` that sends new-order alerts), via the chat and a small **Mini App** page (`/driver`) that opens inside Telegram.
- **Everything is free.** Routing uses the public OSRM demo server, or no routing at all. No paid map, SMS or WhatsApp service is used.
- **The feature switches off cleanly.** Without the Telegram settings, the bot and webhook are off (the webhook answers 404). Without routing, routes keep the order the admin picked.

Related documents:
- [DELIVERY_ROUTES_PHASE0_PLAN.md](DELIVERY_ROUTES_PHASE0_PLAN.md): the original plan and decisions.
- [DELIVERY_ROUTES_SECURITY_REVIEW.md](DELIVERY_ROUTES_SECURITY_REVIEW.md): the security review and accepted risks.

---

## 1. One-time setup (shop owner)

1. **Bot.** Reuse the existing alert bot. If there is none yet, create one with **@BotFather** (`/newbot`).
   - If you also want new-order alerts, get `TELEGRAM_CHAT_ID` with `getUpdates` **now**, before step 4 (see [DEPLOYMENT.md §3](DEPLOYMENT.md)). Once a webhook is set, `getUpdates` stops working.
2. **Store location.** In **Admin → Store settings**, set the store's location on the map. Routes start from here; without it, planning is refused with "Set the store location in Settings".
3. **API environment (Render).** Set these variables, then redeploy:

   | Variable | Value |
   |---|---|
   | `TELEGRAM_BOT_TOKEN` | Token from @BotFather (already set if alerts are on) |
   | `TELEGRAM_WEBHOOK_SECRET` | 32–256 random letters, digits, `_` or `-` (for example `openssl rand -hex 32`) |
   | `TELEGRAM_BOT_USERNAME` | The bot's username, **without** `@`. Needed for driver link codes |
   | `DRIVER_APP_URL` | `https://<your-site>/driver` (must be https) |
   | `DRIVER_SESSION_SECRET` | 32+ random characters, **different** from `JWT_ACCESS_SECRET`. Recommended; if empty, a key derived from `JWT_ACCESS_SECRET` is used |
   | `ROUTING_PROVIDER` | `osrm` (default) or `none` |
   | `OSRM_BASE_URL` | Optional. Leave empty for the public demo server, or point to your own OSRM later |
   | `ROUTING_TIMEOUT_MS` | Optional, default `8000` |

   In production the API **refuses to start** if the webhook secret, `DRIVER_APP_URL` or `DRIVER_SESSION_SECRET` is set but invalid.

   At start, the API log shows `[driver-bot] on` and `[routing] OSRM road routing on …`, or the reason a feature is off. The token and secrets are never printed.
4. **Register the webhook.** Run once from your computer, with the same `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` as the deployed API:

   ```powershell
   npm run telegram:webhook -w server -- https://manshu-kirana-api.onrender.com
   ```

   - This points Telegram at `/api/v1/telegram/webhook` **on the API host directly**, not through the storefront proxy.
   - It also sets the bot's `/route`, `/location` and `/help` commands, and prints `Webhook set: … (pending updates: 0)`.
   - Run it again after changing the secret or the API address.
5. **Add delivery people.** In **Admin → Delivery routes → Delivery people**:
   - Add each person (name, optional mobile).
   - Press **Telegram link** and send the one-time link to that person. When they open it in Telegram and press **Start**, their account is linked.
   - A link works **once**, for **30 minutes**. Press **New Telegram link** if it expires.

No other @BotFather setup is needed for the Mini App: it opens from the buttons the bot sends.

---

## 2. Daily use (admin)

**Admin → Delivery routes** has three tabs.

### Plan a route
- **Which orders are listed:** home-delivery orders that are **Packed** or **Out for Delivery**, are not already on a route, and whose address has a map location. They can be filtered by delivery date.
- **Steps:**
  1. Tick up to **25** orders.
  2. Pick a delivery person and an objective:
     - **Fastest**: least time.
     - **Shortest**: least km.
     - **Cheapest**: fuel per km + time per hour, using the rates from Settings.
  3. Press **Preview** to see the stop order, distance and time on the map.
  4. Press **Create & assign**. Orders that were *Packed* become *Out for Delivery* when the driver starts.
- **Stops with no road route** (OSRM found none) are put last and marked "no road route found".
- **Orders that failed delivery earlier** show the last reason, so you can decide whether to send them again.

### Routes
- **Route list:** active, completed and cancelled routes, showing progress (delivered, failed, left).
- **Route detail:**
  - Map, stops, cash to collect (COD), and the driver's last location with its age.
  - **Recalculate** re-plans the remaining stops from the driver's current location. If that location is older than the location-age setting, it waits for a fresh one.
  - **Cancel route** releases the stops not yet delivered back to planning.
- **Live updates:** the page refreshes on its own when the route changes (realtime, with polling as a fallback).

### Delivery people
- Add someone, get a Telegram link, unlink, deactivate or activate.
- Unlinking or deactivating ends that person's Mini App access immediately.
- Someone with an active route can't be deactivated until the route is finished or cancelled.

### Changes made from the Orders page
If the store **cancels** or **delivers** an order that is on a route, the route updates, re-plans if needed, and the driver gets a Telegram message.

### Settings
Under **Admin → Store settings → Delivery routes**:
- Default route goal.
- Fuel cost per km and delivery person cost per hour (₹; stored as whole paise).
- After how many minutes the driver's location counts as old (default 10).

### Shop-owner alerts
If `TELEGRAM_CHAT_ID` is set, the owner's chat also gets:
- A message for every **failed delivery**: order, reason, note and driver.
- A summary when a **route finishes**.

---

## 3. Delivery person flow (Telegram)

1. **New route.** The bot sends a route card listing the stops, with **Start delivery**, **Open live map** (launches the Mini App) and **Send location** buttons.
2. **Start.** Packed orders become *Out for Delivery*. The card then shows the **next stop**:
   - Customer, address, phone and cash to collect.
   - **Navigate (Google Maps)**. The Mini App also has a **Call** button.
   - **Delivered** and **Not delivered** buttons.
3. **Delivered.** The order is marked delivered; a COD order is also marked paid, with the cash recorded.
4. **Not delivered.**
   - Pick a reason: customer unreachable, not home, address not found, refused, payment issue, vehicle problem, or other.
   - Optionally type a short note within 10 minutes of choosing the reason.
   - The order goes back to the planner, and the owner is told.
5. **Location.** The driver shares their location with **/location**, or with "Share my location" in the Mini App.
   - A Telegram **live location** (up to 8 hours) keeps the route up to date while driving.
   - Forwarded locations and venue/place locations are refused.
6. **Re-planning.** After each stop, the rest of the route is re-planned from the driver's fresh location. The same Telegram card is **edited in place**, so the driver doesn't get a stream of new messages.
7. **Finish.** When the last stop is done, the route completes and the driver's stored location is cleared.

Commands:
- `/route`: show the current route.
- `/location`: share location.
- `/help`: help.

The bot replies in Hindi or English, following the driver's Telegram language (Hindi by default). The Mini App has both languages.

The Mini App works **only when opened from Telegram**. Opened in a normal browser, it just asks the person to open it from the bot.

---

## 4. How it works (for developers)

| Part | Where |
|---|---|
| Models | `server/src/models/DeliveryPerson.js`, `DeliveryRoute.js`; `Order.deliveryRoute`, `Order.lastDeliveryFailure`; `StoreSettings.routing` |
| Route logic (create, start, deliver, fail, recalculate, cancel, locations) | `server/src/services/deliveryRoute.service.js`; order status changes go through the shared `orderLifecycle.js` |
| Optimiser | `services/routing/routeOptimizer.js`: exact (Held–Karp) up to 10 stops; above that, nearest-neighbour + 2-opt + Or-opt. Open path from the store or the driver's location |
| Distances | `services/routing/osrmProvider.js` (OSRM `table`, ≤ 26 points, queued at about 1 request/s, one retry) and `planner.js` |
| Telegram | `services/telegram/botApi.js` (transport), `driverBot.service.js` (updates and buttons), `driverMessages.js` (Hindi/English texts), `controllers/telegramWebhook.controller.js` |
| Mini App sign-in | `utils/telegramInitData.js` (initData HMAC), `services/driverSession.service.js` (30-minute driver token) |
| Notifications and sync | `services/routeNotifier.service.js`: edits the driver's card (debounced 1.5 s, one retry after 30 s), sends store-change notices and owner alerts, and emits `route:update` |
| Realtime | `realtime/index.js` (rooms `admin`, `driver:<id>`), `realtime/ticket.js` (driver tickets) |
| Client | `client/src/features/driver/*` (Mini App at `/driver`), `client/src/features/admin/DeliveryRoutesPage.jsx` + `routes/*`, `client/src/realtime/routeUpdates.js` |

**Route versions.**
- Every change raises `routeVersion`.
- The Mini App asks `GET /driver/route?since=<version>` and gets `{ unchanged: true }` when nothing has changed.
- Socket events carry only `{ id, routeId, version, status, kind, reason }`; pages then re-fetch through their authenticated APIs.

**Concurrency.** Delivering or failing a stop runs in a MongoDB transaction. Repeating "delivered" is harmless (`alreadyDone`). A re-plan is only saved if the route version hasn't moved on in the meantime.

### API (`/api/v1`)

Admin (cookie session, admin role; writes need the site `Origin`):

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/delivery-persons` | List delivery people |
| POST | `/admin/delivery-persons` | Add one `{ name, phone? }` |
| PATCH | `/admin/delivery-persons/:id` | `{ name?, phone?, active?, unlinkTelegram? }` |
| POST | `/admin/delivery-persons/:id/link-code` | One-time `t.me` link (409 `TELEGRAM_NOT_CONFIGURED` without a bot username) |
| GET | `/admin/routes/eligible-orders?date=` | Orders that can be planned |
| POST | `/admin/routes/preview` | `{ orderIds, objective }` → planned order and totals, nothing saved |
| GET / POST | `/admin/routes` | List (`status`, `page`, `limit`) / create `{ orderIds, deliveryPersonId, objective }` |
| GET | `/admin/routes/:id` | Route detail |
| POST | `/admin/routes/:id/recalculate` · `/cancel` | Re-plan / cancel |

Driver (Bearer driver token from `POST /driver/session { initData }`):

| Method | Path | Purpose |
|---|---|---|
| POST | `/driver/session` · `/driver/session/refresh` | Sign in with Telegram initData / renew (tokens last 30 minutes) |
| GET | `/driver/route?since=` | Own active route |
| POST | `/driver/route/start` | Start |
| POST | `/driver/stops/:stopId/deliver` · `/fail { reason, note? }` | Finish a stop |
| POST | `/driver/location { lat, lng, accuracyMeters? }` | Share location |
| POST | `/driver/realtime-ticket` | 60-second ticket for the live socket |

Telegram:
- `POST /telegram/webhook` (secret header).
- Rate limit 300/min.
- De-duplicated by `update_id`.

### Tests

All tests use an in-memory database with fake Telegram and fake OSRM, so no real messages are sent.

| Suite | Count | Covers |
|---|---|---|
| Server: `deliveryRoutes.test.js` | 19 | Route lifecycle |
| Server: `driverBot.test.js` | 11 | Bot |
| Server: `routeOptimizer.test.js` | 14 | Optimiser |
| Server: `routePlanning.test.js` | 4 | Planning |
| Server: `driverApp.test.js` | 5 | Mini App API |
| Server: `routeNotifier.test.js` | 8 | Notifications |
| Client | — | `routeState`, `routeAdmin`, `routeUpdates` and driver-locale tests |
| E2E: `e2e/phase7.routes.spec.js` | — | Access control, admin page, driver page outside Telegram |

To run E2E safely, start the API yourself with `MONGODB_URI=` (in-memory database) and the Telegram, Razorpay and Cloudinary variables blank, so Playwright reuses that server. Otherwise it would start the API from `server/.env`.

---

## 5. Troubleshooting

| Symptom | Check |
|---|---|
| "Telegram is not set up on the server yet" when getting a link | `TELEGRAM_BOT_USERNAME` is empty on the API |
| Driver opens the link but nothing happens | Is the webhook registered (step 4)? Has the link expired (30 minutes) or already been used? Is that Telegram account already linked to another delivery person? |
| Bot doesn't answer at all | Run `getWebhookInfo` (the script prints it). A wrong `TELEGRAM_WEBHOOK_SECRET` makes the API answer 401. Render Free sleeps when idle, so the first message can take about a minute |
| Mini App says "open from the bot" inside Telegram | `DRIVER_APP_URL` must be the site's `/driver` page over https, and the driver must open it from the bot's button |
| Route keeps the admin's order / no km or time shown | `ROUTING_PROVIDER=none`, or OSRM didn't answer (see `lastOptimizationError` on the route; try **Recalculate** later) |
| "Driver location is old" and no re-plan | The driver needs to share a fresh location (`/location`). The age limit is set in Store settings → Delivery routes |
| New-order alerts stopped after setup | Unrelated to the webhook: alerts are sent, not received. Check `TELEGRAM_CHAT_ID`. Get the chat id *before* registering the webhook |

## 6. Known limits

- The **OSRM public demo server** has no uptime promise and asks for about 1 request per second. For heavy use, run your own OSRM and set `OSRM_BASE_URL`.
- A pending **Telegram card edit** is lost if the API restarts. The route itself is always saved, and the driver can press `/route`.
- **WebSocket through the storefront proxy** is unverified in production. If it doesn't connect, pages fall back to polling (driver 15 s, admin 20 s).
- **One-time Telegram locations** can't be proven to be the phone's real position.
- Not yet tried with real Telegram, real OSRM or the production proxy. Do a small trial (one route, one driver) before relying on it.
