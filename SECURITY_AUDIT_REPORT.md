# Manshu Kirana Store — Security Audit Report (read-only)

**Date:** 2026-12-06 · **Auditor:** Claude (AI coding agent), following `manshu-kirana-security-kit/SECURITY_POLICY.md` and its `.claude/skills/*`
**Mode:** READ-ONLY. No application file was edited, no fix applied, nothing committed, pushed or deployed. No production database, production endpoint, payment, refund or cloud console was accessed.

> This report is an evidence-based code review, not a penetration test or certification. "No finding" in an area means nothing was found in the code reviewed, not that the area is proven secure.

---

## 1. Executive summary

The codebase has a solid security baseline for a small shop: every `/admin` route is protected server-side, customer data lookups are scoped to the signed-in user, request bodies are validated with strict schemas, Razorpay signatures are verified over the raw body with constant-time comparison, payment amounts come from the server, passwords use bcrypt (cost 12) and reset tokens are random, hashed and short-lived.

Two issues deserve prompt attention:

| # | Severity | Title |
|---|---|---|
| H-1 | **High** | Stored XSS in the admin packing slip runs customer-supplied text in the admin's session |
| H-2 | **High** | Rate limits are keyed on the proxy's IP, so one client can lock every customer out of login (and site-wide limits are shared) |

Then a group of Medium items (no security headers/CSP on the storefront host, test runs that use real provider keys from `server/.env`, refresh tokens not revoked on normal logout, `authorized` payments treated as paid) and Low/Informational hardening.

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 2 |
| Medium | 4 |
| Low | 7 |
| Informational | 8 |

---

## 2. Scope, method and exclusions

**Baseline (verified):** repo root `D:\Github\Manshu Kirana store`, branch `main`, HEAD `6db1d0e`, working tree clean except the untracked `manshu-kirana-security-kit/`. Node v22.18.0, npm 10.9.3, npm workspaces (`shared`, `client`, `server`), single `package-lock.json`. No CI workflows (`.github/` absent).

**Architecture (verified from code, not docs):**
- Client: React 19 + Vite 8 + Tailwind 4 + Redux Toolkit, i18next, axios with `baseURL: '/api/v1'`, `withCredentials: true` (`client/src/api/client.js`). Leaflet/OpenStreetMap map (new).
- API: Express 5 + Mongoose 9, helmet, cors, express-rate-limit, multer, zod, Socket.IO 4.8 (`server/src/app.js`, `server/src/realtime/`).
- Auth: JWT (HS256 via `jsonwebtoken` 9) in httpOnly cookies `mks_access` (15 min) / `mks_refresh` (7 d, path `/api/v1/auth`), `SameSite=Lax`, `Secure` in production; per-user `refreshTokenVersion` for revocation.
- DB: MongoDB (Atlas in production; in-memory replica set in dev/tests). Multi-document transactions for orders/inventory/payments.
- Payments: Razorpay via a small REST adapter (no SDK), HMAC-SHA256 checks, webhook with raw body + `WebhookEvent` idempotency.
- Uploads: admin-only, multer memory storage, 5 MB, MIME allow-list + magic-byte check, signed Cloudinary upload.
- Messaging: WhatsApp Cloud API code present but disabled by default; Telegram shop alerts (optional).
- Hosting: `render.yaml` for the API. Repo contains a **Cloudflare Pages** proxy function (`client/functions/api/[[path]].js`) **and** a `client/vercel.json`; the live frontend is on **Vercel** (from the session history). How `/api/*` reaches Render on Vercel is **not evident from the repo** (see §6).

**Method:** manual source review guided by the kit skills (authn/authz, crypto, API, DB, payments, uploads, frontend/deployment, secrets/supply chain), route inventory generated from source, existing tests, `npm audit` (report-only), a redacted git-history pattern scan.

**Not done (and why):** no dynamic testing against production or any deployed URL (policy); no Semgrep/Gitleaks/OSV-Scanner (not installed; policy forbids installing tools for the audit); no review of Render/Vercel/Atlas/Razorpay/Cloudinary dashboards (cloud access not authorized); no load/brute-force tests.

---

## 3. Threat model and trust boundaries

| Boundary | Untrusted side | Main assets / risks |
|---|---|---|
| Browser ⇄ Frontend host (Vercel) | Any visitor | XSS, clickjacking, missing headers |
| Frontend host / proxy ⇄ API (Render) | Proxy-forwarded requests, spoofable headers | Client IP attribution, rate limiting, CSRF |
| API ⇄ MongoDB Atlas | — | PII (names, phones, addresses, GPS pins), orders, password hashes |
| API ⇄ Razorpay | Webhooks from internet, browser callbacks | Payment state, amounts, refunds |
| API ⇄ Cloudinary | Admin uploads | Malicious files, storage abuse |
| API ⇄ Telegram / WhatsApp | — | PII sent to third parties |
| Browser ⇄ OpenStreetMap (tiles, Nominatim) | — | Customer location/search text sent to a third party |
| Customer ⇄ Admin data paths | **Customer-controlled text rendered in admin UI** | Stored XSS into the most privileged session (H-1) |
| Developer machine | `server/.env` holding real credentials | Accidental real API calls, credential exposure |

Actors: guest, customer, wholesale customer (approved by admin), admin (single role, no staff tiers), Razorpay (webhook), operators running scripts.

---

## 4. Findings

Severity reflects exploitability × business impact for this shop. Confidence: High = confirmed in code; Medium = depends on deployment facts not visible in the repo.

### H-1 — Stored XSS in admin packing slip (High · confidence High)
- **Component:** `client/src/features/admin/PackingPage.jsx:78-104` (`printSlip`).
- **Evidence:** the slip is built as an HTML string and assigned to `doc.body.innerHTML` (line 90) with unescaped values: `order.customer.name`, `order.customer.phone` (line 93), `shippingAddress.line1`, `city`, `pincode` (line 94), item names, slot label. Server-side `cleanText` (`server/src/utils/textSanitize.js`) only normalises Unicode/whitespace; it does not strip `<`/`>`. The window is opened with `window.open('', '_blank')` — an `about:blank` document that inherits the admin page's origin.
- **Preconditions:** attacker registers a customer account (free), saves an address whose name/line 1 contains e.g. an `<img src=x onerror=…>` payload (name ≤ 60 chars, line 1 ≤ 160 chars — enough for a loader), places any COD or pickup order. An admin clicks "Print slip" (routine workflow).
- **Impact:** script runs as the admin on the storefront origin and can call every `/api/v1/admin/*` endpoint with the admin's cookies: change prices/settings, mark orders paid, export customer PII, generate password-reset links for customers (account takeover), pause the store.
- **Remediation:** build the slip with DOM APIs (`textContent`) or a strict HTML-escape helper for every interpolated value; keep `noopener` semantics; add a CSP on the frontend host (M-1) as defence-in-depth.
- **Regression test:** render `printSlip` (or the extracted builder) with `name = '<img src=x onerror=alert(1)>'` and assert no `img` element is created and the text appears literally.
- **Residual risk:** low after escaping; other admin views use React (auto-escaped).
- **ASVS 5.0.0:** V1 Encoding and Sanitization; V3 Web Frontend Security.

### H-2 — Rate limits keyed on the proxy IP; `trustedClientIp` never used (High · confidence Medium)
- **Component:** `server/src/app.js:62-70` (global `/api` limiter, 600 req/15 min in production); `server/src/routes/auth.routes.js:11-17` (`authLimiter`, **10 per 15 min** in production on register/login/forgot/reset); other IP-keyed limiters (`routes/index.js` line-quote, `phase5.routes.js` ticket). `server/src/middleware/proxyTrust.js:15-24` computes `req.trustedClientIp`, but no limiter uses it, and Express `trust proxy` is not set.
- **Evidence:** express-rate-limit's default key is `req.ip`. Without `trust proxy`, behind Render's load balancer (and behind the Vercel/Cloudflare proxy) `req.ip` is the proxy's address, so all customers share one bucket.
- **Preconditions:** production deployment behind a proxy (true for Render). Anyone can send 10 bad logins.
- **Impact:** availability — 10 failed attempts by anyone block login, registration and password reset for **all** customers for 15 minutes; ordinary traffic from a handful of shoppers can exhaust the shared 600-request site-wide budget, returning 429 to everyone. Per-client brute-force limiting is effectively absent (per-account lockout still applies).
- **Remediation:** configure `app.set('trust proxy', <exact hop count or Render's documented setting>)` and/or a `keyGenerator` that uses `req.trustedClientIp` (only when the proxy secret is verified); key auth limits by IP **and** by target email; keep per-account lockout.
- **Regression test:** with `trust proxy` configured, two different `X-Forwarded-For` client IPs get independent buckets; spoofed headers without the trusted hop are ignored.
- **Needs owner verification:** Render's proxy hop count and how the Vercel frontend forwards `/api`.
- **ASVS 5.0.0:** V2 Validation and Business Logic (anti-automation); V13 Configuration.

### M-1 — No security headers / CSP on the storefront host (Medium · confidence High)
- **Component:** `client/vercel.json` (only a rewrite; no `headers`), Cloudflare function sets only `Cache-Control`. Helmet's CSP in `server/src/app.js:20-33` applies to **API responses only**, not to the HTML/JS served by Vercel.
- **Impact:** no CSP to contain XSS (amplifies H-1), no `frame-ancestors`/`X-Frame-Options` → admin pages can be framed (clickjacking), no HSTS/`nosniff`/`Referrer-Policy` set by the app on the frontend.
- **Remediation:** add `headers` to `vercel.json` (CSP allowing self, Razorpay checkout, Cloudinary/OSM images and tiles, Nominatim for `connect-src`; `frame-ancestors 'none'`; `X-Content-Type-Options: nosniff`; `Referrer-Policy: strict-origin-when-cross-origin`; HSTS). Roll out CSP in report-only first.
- **Regression test:** a build-time test that parses `vercel.json` and asserts the header set; manual check on a preview deployment.
- **ASVS 5.0.0:** V3 Web Frontend Security; V13 Configuration.

### M-2 — Local test runs use real provider credentials from `server/.env` (Medium · confidence High)
- **Component:** `server/src/config/env.js:4` (`dotenv.config()`), `server/vitest.config.js:6` overrides only `NODE_ENV` and `MONGODB_URI`.
- **Evidence:** with the current local `.env`, 3 tests fail (`phase4.payments`, `phase6.ordersAndPacking`, `phase6.products`) because real Razorpay/Cloudinary keys are present; with those variables blanked, all 267 server tests pass (see §7). Tests that expect "unconfigured" behaviour may instead reach the real Razorpay/Cloudinary APIs with live credentials. The same `.env` contains the production `MONGODB_URI` (value not read).
- **Impact:** unintended real API calls (possible real uploads/orders/refund attempts in test mode or live mode), credential exposure on developer machines, confusing failures.
- **Remediation:** in `vitest.config.js` blank every external credential (`RAZORPAY_*`, `CLOUDINARY_*`, `TELEGRAM_*`, `WHATSAPP_*`) or skip `dotenv` when `NODE_ENV=test`; keep production credentials out of local `.env` (use a separate, least-privilege dev account).
- **Regression test:** a test asserting that under vitest `env.RAZORPAY_KEY_ID === ''` and `env.CLOUDINARY_API_SECRET === ''`.
- **ASVS 5.0.0:** V13 Configuration; V15 Secure Coding and Architecture.

### M-3 — Normal logout does not revoke the refresh token; no rotation/reuse detection (Medium · confidence High)
- **Component:** `server/src/services/auth.service.js:101-117` (`refreshSession`), `:146-153` (`logoutSession` only bumps `refreshTokenVersion` when `allDevices` is true).
- **Impact:** a refresh cookie copied before logout (shared computer, malware, proxy logs) stays valid for 7 days; refreshing does not invalidate the previous token, so theft cannot be detected. Higher impact for admin accounts (no MFA, see L-5).
- **Remediation:** store a per-session refresh token ID (hashed) server-side, rotate on every refresh, revoke on logout, and treat reuse of an old token as compromise (revoke the session family). Plan cookie/session migration so existing sessions end gracefully.
- **Regression test:** after logout, the old refresh cookie returns 401; reusing a rotated refresh token revokes the session.
- **ASVS 5.0.0:** V7 Session Management.

### M-4 — Online payment marked paid when Razorpay status is `authorized` (Medium · confidence Medium)
- **Component:** `server/src/services/payment.service.js:396` (verify path accepts `captured` **or** `authorized`, then confirms the order).
- **Impact:** if automatic capture is off (or delayed) in the Razorpay account, an authorized-but-uncaptured payment can lapse and be released to the customer while the order is fulfilled as paid.
- **Preconditions:** Razorpay auto-capture disabled or capture fails. **Needs owner verification** in the Razorpay dashboard.
- **Remediation:** treat `authorized` as pending (wait for `payment.captured` webhook) or capture server-side before confirming; currency is not checked (always INR today) — assert `currency === 'INR'` too.
- **Regression test:** mocked gateway returning `authorized` leaves the order unpaid until a captured event arrives.
- **ASVS 5.0.0:** V2 Validation and Business Logic.

### L-1 — Access-token verification does not pin algorithm, audience or token type (Low · High)
- `server/src/middleware/auth.js:16,35`, `server/src/services/auth.service.js:105,126,148` call `jwt.verify(token, secret)` without `algorithms`, `issuer`/`audience`, and `protect` does not check `payload.type === 'access'`. jsonwebtoken 9 rejects `none` for symmetric keys and production requires distinct access/refresh secrets (`env.js:77`), so exploitation is not known — defence-in-depth only. The realtime ticket (`realtime/ticket.js`) already does this correctly.
- Fix: `algorithms: ['HS256']`, `audience`/`issuer`, check `type`. Test: tokens with wrong type/audience/alg are rejected. ASVS: V9 Self-contained Tokens.

### L-2 — Account enumeration and lockout abuse (Low · High)
- `auth.service.js:69-75` returns `ACCOUNT_LOCKED` (429) only for existing accounts; registration returns `EMAIL_TAKEN`; unknown emails skip bcrypt (timing difference). Five wrong passwords lock any known account for 15 minutes (`:8, :81`).
- Fix: generic lock message, dummy bcrypt compare for unknown users, IP+account throttling instead of hard lockout. ASVS: V6 Authentication.

### L-3 — CSRF check allows requests with no `Origin` (Low · Medium)
- `server/src/middleware/auth.js:54-60` passes when `Origin` is absent; protection relies on `SameSite=Lax` cookies (`auth.service.js:25`). Modern browsers send `Origin` on cross-site POST, so risk is low. Fix: for cookie-authenticated mutations, also accept `Sec-Fetch-Site: same-origin|same-site` and reject when both are missing. ASVS: V3 Web Frontend Security; V4 API and Web Service.

### L-4 — Password-reset token appears in request logs (Low · High)
- Token is in the URL path `POST /api/v1/auth/reset-password/:token`; production uses `morgan('combined')` (`app.js:58`), which logs the URL; the error logger also logs `req.originalUrl` (`middleware/error.js:55`). Tokens are single-use and expire in 15 minutes, which limits impact. Fix: move the token to the request body, or redact the path in logs. ASVS: V16 Security Logging and Error Handling.

### L-5 — Admin accounts have no MFA; customer passwords minimum 8 with no breached-password check (Low · High)
- Single `admin` role with full power (`models/User.js:53`), no second factor. Fix: TOTP for admins; consider a breached-password list. ASVS: V6 Authentication.

### L-6 — Backup script exposes DB URI on the command line and writes unencrypted PII archives (Low · High)
- `server/src/scripts/backup.js:23` passes `--uri=<credentialed URI>` as an argument (visible in process lists); output `*.archive.gz` is unencrypted (contains names, phones, addresses, GPS pins). `backups/` is git-ignored. Fix: use a config file / environment for the URI, encrypt archives, document retention and restore tests. ASVS: V14 Data Protection.

### L-7 — Vulnerable dependencies (Low · High)
- `npm audit` (report-only): 10 advisories (3 high, 7 moderate). `ws@8.21.3` (high, GHSA-37g9-w4hg-h9qr) is pulled in by the **client's** `socket.io-client`; `ws` is a Node-only module and the browser uses native WebSocket, so it is not reachable in production. The server's `ws@8.23.1` is outside the affected range. `exceljs` chain (`uuid`, `glob`, `archiver*`, moderate) is used only in admin import/export; low reachability. npm's suggested fixes are semver-major downgrades — do **not** run `npm audit fix --force`. ASVS: V15 Secure Coding and Architecture.

### Informational
- **I-1 Privacy — third parties:** Telegram shop alerts send customer name, phone and address to Telegram (`services/shopAlert.service.js`); the new map sends customer search text and coordinates from the browser to OpenStreetMap Nominatim and loads tiles from OSM. Disclose in the privacy notice. (V14)
- **I-2 Password reset by email is not implemented in production:** `forgotPassword` only stores a token (`auth.service.js:155-171`); customers rely on admin-generated reset links (customer-only, 15 min, hashed — `adminCustomers.service.js:134-148`).
- **I-3 Deployment drift:** docs and the repo target Cloudflare Pages + Pages Function proxy (with `PROXY_SHARED_SECRET`), but the live frontend is on Vercel and `client/vercel.json` has no `/api` rewrite. How `/api` reaches Render, and whether `X-Proxy-Secret` is used at all, must be verified by the owner.
- **I-4 Cloudinary signatures use SHA-1** — this is Cloudinary's documented default; SHA-256 signing is an account option.
- **I-5 Realtime single-use ticket memory is per process** (`realtime/ticket.js`) — correct for one Render instance; needs a shared store if scaled out.
- **I-6 `/api/v1/health` reports DB connectivity** — acceptable; no versions or secrets exposed.
- **I-7 Credentials shared in chat earlier in this project:** a database password was pasted into a chat session. A local live-DB login on 2026-12-06 failed with "authentication failed", which suggests it was changed — owner should confirm rotation in Atlas.
- **I-8 Image URL fields accept any URL scheme** (`z.string().url()` in admin product schema) — admin-only and rendered as `<img src>` by React; low risk, but restricting to `https:` is cleaner.

---

## 5. Controls observed working (evidence)
- All `/api/v1/admin/*` routes behind `protect, adminOnly` at router level (`routes/admin.routes.js:147`); inventory admin sub-router likewise (`routes/phase5.routes.js`); every admin mutation has `checkOrigin` + write limiter keyed by user.
- Ownership: orders/payments filtered by `user` (`order.service.js:134-139`, `payment.service.js:109-114`); addresses via `user.addresses.id()`; carts by `user`.
- Registration forces `role: 'customer'`; `customerType` is only changed through the admin wholesale approval path.
- Input validation with zod (`.strict()` on most admin bodies); `sanitizeMongoKeys` strips `$`/`.` keys from bodies/params; sort keys allow-listed.
- Passwords: bcrypt cost 12; reset tokens 32 random bytes, SHA-256 at rest, 15-minute expiry, single use, bump `refreshTokenVersion`.
- Cookies httpOnly, `Secure` in production, `SameSite=Lax`, refresh cookie path-scoped.
- Production env guard: rejects missing/short/equal JWT secrets and dev-only flags (`config/env.js:53-81`).
- Razorpay: HMAC-SHA256 with `timingSafeEqual`, webhook over raw bytes registered before `express.json`, event-ID idempotency, amount from server and re-checked against the gateway, terminal states not regressed, late captures auto-refunded.
- Uploads: admin-only, 5 MB, MIME allow-list + magic bytes, no SVG, signed Cloudinary upload.
- Realtime: Origin allow-list, 60-second single-use tickets with pinned algorithm and audience, re-checked against the account.
- Geofence (new): distance recomputed server-side from the stored pin; client-sent distance ignored; coordinates validated.
- Secrets: `.env` git-ignored; `render.yaml` uses `sync:false`/`generateValue`; no real secrets found in the current tree or git history (pattern scan, §7).

---

## 6. Items needing human / cloud-owner verification
1. Render proxy topology and correct `trust proxy` value (H-2).
2. How the Vercel frontend reaches `/api` (rewrite in dashboard? different deployed `vercel.json`?) and whether `PROXY_SHARED_SECRET` is in use (I-3).
3. Razorpay auto-capture setting; webhook URL points directly at Render; webhook secret set (M-4).
4. Atlas: database user least privilege, IP access list, TLS, backups/retention; confirm the password previously pasted in chat was rotated (I-7).
5. Cloudinary: unsigned upload presets disabled; folder restrictions.
6. Render/Vercel environment variables: production values present, `DEV_*` and `DEV_LOG_RESET_LINKS` absent, Telegram/WhatsApp only if intended.
7. Who holds admin accounts; whether shared credentials exist.

---

## 7. Commands and tests run (exact)
| Command (cwd) | Purpose | Result |
|---|---|---|
| `git rev-parse --show-toplevel; git branch --show-current; git log --oneline -1; git status --short` (root) | Baseline | `main`, `6db1d0e`, only kit folder untracked |
| `node -v; npm -v` | Tooling | v22.18.0 / 10.9.3 |
| `cat server/vitest.config.js` | Confirm tests cannot reach Atlas | `MONGODB_URI: ''` forced → in-memory DB |
| Route inventory script (read-only Node regex over `server/src/routes/*.js`) | Authz inventory | see `SECURITY_ROUTE_AUTHZ_INVENTORY.md` |
| `npm audit --omit=dev --json` and `npm audit --json` (root) | Dependency advisories, report-only | 10 (3 high, 7 moderate); details L-7 |
| `npm ls ws --all` | Reachability | client `ws@8.21.3` (via socket.io-client), server `ws@8.23.1` |
| `git log --all -p -G "<secret patterns>"` + `git grep -nE …` (values redacted) | Secret scan | 1 hit: fake test fixture (`rzp_test_…` placeholders in `server/tests/phase5.phase4Integration.test.js`, commit `06a72ed`) — false positive |
| `which gitleaks semgrep osv-scanner` | Tool availability | none installed; not installed for the audit |
| `RAZORPAY_KEY_ID= RAZORPAY_KEY_SECRET= RAZORPAY_WEBHOOK_SECRET= CLOUDINARY_CLOUD_NAME= CLOUDINARY_API_KEY= CLOUDINARY_API_SECRET= TELEGRAM_BOT_TOKEN= TELEGRAM_CHAT_ID= MONGODB_URI= npx vitest run` (server) | Existing tests, external services blanked | **34 files, 267/267 passed** |
| `npx vitest run --root shared` | Shared tests | **35/35 passed** |
| `npx vitest run --root client` | Client tests | **34/34 passed** |

Earlier in the same session (before this audit), the server suite without blanking keys gave 264/267 with the 3 failures described in M-2.

No files were created or changed by the commands above; the only files written are these four report documents.

---

## 8. OWASP ASVS 5.0.0 mapping (chapter level)
Mapped to ASVS 5.0.0 chapter names only; individual requirement IDs were not verified against the standard text during this audit and are deliberately not cited.

| ASVS 5.0.0 chapter | Findings |
|---|---|
| V1 Encoding and Sanitization | H-1 |
| V2 Validation and Business Logic | H-2, M-4 |
| V3 Web Frontend Security | H-1, M-1, L-3 |
| V4 API and Web Service | L-3 |
| V6 Authentication | L-2, L-5 |
| V7 Session Management | M-3 |
| V9 Self-contained Tokens | L-1 |
| V13 Configuration | H-2, M-1, M-2, I-3 |
| V14 Data Protection | L-6, I-1 |
| V15 Secure Coding and Architecture | M-2, L-7 |
| V16 Security Logging and Error Handling | L-4 |

---

## 9. Limitations
- Static review plus existing tests; no dynamic exploitation, no production or preview environment testing.
- Cloud configurations (Render, Vercel, Atlas, Razorpay, Cloudinary, Telegram) not inspected.
- No SAST/secret scanner beyond the manual patterns listed; no SBOM.
- Severity for H-2 and M-4 depends on deployment facts listed in §6.

The remediation sequence is in `SECURITY_REMEDIATION_PLAN.md`. **No fixes have been started; waiting for explicit approval of a named phase.**
