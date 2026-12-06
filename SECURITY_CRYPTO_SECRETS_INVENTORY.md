# Cryptography and secret-handling inventory (names only, 2026-12-06)

No secret values were read, printed or copied for this inventory. `server/.env` exists locally and is git-ignored; its contents were not displayed.

## Secrets / credentials (environment variable names)
| Name | Used by | Required in production | Notes |
|---|---|---|---|
| `MONGODB_URI` (+ `MONGODB_DB_NAME`) | `config/env.js`, `db`, scripts (`backup.js`, `catalogue-update…`) | Yes | Local `.env` points at the production cluster (M-2); `backup.js` passes it in argv (L-6) |
| `JWT_ACCESS_SECRET` | `middleware/auth.js`, `auth.service.js`, `realtime/ticket.js` (fallback) | Yes, ≥ 32 chars, ≠ refresh secret (`env.js` guard) | HS256 |
| `JWT_REFRESH_SECRET` | `auth.service.js` | Yes | HS256 |
| `REALTIME_TICKET_SECRET` | `realtime/ticket.js` | Optional (falls back to access secret) | HS256 pinned, `aud` set |
| `PROXY_SHARED_SECRET` | `middleware/proxyTrust.js`, Cloudflare function | Optional | Use on Vercel unclear (I-3) |
| `RAZORPAY_KEY_ID` | payment adapter, `/payments/config` | For online payments | Public identifier |
| `RAZORPAY_KEY_SECRET` | payment adapter (HTTP Basic, HMAC verify) | For online payments | |
| `RAZORPAY_WEBHOOK_SECRET` | webhook HMAC | For webhooks | |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | upload service, seed image scripts | For uploads | Signed uploads |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | `shopAlert.service.js` | Optional | Sends customer PII to Telegram (I-1) |
| `WHATSAPP_ENABLED`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp service | Optional, disabled by default | |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` | `scripts/create-admin.js` | One-off | Password from env only, min 12 chars |
| `DEV_ADMIN_EMAIL`, `DEV_ADMIN_PASSWORD`, `DEV_LOG_RESET_LINKS`, `AUTO_SEED` | development only | Must be absent | Rejected in production by `env.js` |
| `VITE_SOCKET_URL` (client) | browser | Not secret | |

Storage: `render.yaml` declares secrets with `sync: false` / `generateValue: true`; only `.env.example` files are tracked; `.gitignore` covers `.env*`. Git history scan found no real secrets (one fake fixture).

## Cryptographic primitives
| Use | Algorithm / library | Location | Assessment |
|---|---|---|---|
| Password hashing | bcrypt, cost 12 (`bcryptjs`) | `models/User.js`, `auth.service.js` | OK |
| Access / refresh tokens | JWT HS256 (`jsonwebtoken` 9), 15 min / 7 days | `auth.service.js`, `middleware/auth.js` | Algorithm/audience not pinned (L-1); no rotation (M-3) |
| Realtime ticket | JWT HS256, `algorithms` + `audience` pinned, 60 s, single-use `jti` (in memory) | `realtime/ticket.js` | OK (per-process, I-5) |
| Password-reset token | `crypto.randomBytes(32)`, stored as SHA-256, 15 min, single-use | `auth.service.js`, `adminCustomers.service.js` | OK; token in URL logs (L-4) |
| Razorpay payment signature | HMAC-SHA256, `crypto.timingSafeEqual` | `payment.service.js:80-93` | OK |
| Razorpay webhook | HMAC-SHA256 over raw body, timing-safe | `payment.service.js`, `app.js:47-50` | OK |
| Proxy secret | string compare of `X-Proxy-Secret` | `middleware/proxyTrust.js` | Result (`trustedClientIp`) unused (H-2) |
| Cloudinary upload signature | SHA-1 (provider default) | upload service | Provider protocol (I-4) |
| Idempotency keys / IDs | `crypto.randomUUID` / Mongo ObjectId | orders, payments | OK |
| Transport | HTTPS via Vercel/Render; `Secure` cookies in production; Atlas TLS (`mongodb+srv`) | config | Owner to confirm HSTS on frontend (M-1) |

## Not present
No custom encryption of data at rest in the app (relies on Atlas encryption); backups unencrypted (L-6); no MFA secrets (L-5).
