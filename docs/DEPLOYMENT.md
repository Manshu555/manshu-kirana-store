# Manshu Kirana Store — Deployment Guide

This guide deploys the storefront on **Cloudflare Pages (free)**, the API on **Render Free Web Service** (pilot stage), and the database on **MongoDB Atlas M0 (free)**.

## 1. Deployment stages
1. **Development**: local Vite (`:5173`) + Express (`:5000`) + in-memory `MongoMemoryReplSet` (resets on restart).
2. **Pilot launch (free tier)**: Cloudflare Pages + Pages Function proxy + Render Free + MongoDB Atlas M0 + Cloudinary Free. Render Free sleeps after 15 minutes of inactivity (~30–60 s cold start). Only switch to `pilot` after signing the owner checklist in `docs/OPERATIONS.md` and recording acceptance via `POST /api/v1/admin/store/accept-launch`.
3. **Reliable production**: upgrade the API hosting (and optionally Atlas) to an always-on tier when approved.

## 2. Database (MongoDB Atlas M0)
1. Create an Atlas M0 cluster in Mumbai (`ap-south-1`).
2. Create a DB user with readWrite access to `manshu_kirana`.
3. Verify ACID transactions before going live:
   ```bash
   MONGODB_URI="mongodb+srv://..." npm run verify:atlas
   ```
4. Create the first admin (owner) account from your computer, with `MONGODB_URI` in `server/.env` pointing at
   Atlas. The script reads the email and password from environment variables only (it does not prompt). In
   PowerShell, from the repo root — the password is typed hidden and kept out of command history:
   ```powershell
   $env:ADMIN_EMAIL = "owner@example.com"
   $p = Read-Host "Admin password" -AsSecureString; $env:ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p))
   npm run create-admin -w server
   Remove-Item Env:ADMIN_PASSWORD, Env:ADMIN_EMAIL
   ```
   Password: 12+ characters with letters and numbers. Add `-- --promote` to make an existing customer account the
   admin, or `-- --reset-password` to replace a forgotten admin password. Then sign in at `/login` and open `/admin`.

## 3. API (Render Free Web Service)
Use `render.yaml` at the repo root (`npm ci`, start `npm start -w server`, health check `/api/v1/health`).
Set required environment variables:
- `NODE_ENV=production`
- `MONGODB_URI`, `MONGODB_DB_NAME=manshu_kirana`
- `CLIENT_ORIGIN=https://<your-site>.pages.dev`
- `JWT_ACCESS_SECRET` (32+ chars), `JWT_REFRESH_SECRET` (different 32+ chars)
- `REALTIME_TICKET_SECRET` (32+ chars)
- `PROXY_SHARED_SECRET` (shared with Cloudflare Pages Function)
- Optional: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- Optional: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (point Razorpay webhook directly to `https://<render-app>.onrender.com/api/v1/payments/webhook`, NOT via Cloudflare proxy, so raw body bytes stay untouched)
- Keep `WHATSAPP_ENABLED=false` unless paid WhatsApp Cloud API templates are approved.
- Optional (free): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` — the shop owner gets a Telegram message for every new
  COD order and every paid online order (one per order). Setup: in Telegram, message **@BotFather**, send
  `/newbot` and copy the token; send your new bot any message; open
  `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy the number in `"chat":{"id": ...}`. To alert a group
  instead, add the bot to the group, post a message there and use that chat id (it starts with `-`). The API log
  shows `[shop-alert] Telegram new-order alerts on` at start when both are set.
- Optional (free): **delivery routes** for delivery people on Telegram — `TELEGRAM_WEBHOOK_SECRET` (32+ random
  letters/digits/`_`/`-`), `TELEGRAM_BOT_USERNAME` (without `@`), `DRIVER_APP_URL=https://<your-site>/driver`,
  `DRIVER_SESSION_SECRET` (32+ chars, different from `JWT_ACCESS_SECRET`), `ROUTING_PROVIDER=osrm` (or `none`).
  Get `TELEGRAM_CHAT_ID` with `getUpdates` **before** registering the webhook (Telegram allows only one of the two),
  then after deploying run once: `npm run telegram:webhook -w server -- https://<render-app>.onrender.com`.
  The webhook goes to the API host directly, not through the storefront proxy. Full steps:
  [DELIVERY_ROUTES.md](DELIVERY_ROUTES.md).

## 4. Storefront (Cloudflare Pages)
- Build command: `npm ci && npm run build`
- Build output directory: `client/dist`
- Functions directory: `client/functions` (`functions/api/[[path]].js` proxies `/api/*` same-origin so auth cookies stay first-party)
- Pages environment variables (Secrets):
  - `API_ORIGIN=https://<render-app>.onrender.com`
  - `PROXY_SHARED_SECRET=<same secret as Render>`
- Pages build-time public variables:
  - `VITE_SOCKET_URL=https://<render-app>.onrender.com`

## 5. Backups
Run regularly from a trusted machine:
```bash
MONGODB_URI="mongodb+srv://..." npm run backup
```
Restore instructions are printed by the backup script. Never commit backup archives to Git.
