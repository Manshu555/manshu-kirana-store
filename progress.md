# Manshu Kirana Store — Progress

Last updated: 5 December 2026
Plan followed: `docs/ARCHITECTURE.md` (Revision 3.1). Phase order: 1 → 2 → 1A → 2B → 3 → 4 → 5 → 6 → 7 → 7A → 8.

## Summary

| Phase | What it covers | Status |
|---|---|---|
| 1 | Project setup, design system, homepage | Done (`7e3397a`) |
| 2 | Catalogue, search, filters, product page | Done (`0cadbb3`) |
| 1A | Hindi/English, accessibility, shared quantity & price rules | Done (`ebb7277`) |
| 2B | Loose products (dal, rice, atta by weight), Hindi search, picture-first shopping | Done (`6455bdb`) |
| 3 | Login/register, preferences, server cart, wishlist, cart merge | Done (`a286c71`) |
| 4 | Addresses, delivery slots, orders, Razorpay payments — **backend done, customer screens missing** | Partly done (`d350bfb`) |
| 5 | Inventory engine, stock ledger, realtime stock, reviews | Done (`06a72ed`) |
| — | Build fix (`@mks/shared` dependency) and Vercel route fix | Done (`152e521`, `49159b7`) |
| 6 | Admin dashboard | **In progress** — 6.0 and 6.1 built and tested, **not committed yet** |
| 7 | Razorpay refunds lifecycle, notifications | Mostly not started (some payment/refund code already exists from Phase 4) |
| 7A | Optional audio assistance | Not started |
| 8 | Full testing, security review, deployment docs | Not started |

All committed work is on `main` and pushed to GitHub (`origin/main`).
The old Phase 5 worktree folder and branch were removed on 5 Dec 2026 after confirming everything was merged.

---

## Done

### Phase 1 — Setup and homepage
- Monorepo (`shared`, `client`, `server`), Vite + Tailwind client, Express + MongoDB server.
- In-memory MongoDB replica set for development and tests, so transactions work locally.
- Header, hero banners, category grid, product sections, footer, mobile bottom navigation, store-open banner.

### Phase 2 — Catalogue
- Categories and ~116 seeded products with variants and SKUs.
- Product listing with filters, sorting and pages; product detail page; live search suggestions; typo-tolerant search.

### Phase 1A — Language and accessibility
- English and Hindi everywhere, language switcher, first-visit language choice, saved preference.
- Large text option, 44px minimum tap targets, colour contrast fixes.
- `shared/` module: units, quantity parsing/formatting, safe price calculation, loose-quantity rules.

### Phase 2B — Loose products and Hindi search
- Products sold by weight/volume (g/kg, ml/L) with presets and custom quantity.
- Hindi (Devanagari) and transliterated search, aliases and synonyms.

### Phase 3 — Accounts, cart, wishlist
- Register, login, logout, refresh tokens, lockout, forgot/reset password.
- Server-side cart with stock limits, wishlist, merging a guest cart into an account.
- Saved preferences (language, text size).

### Phase 4 — Checkout backend (customer screens still missing)
- Address book (with screens), pincode check, store open/paused rules, delivery windows with capacity, store pickup.
- Order placement (COD and Razorpay), order history API, customer cancellation with reasons.
- Razorpay order/verify/webhook, payment expiry sweep, refunds, late-capture refund.

### Phase 5 — Inventory and realtime
- One stock-change path (`inventory.service.change()`): stock never negative, every change written to an append-only ledger, retry-safe (idempotency keys).
- Low-stock thresholds and list; ledger verification.
- Live stock updates on the product page (Socket.IO, with 30-second polling fallback).
- Reviews only from customers with a delivered order.
- Admin inventory API: adjust stock, movement history, low stock, verify.

### Phase 6 — Admin dashboard (in progress)

**6.0 Foundation — built and tested, not committed**
- Admin API at `/api/v1/admin/*`: every path requires a signed-in admin, checked on the server (unknown admin paths answer 401/403, never 404). No caching, per-admin rate limit.
- Admin account script: `npm run create-admin -w server` (credentials from `ADMIN_EMAIL` / `ADMIN_PASSWORD` environment variables only; never printed).
- Local development admin through `DEV_ADMIN_EMAIL` / `DEV_ADMIN_PASSWORD` (in-memory database only; refused in production).
- Admin screens with their own layout: sidebar with 10 sections (menu drawer on phones), English and Hindi, "Admin dashboard" link on the account page for admins.
- Test that finds every `/admin` route in the app and fails if any is reachable without admin rights.

**6.1 Overview — built and tested, not committed**
- Live numbers: orders placed, cancelled, awaiting payment; gross / refunded / net revenue (paise); work waiting (to confirm, to pack, out for delivery, refunds needing attention); catalogue (active, hidden, out of stock, low stock, missing Hindi name, missing photo); customers.
- Periods: today, 7 days, 30 days (store timezone, Asia/Kolkata).
- Revenue rule (approved): paid online orders + delivered cash-on-delivery orders; refunded = completed refunds; net = gross − refunded. Explained on the dashboard in both languages.
- Loading skeleton, empty state, error with retry, toasts.

**Test results on the current code (5 Dec 2026)**

| Suite | Result |
|---|---|
| Shared | 32 / 32 |
| Server | 212 / 212 |
| Client | 23 / 23 |
| Playwright (browser) | 101 / 101 |
| Build and `i18n:check` | OK |

---

## Remaining

### Next: commit Phase 6.0 + 6.1
Waiting for approval to commit. Nothing from Phase 6 is committed or pushed yet.

### Phase 6 — sections still to build
| Section | What |
|---|---|
| 6.2 | Products: list with filters (type, active, missing Hindi, missing photo, category), create/edit packaged and loose products, separate price-only and stock-only updates, Cloudinary photo upload (free tier) |
| 6.3 | Categories: create/edit, block delete/hide while products use the category |
| 6.4 | Inventory screens (API already exists): adjust stock in packs, kg/g, L/ml; history; low stock |
| 6.5 | Orders: list, search, filter, status changes through the existing rules, admin cancel and manual refund through the existing order/payment code, confirmation dialogs |
| 6.6 | Packing queue, pick list (loose quantities in kg/L), printable A4 packing slips |
| 6.7 | Customers list and detail (no passwords, hashes or tokens shown) |
| 6.8 | Coupons: create/edit and server-side validation only (applying coupons at checkout needs a separate approved change to Phase 4 code) |
| 6.9 | Store settings: hours, delivery windows, fees, pause/resume, open/closed mode |
| 6.10 | Excel/CSV import and export: templates, preview (changes nothing), apply (safe update by default, no deletes, no double apply), error report, exports |
| 6.11 | WhatsApp click-to-chat status messages for customers, English and Hindi, never sent automatically |

### Gaps from earlier phases
- **Customer checkout screens (Phase 4)** — `/checkout` is still a placeholder. Missing: checkout page, delivery slot picker, payment step, order success, my orders, order detail with status timeline. The APIs for all of these already exist.
- **Realtime order events (Phase 5)** — `order:new` / `order:update` are not sent yet, so the admin overview updates on refresh, not live. Needs a small change in Phase 4's order code (decision pending).
- **Order index for review eligibility** — `{ user, status, items.product }` suggested; optional.
- **Popularity count on restore** — `soldCount` is now reduced when stock is restored after a cancellation; confirm this is the wanted behaviour.

### Later phases
- **Phase 7:** refund lifecycle screens and messages, payment failure/retry polish, optional WhatsApp Cloud API (off by default, paid per message).
- **Phase 7A:** optional audio help (read-aloud buttons, voice search), works fully without audio.
- **Phase 8:** full test pass, security review, MongoDB Atlas transaction check, Lighthouse, deployment (Cloudflare Pages / Vercel + Render), backup script, README / DEPLOYMENT / OPERATIONS docs, native-speaker review of all Hindi text.

### Notes
- `ARCHITECTURE(6).md` was mentioned but never found on disk; work follows `docs/ARCHITECTURE.md` Rev 3.1.
- To run the browser tests or log in as admin locally, start the server with `DEV_ADMIN_EMAIL` / `DEV_ADMIN_PASSWORD` (test values are in `playwright.config.js`).
- No paid services are used. Cloudinary (6.2) must stay within its free plan (25 credits/month, 10 MB per image).
