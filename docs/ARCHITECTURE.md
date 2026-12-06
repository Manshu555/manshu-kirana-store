# Manshu Kirana Store — Architecture & Development Plan

Status: **Revision 3.2 — Phase 6B (admin team & control) added**; Revision 3.1 approved (Phases 1 and 2 committed; nothing from Revision 3/3.1 is implemented yet — see §0.2)
Date: 2026-12-05

## Revision history

| Rev | Date | Summary |
|---|---|---|
| 1 | 2026-12-05 | Initial architecture, schema, API, phases |
| 2 | 2026-12-05 | Free-tier hosting policy (Cloudflare Pages replaces Vercel), InventoryMovement + low-stock, Excel/CSV import/export, WhatsApp click-to-chat, Socket.IO stock updates, refunds & cancellation tracking, store operations (open/pause, delivery windows, packing queue), deployment review, security hardening details, expanded test plan. See §20 for the full change list. |
| 3 | 2026-12-05 | **Loose (weight/volume-based) products** alongside packaged products, **Hindi + English UI and product content**, **accessibility for customers who cannot read comfortably**, optional browser-native **audio assistance**. New §21–§24; conflicts with existing architecture and Phase 1 code in §24; full change list in §25. Nothing from Revisions 1–2 removed. |
| 3.1 | 2026-12-05 | Final corrections: verified project status (§0.2), exact-quantity charging and separate weighing adjustments, explicit additive cart merge with summary/undo, Devanagari search via explicit terms and aliases (no vowel folding, no English stemming), bounded BigInt price arithmetic, development / pilot / production deployment stages with owner acceptance, audio privacy notice before permission, picture-first visual shopping, cross-reference check. Change list in §26. |
| 3.2 | 2026-12-05 | **Phase 6B — admin team & control**: owner / manager / staff roles with a shared permission map enforced on the server, team page (promote, invite link, change role, disable, log out everywhere, last-owner protection), admin activity log, review moderation, role-aware admin navigation and a staff task card. New §27; change list in §27.9. Nothing removed. |
| 3.3 | 2026-12-06 | **Telegram delivery routes**: delivery people (Telegram only, no website login), routes from packed orders with free OSRM distances and an in-house optimiser, driver Mini App at `/driver`, live sync and owner alerts. New §28; details in `docs/DELIVERY_ROUTES.md`. Nothing removed. |

---

## 0. Project status

### 0.1 Initial inspection (Revision 1, before any code — historical)
| Item | Finding |
|---|---|
| `D:\Github\Manshu Kirana store` | Empty apart from this document (not a git repo yet) |
| Node.js / npm | v22.18.0 / 10.9.3 — OK |
| Git | 2.50.1 — OK |
| MongoDB | **Not installed locally** (no `mongod` / `mongosh`) — still true; see database modes below |

### 0.2 Current state (verified 2026-12-05 from `git log`, `git status`, the file tree and a test run)
Branch `main`, two commits, no tags, no remote branches. `npm test` → **3 test files, 46 tests passing** (Vitest + Supertest on `MongoMemoryReplSet`).

| State | Work | Where |
|---|---|---|
| ✅ **Completed & committed** | **Phase 1** — npm workspaces (`client`, `server`), Vite + React 19 + Tailwind 4 client, Express 5 API, zod env validation, DB connection (Atlas URI or in-process replica set), models `Category`, `Product` (packaged variants only), `StoreSettings`, seed (~120 products), logo, header, homepage sections, category grid, footer, mobile bottom nav, store-status banner, client-side cart drawer & wishlist slices | commit `7e3397a` |
| ✅ **Completed & committed** | **Phase 2 (Revision 2 scope)** — `GET /products` with `q`, filters, facets, sorting, pagination; `GET /search/suggest`; word-start matching, Romanised Hindi spelling synonyms, typo suggestions; product detail page; `Review` model + read-only `GET /products/:slug/reviews`; `GET /delivery/check`; Phase 2 API tests. Also contains the Revision 3 draft of this document | commit `0cadbb3` |
| ✏️ **Uncommitted** | This document (Revision 3.1 corrections) — no application code is uncommitted | `docs/ARCHITECTURE.md` |
| 📋 **Planned (not started)** | Everything in Revision 3 / 3.1: `shared/` workspace, i18n, accessibility, loose products, Devanagari search, visual shopping; and Rev 2 Phases 3–8 (auth, server cart, checkout, orders, inventory movements, admin, payments, deployment) | §8 |

Implementation notes that differ from the original plan wording: product search is served by **`GET /products?q=`** (there is no separate `GET /search` endpoint; §6 updated); no `User`, `Cart`, `Order`, `InventoryMovement` or other Rev 2 models exist yet.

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
- **Quantities are integers in base units** *(Rev 3)*: packaged items count packs; loose items count grams / millilitres / pieces. No floating-point quantity or money anywhere (§21).
- **One quantity & price formula** *(Rev 3)*: a pure `shared/` module (units, parsing, formatting, line price) is imported by both client and server, so the price shown before "Add to cart" is computed exactly as the server will compute it. The server still re-computes everything; the client copy is for display only.
- **Bilingual and simple by default** *(Rev 3)*: every customer-facing string comes from translation files (English + Hindi); the UI is designed for people who read little (§22, §23).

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
| Translations *(Rev 3)* | **i18next + react-i18next + i18next-browser-languagedetector** (all MIT, free) | Standard React i18n; namespaced JSON resource files; detector caches the choice in `localStorage`. Exact versions pinned at implementation time after confirming React 19 compatibility |
| Devanagari font *(Rev 3)* | **Noto Sans Devanagari** (Google Fonts, SIL OFL, free) added to the font stack | Plus Jakarta Sans and Inter contain no Devanagari glyphs |
| Quantity/price math *(Rev 3)* | New npm workspace **`shared/`** (`@mks/shared`, plain ESM, no dependencies) | One implementation for client display and server truth |
| Audio assistance *(Rev 3)* | Browser-native **Web Speech API** (`speechSynthesis`, `SpeechRecognition`) only | Free; optional; feature-detected (§23.3) |
| Accessibility testing *(Rev 3)* | **axe-core** via `vitest-axe` (component tests) + **Playwright** with `@axe-core/playwright` for a small mobile/desktop smoke suite (dev-only, Apache/MPL licensed, free) | Repeatable checks for contrast, labels, keyboard, Hindi layout at several widths |

---

## 3. Folder structure

```
Manshu Kirana store/
├── README.md
├── docs/ARCHITECTURE.md, docs/DEPLOYMENT.md, docs/OPERATIONS.md (daily shop guide)
├── package.json                  # root scripts: dev (runs both), seed, test, create-admin; workspaces client, server, shared
├── shared/                       # (Rev 3) @mks/shared — pure ESM, no deps, imported by client and server
│   ├── units.js                  # unit table: kg/g → g, l/ml → ml, piece/packet/dozen/pack → piece; factors
│   ├── quantity.js               # parseQuantity("1.5 kg") → {base:1500, baseUnit:"g"}; formatQuantity(1500,"g") → "1.5 kg"
│   ├── pricing.js                # linePrice(variant, qty) in integer paise; BigInt intermediates, limits & rounding (§5.1, §5.7)
│   ├── limits.js                 # (Rev 3.1) single table of numeric limits (§5.7), used by zod + Mongoose + client
│   ├── looseRules.js             # validateLooseQty(variant, qty) → error code or null (min/step/max/preset)
│   └── tests/                    # unit tests run by Vitest
├── client/
│   ├── index.html
│   ├── vite.config.js            # /api + /socket.io proxy to :5000 in dev
│   ├── tailwind.config.js        # brand tokens
│   ├── .env.example              # VITE_SOCKET_URL, VITE_STORE_WHATSAPP (public values only)
│   ├── functions/api/[[path]].js # Cloudflare Pages Function: same-origin proxy to Render
│   ├── public/  (favicon, logo.svg, _headers, _redirects for SPA routing)
│   └── src/
│       ├── main.jsx, App.jsx
│       ├── i18n/                            # (Rev 3)
│       │   ├── index.js                     # i18next init: fallbackLng "en", supportedLngs ["en","hi"],
│       │   │                                #   detector order [localStorage, navigator], cache key "mks_lang",
│       │   │                                #   sets <html lang>; Hindi bundle lazy-loaded
│       │   ├── locales/en/ common.json, nav.json, catalog.json, product.json, cart.json, checkout.json,
│       │   │               payment.json, orders.json, account.json, errors.json, units.json,
│       │   │               a11y.json (speaker/mic labels), admin.json
│       │   ├── locales/hi/  (same files, same keys)
│       │   ├── localizedField.js            # pick(product, "name", lng) → nameHi || name
│       │   └── formatters.js                # ₹ with en-IN digits, quantities via shared/quantity + units.json
│       ├── accessibility/                   # (Rev 3)
│       │   ├── A11yPreferencesContext.jsx   # large text, audio hints on/off (localStorage + profile)
│       │   ├── speech/ tts.js (speak/cancel, voice picker per lang), stt.js (single-shot recognition),
│       │   │           useSpeechSupport.js (feature + voice detection), MicPermissionHelp.jsx
│       │   └── SpeakButton.jsx, VoiceSearchButton.jsx, VoicePrivacyNotice.jsx (Rev 3.1), ActionFeedback.jsx (toast + icon + optional vibrate), PictureModeToggle.jsx (Rev 3.1)
│       ├── app/store.js                     # Redux store
│       ├── api/axios.js                     # instance, refresh-token interceptor, cold-start notice
│       ├── realtime/socket.js, useLiveStock.js, usePollingFallback.js
│       ├── routes/  AppRoutes.jsx, ProtectedRoute.jsx, AdminRoute.jsx
│       ├── layouts/ StoreLayout.jsx, AdminLayout.jsx
│       ├── components/
│       │   ├── ui/        Button, Input, Badge, Modal, Drawer, Skeleton, Spinner,
│       │   │              EmptyState, ErrorState, Pagination, QuantityStepper (≥48px targets, Rev 3),
│       │   │              Price, Rating, BigIconButton (Rev 3)
│       │   ├── brand/     Logo.jsx (original SVG)
│       │   ├── layout/    Header, SearchBar (+ mic button), LocationSelector, MobileBottomNav, Footer,
│       │   │              StoreStatusBanner (closed / paused / waking up),
│       │   │              LanguageSwitcher (Rev 3), FirstVisitLanguageSheet (Rev 3), TextSizeToggle (Rev 3)
│       │   ├── product/   ProductCard, ProductGrid, ProductCarousel, VariantSelector, StockBadge,
│       │                  LooseQuantityPicker (Rev 3: preset chips + custom stepper + live price),
│       │                  QuantityLabel (Rev 3: "750 g" / "750 ग्राम"), PictureProductCard (Rev 3.1)
│       │   └── home/      CategoryGrid → PictureCategoryTiles (Rev 3.1: large photo cards, §23.4)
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
│       │   └── admin/     Dashboard, Products(List/Form — packaged/loose type picker, Hindi fields,
│       │                  LooseSettings, price preview, MissingHindi filter), Categories (+ Hindi name),
│       │                  Inventory(History/LowStock — loose stock entered & shown in kg/L),
│       │                  ImportExport (Templates/Upload/Preview/Report), Orders(List/Detail),
│       │                  PackingQueue (pick list, packing slips), Customers, Coupons,
│       │                  Settings (store, operations, delivery windows, pickup, payments)
│       ├── hooks/  useDebounce, useStoreSettings, useStoreStatus, ...
│       └── utils/  format (₹), validators, whatsappLinks.js, apiErrorMessage.js (Rev 3: error code → t())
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
    │   ├── i18n/     (Rev 3) messages.en.js, messages.hi.js — server-generated text only
    │   │             (WhatsApp templates, reset email, packing slip labels); errorCodes.js
    │   ├── services/  pricing.service.js     # cart → totals (single source of truth); uses @mks/shared
    │   │              inventory.service.js   # atomic stock change + InventoryMovement (packs or base units)
    │   │              hindiSearch.js (Rev 3) # NFC-only normalisation, Hindi term/alias/synonym matching, optional fuzzy
    │   │              hindiDictionary.js (Rev 3.1) # curated Hindi synonyms + Romanised aliases
    │   │              order.service.js       # create, cancel, state machine, stock restore
    │   │              payment.service.js     # Razorpay order, verify, webhook, refunds
    │   │              storeStatus.service.js # open/closed/paused, hours, slots, capacity
    │   │              importExport.service.js# templates, parse, validate, preview, apply, export
    │   │              coupon.service.js, search.service.js, whatsapp.service.js (links + optional API),
    │   │              email.service.js, jobs.service.js (payment-expiry sweep)
    │   ├── controllers/  (one per resource)
    │   ├── routes/       (one per resource, mounted under /api/v1)
    │   ├── utils/  ApiError (+ code, params — Rev 3), asyncHandler, orderId.js, slugify,
    │   │           csvSafe.js (formula-injection guard), textSanitize.js (Rev 3: NFC, keep ZWJ/ZWNJ)
    │   ├── scripts/ create-admin.js, backup.js (mongodump wrapper), verify-atlas.js,
    │   │            migrate-rev3.js (Rev 3: backfill variant.kind, build searchTermsHi/searchAliases)
    │   └── seed/   seed.js, data/categories.js (+ nameHi), data/products.js (~120 products + loose
    │               staples with Hindi names)
    ├── tests/  (see §16)
    └── e2e/    (Rev 3) Playwright: language switch, Hindi layout at 360/768/1280 px, loose-product
                purchase, keyboard-only checkout, axe scans
```

---

## 4. Database schema (Mongoose)

Money is stored as **integers in paise** (₹49.50 → 4950). Times are stored in UTC and shown in **Asia/Kolkata**.
*(Rev 3)* Quantities are stored as **integers**: number of packs for packaged variants, **base units** for loose variants (`g` for weight, `ml` for volume, `piece` for counted items). 2.5 kg → `2500` (g). No fractional numbers are stored for money or quantity.

### User
| Field | Type / rules |
|---|---|
| name | String, required, 2–60 |
| email | String, required, unique, lowercase, indexed |
| phone | String, 10-digit Indian mobile, unique (sparse) |
| password | String, bcrypt hash, `select:false` |
| role | enum `customer` \| `admin`, default customer. *(Rev 3.2, Phase 6B)* becomes `customer` \| `staff` \| `manager` \| `owner`; existing `admin` accounts migrate to `owner` (§27.1) |
| staffMeta *(Rev 3.2)* | { addedBy: User ref, addedAt, disabledBy, disabledAt, lastAdminActionAt } — set only for staff roles |
| isActive | Boolean |
| whatsappOptIn | { granted: Boolean, at: Date, source } — explicit consent, required before any API message (§12) |
| failedLoginCount, lockUntil | brute-force lockout |
| resetPasswordTokenHash, resetPasswordExpires | forgot-password (hash only) |
| refreshTokenVersion | Number (bumped on logout-all / password change / reset) |
| **preferences** *(Rev 3)* | { language: enum `en` \| `hi` (default from the browser choice at registration), largeText: Boolean, audioHints: Boolean, visualMode: Boolean *(Rev 3.1)* } — synced so the choice follows the customer across devices; guests keep it in `localStorage` only |
| timestamps | |

### Address  (separate collection, `user` ref, indexed)
name, phone, line1, line2, landmark, city, state, pincode (6 digits), type (home/work/other), isDefault.

### Category
name (unique), slug (unique, indexed), description, image, icon, sortOrder, isActive, parent (ref Category, optional).
*(Rev 3)* + `nameHi` (e.g. "आटा, चावल और दाल"), `descriptionHi`. Missing Hindi → English shown.
*(Rev 3.1)* + `shortLabel` / `shortLabelHi` (1–2 words for picture cards, e.g. "Dal" / "दाल"), `tileImage` {url, publicId, altEn, altHi}, `tileIcon` (lucide name), `showOnHome` (Boolean), `homeOrder` (Int). Sub-categories (`parent`) power the second picture level (§23.4).

### Product
| Field | Notes |
|---|---|
| name, slug (unique), brand (indexed), category (ref, indexed) | `name` stays the **English** name (required); slug derived from it |
| **nameHi** *(Rev 3)* | String, optional, ≤ 120, NFC-normalised Devanagari (e.g. "तूर दाल") |
| description, images[] {url, publicId, altEn?, altHi? *(Rev 3)*} | images are expected for every product; a category-colour placeholder with the category icon is shown when missing |
| **descriptionHi** *(Rev 3)* | String, optional, ≤ 2000 |
| tags[], searchKeywords[] | used by search / synonyms |
| **searchKeywordsHi[]** *(Rev 3)* | Devanagari keywords/aliases (e.g. "अरहर", "तुअर") |
| **searchTermsHi[]** *(Rev 3.1, derived)* | Devanagari tokens in their **canonical spelling** (NFC only) from `nameHi` and `searchKeywordsHi`, plus Hindi synonyms from the curated dictionary (§22.4). Rebuilt on save; not edited directly; indexed. **Primary Hindi search mechanism** |
| **searchAliases[]** *(Rev 3.1, derived)* | lower-case Romanised aliases: curated transliterations of the Hindi name ("toor", "tuar", "arhar", "dal", "daal") plus admin-entered Roman keywords. Rebuilt on save; indexed |
| **variants[]** (embedded) | `{ _id, label:"5 kg", unitValue:5, unit: enum[kg,g,l,ml,packet,piece,dozen,pack], sku (unique, uppercase), mrp, price, stock (min 0), lowStockThreshold (null → use store default), isActive }` — unchanged for packaged variants |
| **variants[].kind** *(Rev 3)* | enum `packaged` \| `loose`, **default `packaged`** → every existing variant keeps working unchanged |
| **variants[].loose** *(Rev 3, required when kind = loose, absent otherwise)* | see table below |
| isFeatured, isBestSeller, isDailyEssential | homepage sections |
| soldCount | popularity sort |
| ratingAvg, ratingCount | from genuine reviews only; hidden when 0 |
| isActive | soft-delete / hide |
| Indexes | text(name, brand, tags, searchKeywords) weighted; {category, isActive}; {"variants.sku"} unique; {createdAt}; {soldCount}; *(Rev 3.1)* the text index stays **English-only** (Hindi fields are **not** added to it and Hindi search never relies on its stemming); `language_override` set to an unused field name so no document can switch the index language; {searchTermsHi: 1, isActive: 1} and {searchAliases: 1, isActive: 1} for exact/prefix matching; {"variants.kind"} |

Stock status is derived: `in_stock` / `low_stock` (stock ≤ threshold) / `out_of_stock`. Admin can mark a variant out of stock (stock 0, recorded as a movement) or hide it (`isActive:false`).

**Loose variant configuration** *(Rev 3)* — `variants[].loose`:

| Field | Type / rules | Example (toor dal) |
|---|---|---|
| baseUnit | enum `g` \| `ml` \| `piece` | `g` |
| displayUnit | enum `kg` \| `g` \| `l` \| `ml` \| `piece` \| `packet` — unit the customer and admin see prices/stock in; must belong to the same measure as baseUnit | `kg` |
| rate | { pricePaise: Int, 1 … 10,000,000 (≤ ₹1,00,000), perQty: Int, 1 … 100,000 (base units) } — "₹ pricePaise per perQty base units"; limits from §5.7 | `{ pricePaise: 12000, perQty: 1000 }` = ₹120 / kg |
| mrpRate | same shape, optional; must be ≥ rate when normalised to the same perQty | `{ 14000, 1000 }` |
| minQty | Int > 0, multiple of stepQty | `250` |
| stepQty | Int > 0 | `50` |
| maxQty | Int ≥ minQty, multiple of stepQty; hard ceiling 50,000 (50 kg / 50 L) or 500 pieces | `10000` |
| presetQtys[] | 1–6 Ints, each valid against min/step/max, sorted, unique | `[250, 500, 1000, 2000]` |
| allowCustomQty | Boolean — if false, only presets are accepted | `true` |

For a loose variant: `stock` and `lowStockThreshold` are in **base units** (42.5 kg → `42500`); `price`/`mrp`/`unitValue`/`label` are not used for pricing and are kept only as a derived display value ("₹120/kg") so older code paths and exports still read something sensible. A product may have **packaged variants and at most one loose variant** (e.g. "Toor Dal": loose `TOOR-LOOSE` + packaged `TOOR-1KG-PKT`); each variant keeps its own SKU, price and stock. Schema-level validator enforces all rules above; `kind` cannot be changed on a variant that appears in any order (create a new variant instead), so order history and movements never change meaning.

### InventoryMovement  *(new)*
| Field | Notes |
|---|---|
| product (ref), variantId, sku, productName, variantLabel | snapshot for readable history |
| previousStock, newStock, delta | `newStock = previousStock + delta`; taken from the result of the atomic update, so it is exact even under concurrency |
| **kind, stockUnit** *(Rev 3)* | snapshot of variant kind and the unit the numbers are in (`pack`, `g`, `ml`, `piece`), so history stays readable even if the product is edited later |
| reason | enum `initial`, `order_placed`, `order_cancelled`, `payment_failed`, `payment_expired`, `admin_adjustment`, `restock`, `mark_out_of_stock`, `csv_import`, `damage_or_expiry`, `correction`, **`weighing_variance`** *(Rev 3 — admin-only stock correction when a physical stock count of a loose item differs from the system figure, e.g. spillage or scale drift; note required; never linked to an order, never changes any order's price, payment or refund — §21.4)* |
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
*(Rev 3)* `qty` is an integer in the variant's stock unit: packs for packaged, base units for loose (`750` = 750 g). One line per variant; changing a loose line's quantity replaces it. Guest→account merging follows the explicit policy in **§5.6** (additive, validated, summarised, undoable — never silent). `mergedMergeIds[]` (last 20, Rev 3.1) makes a retried merge request idempotent.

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
| items[] additions *(Rev 3)* | `nameHi`, `kind` (`packaged` \| `loose`), `stockUnit` (`pack` \| `g` \| `ml` \| `piece`), `qtyLabel` ("750 g", rendered in the viewer's language from qty + unit), for loose: `rate` {pricePaise, perQty, displayUnit} and `mrpRate` as charged. `price`/`mrp` for loose lines = rate per displayUnit (for receipts). Orders created before Rev 3 have no `kind` and are read as `packaged` |
| customerLanguage *(Rev 3)* | `en` \| `hi` at order time — chooses the language of WhatsApp messages and the packing-slip customer copy |
| shippingAddress | snapshot + deliveryInstructions |
| deliveryMethod | `home_delivery` \| `store_pickup` |
| deliverySlot | { date, windowId, label "7:00–10:00 AM" } or pickup window *(new)* |
| pricing | itemsTotal, mrpTotal, couponDiscount, deliveryFee, grandTotal (paise) |
| coupon | {code, discount} |
| payment | method `cod` \| `razorpay`; status `pending` \| `paid` \| `failed` \| `partially_refunded` \| `refunded`; razorpayOrderId, razorpayPaymentId, attempts[] {paymentId, status, errorCode, errorDescription, at}, paidAt, codCollected (bool, set on delivery) |
| status | `pending_payment` (internal, online only) → **Pending → Confirmed → Packed → Out for Delivery → Delivered**, or **Cancelled** |
| statusHistory[] | {status, at, by, actorType, note} |
| **cancellation** *(new)* | { reasonCode (enum, §5.4), reasonNote, cancelledBy (ref), actorType `customer` \| `admin` \| `system`, cancelledAt } |
| **stockRestoration** *(new)* | { status `not_required` \| `restored` \| `failed`, restoredAt, movementIds[] } |
| **refund** *(new)* | { status `not_applicable` \| `pending` \| `initiated` \| `processed` \| `failed`, amount (paise), reference (Razorpay refund id `rfnd_…` or manual UPI/bank ref), mode `razorpay` \| `manual`, initiatedBy, initiatedAt, processedAt, failureReason, confirmedVia `webhook` \| `api_fetch` \| `admin_manual_confirmation` } |
| packing *(new)* | { packedItems[] {variantId, qty}, packedBy, packedAt } — for loose lines `qty` always equals the ordered quantity: the customer is charged for, and the packer weighs out, exactly the ordered amount. No actual-weight field, re-pricing or weighing refund exists in v1 (§21.4) |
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
| Inventory | defaultLowStockThreshold (default 5, packs) + *(Rev 3)* defaultLooseLowStock { g: 2000, ml: 2000, piece: 20 } |
| Loose defaults *(Rev 3)* | defaultPresets { g: [250, 500, 1000, 2000], ml: [250, 500, 1000, 2000], piece: [6, 12] }, defaultStep { g: 50, ml: 50, piece: 1 } — pre-filled in the admin form |
| Language *(Rev 3)* | defaultLanguage `en` \| `hi` (used when the browser gives no preference), showFirstVisitLanguagePrompt (default true), storeNameHi, pickupInstructionsHi, pauseMessageHi, banners[].titleHi/subtitleHi |
| Accessibility *(Rev 3)* | audioAssistEnabled (default true — still off for each customer until they tap a speaker/mic), voiceSearchEnabled (default true), *(Rev 3.1)* showSecondLanguageOnTiles (default true), hindiFuzzySearchEnabled (default true) |
| Launch *(Rev 3.1)* | deploymentStage `development` \| `pilot` \| `production`, launchAcceptance { acceptedBy (ref User), acceptedAt, docVersion } (§17.8) |
| Content | banners[] (hero promotions) |

### DeliverySlotBooking  *(new)*
{ date, windowId, method, count } unique {date, windowId, method}. Incremented with a conditional atomic `$inc` (count < capacity) inside the order transaction, decremented on cancellation.

### ImportJob  *(new)*
{ uploadedBy, fileName, fileHash (SHA-256), type `products` \| `stock_price` (both now carry packaged **and** loose rows — Rev 3), mode (§9), status `previewed` \| `applied` \| `expired` \| `failed`, summary {total, create, update, unchanged, errors, warnings}, rows[] (normalized, validated row + action + diff + errors), appliedAt, expiresAt (TTL 24 h for un-applied previews) }

### WebhookEvent  *(new)*
{ provider `razorpay`, eventId (unique, from `x-razorpay-event-id`), event, payloadHash, processedAt, result } — **idempotency** for webhooks; TTL 90 days.

### AdminAuditLog  *(Rev 3.2, Phase 6B)*
{ actor: User ref, actorRole, action (stable code, e.g. `product.price_changed`, `order.refund_initiated`, `team.role_changed`), target {type, id, label}, summary {before, after} (only the changed fields, capped at 2 KB), ip (truncated /24), userAgentHash, at } — append-only; indexes {at:-1}, {actor:1, at:-1}, {action:1, at:-1}; **TTL 365 days** (§27.3).

### AdminInvite  *(Rev 3.2, Phase 6B)*
{ email, role `staff` \| `manager`, tokenHash (SHA-256, the raw token is never stored), invitedBy, expiresAt (TTL 24 h), usedAt, revokedAt } (§27.2).

### Counter
{_id: "order-YYMMDD", seq} for atomic order numbers.

---

## 5. Critical flows

### 5.1 Pricing (server only)
`pricing.service.computeCart(items, {couponCode, deliveryMethod, pincode, slot, user})` loads products, validates variants are active and in stock, computes items total, coupon discount, delivery fee (free above threshold / pickup = 0 / per-pincode override), minimum order, pincode serviceability, slot availability and store status. Cart, checkout and order creation all call this function.

*(Rev 3)* Line prices come from `@mks/shared/pricing.linePrice(variant, qty)`:
- **Packaged**: `price × qty` (unchanged).
- **Loose**: `round_half_up(qty × rate.pricePaise / rate.perQty)` in integer paise, computed by the bounded BigInt routine in §5.7 (inputs checked as safe integers within limits; result checked as a safe integer within the line cap). Before pricing, `validateLooseQty` checks: integer, `qty ≥ minQty`, `qty ≤ maxQty`, `qty % stepQty == 0`, and if `allowCustomQty` is false, `qty ∈ presetQtys`. Any failure → 400 with a stable error code (`QTY_BELOW_MIN`, `QTY_ABOVE_MAX`, `QTY_BAD_STEP`, `QTY_NOT_PRESET`, `QTY_NOT_INTEGER`) and params for translation.
- Line MRP for loose uses `mrpRate` the same way (savings shown only when `mrpRate` exists).
- Worked example (₹120/kg): 250 g → ₹30.00, 500 g → ₹60.00, 750 g → ₹90.00, 1 kg → ₹120.00, 2.5 kg → ₹300.00. Odd rate (₹123.45/kg, 250 g) → 250 × 12345 / 1000 = 3086.25 paise → rounded half-up to **3086 paise (₹30.86)**. Rounding happens once per line, never per gram.
- Coupons, delivery fee and minimum order operate on the line totals exactly as before.

### 5.2 Order placement & stock (no overselling)
1. Client sends `{ items:[{variantId, qty}], addressId | address, deliveryMethod, slot, couponCode, paymentMethod, idempotencyKey }`.
2. Reject early if store is `force_closed`/paused (unless scheduling allowed), pincode not served, below minimum, coupon invalid, slot past cutoff or full.
3. `session.withTransaction()` (auto-retries `TransientTransactionError`):
   - For each item: `findOneAndUpdate({_id, variants:{$elemMatch:{_id:variantId, isActive:true, stock:{$gte:qty}}}}, {$inc:{"variants.$.stock":-qty, soldCount:qty}}, {new:true, session})`. No match → abort → **409** "Only N left of X".
   - *(Rev 3)* The same statement serves loose variants because `qty` and `stock` are both integer base units (e.g. stock 1200 g, qty 750 g). For loose lines `soldCount` is incremented by **1** (one order line), not by grams, so popularity sorting stays comparable. The 409 message is code `INSUFFICIENT_STOCK` with `{available, unit}` → "Only 1.2 kg left" / "सिर्फ़ 1.2 किलो बचा है". Loose items are additionally validated (min/step/max) **inside** the transaction against the current variant config, so an admin edit between quote and order cannot slip through.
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
*(Rev 3)* Restoration uses the order's snapshot `qty` + `stockUnit` (e.g. +750 g), never the product's current config, so a later change of rate/step/display unit cannot restore a wrong amount. If the variant was deleted or its kind no longer matches the snapshot, restoration is marked `failed` and the admin is alerted instead of guessing.

Refund rules:
- **COD** (nothing collected) → `refund.status = not_applicable`.
- **Online paid** → `refund.status = pending`, then Razorpay Refunds API is called → `initiated` with `reference = rfnd_…`.
- `processed` is set **only** when the `refund.processed` webhook arrives or an API fetch of the refund returns `processed`. `payment.status` becomes `refunded` / `partially_refunded` only then. Never earlier.
- `refund.failed` webhook → `failed` + admin alert; admin can retry.
- If Razorpay is unavailable, the admin can record a **manual refund** (UPI/bank reference + confirmation checkbox). It is stored as `mode: manual, confirmedVia: admin_manual_confirmation` with the admin's id, and shown as "Refunded manually (confirmed by admin)" — clearly distinguishable from gateway-confirmed refunds.
- Customer sees a refund timeline on the order page.

### 5.5 Status transitions
A whitelist state machine on the backend; each transition appends `statusHistory`. Delivered COD orders set `payment.codCollected=true`.

### 5.6 Guest → account cart merge  *(Rev 3.1)*
Applies when a customer with items in a guest (device) cart logs in to an account that already has a saved cart. If either cart is empty, the other is used as-is (still validated, step 3).
1. Client calls `POST /cart/merge` {mergeId (UUID per attempt), items[]}. A repeated `mergeId` returns the earlier result without adding again.
2. **Additive merge**: lines for the same variant are **added** (2 packs + 1 pack = 3 packs; 500 g + 750 g = 1.25 kg). Lines only in one cart are kept. Sums of two valid loose quantities are always multiples of `stepQty` and above `minQty`.
3. **Validation, nothing silently dropped**:
   - Above `maxQty` / per-line pack cap / global ceiling → reduced to the largest allowed amount, **reported** as an adjustment ("Toor Dal: 12 kg requested, maximum per order is 10 kg — set to 10 kg").
   - Above available stock → quantity is **kept as requested** and the line is flagged `INSUFFICIENT_STOCK` with `{available}`; the cart shows "Only 1.2 kg available — [Change to 1.2 kg] [Remove]" and checkout is blocked until the customer chooses.
   - Variant inactive / out of stock / product hidden → line kept and flagged "Not available now — [Remove]"; never deleted automatically.
4. Response `{cart, adjustments[], flags[]}`. If anything was added, reduced or flagged, a **merge summary** sheet appears (icons + short text, both languages): "We combined the items from this phone with your saved cart" with a per-line list of what changed and three buttons: **OK**, **Use only saved cart**, **Use only this phone's cart**. The two "use only" options restore the pre-merge server cart / guest cart exactly (pre-merge snapshot kept server-side for 15 minutes, keyed by `mergeId`).
5. The guest cart in `localStorage` is cleared only after the server confirms the merge.

### 5.7 Numeric limits and safe price arithmetic  *(Rev 3.1)*
All limits live in one table, `@mks/shared/limits.js`, and are enforced in three places: zod request schemas, Mongoose schema validators, and the arithmetic functions themselves (defence in depth).

| Value | Type | Limit |
|---|---|---|
| Packaged `price`, `mrp` | Int paise | 0 … 10,000,000 (≤ ₹1,00,000 per pack) |
| Loose `rate.pricePaise`, `mrpRate.pricePaise` | Int paise | 1 … 10,000,000 |
| Loose `rate.perQty` | Int base units | 1 … 100,000 |
| Loose quantity per line | Int base units | 1 … 50,000 g/ml, 1 … 500 pieces |
| Packaged packs per line | Int | 1 … 50 |
| Stock per variant | Int | 0 … 10,000,000 (10 t / 10 kL / 10M packs) |
| Lines per cart / order | Int | ≤ 100 |
| Line total | Int paise | ≤ 100,000,000 (₹10,00,000) |
| Order `grandTotal` | Int paise | ≤ 100,000,000 (₹10,00,000); above → 400 `ORDER_TOTAL_TOO_LARGE` |
| Coupon `value` | Int | percent 1 … 100; flat ≤ 10,000,000 paise |
| Delivery fee, thresholds | Int paise | 0 … 10,000,000 |

Rules:
1. **Inputs**: every money/quantity input must satisfy `Number.isSafeInteger` and its range before any arithmetic; strings, floats, `NaN`, `Infinity`, negative zero tricks and exponent strings are rejected by zod (`z.number().int().safe()` + bounds).
2. **Intermediates in BigInt**: `linePrice` for loose lines computes `(2n·qty·pricePaise + perQty) / (2n·perQty)` with `BigInt` (exact half-up), coupon percentages likewise; packaged `price × qty` and all sums also go through BigInt helpers. No floating-point operation touches money.
3. **Output check**: the BigInt result is compared against the relevant cap (line, order) **before** converting back with `Number()`; it is therefore always a safe integer. Exceeding a cap is a 400 with a stable code, never a wrapped or rounded value.
4. **Sums**: cart and order totals are accumulated in BigInt and checked once against the order cap.
5. With these limits the largest intermediate is 50,000 × 10,000,000 × 2 = 10¹² — well inside 2⁵³ even without BigInt, so BigInt is a second safety layer, not a necessity; it costs nothing noticeable for ≤ 100 lines. BigInt is supported by every browser the site targets (it is part of ES2020).
6. Mongoose stores the resulting values as ordinary Numbers (all < 2⁵³); export/import convert rupees ↔ paise with string-based decimal parsing (max 2 decimal places), never `parseFloat × 100`.

---

## 6. API surface (`/api/v1`)

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `/login`, `/logout`, `/refresh`, `/forgot-password`, `/reset-password/:token`, `GET /auth/me` |
| Profile | `PATCH /users/me`, `PATCH /users/me/password`, `PATCH /users/me/whatsapp-consent`, CRUD `/users/me/addresses`, *(Rev 3)* `PATCH /users/me/preferences` {language, largeText, audioHints, visualMode} |
| Catalog | `GET /categories`, `GET /products?category&brand&minPrice&maxPrice&sort&page&limit&inStock`, `GET /products/:slug`, `GET /products/sections/home`, `GET /products/stock?ids=` (polling fallback), `GET /search/suggest?q=`, `GET /brands?category=`. *(Rev 3.1 status)* Implemented in Phases 1–2: `/categories`, `/products` (**search is `GET /products?q=`**, with filters and facet counts incl. brands), `/products/:slug`, `/products/:slug/reviews`, `/products/sections/home`, `/search/suggest`, `/delivery/check`, `/store/status`, `/settings/public`, `/health`. The planned `GET /search?q=` is **dropped** in favour of `GET /products?q=`; `/products/stock` (Phase 5) and `/brands` (only if facets prove insufficient) remain planned |
| Catalog changes *(Rev 3)* | Product/category payloads include **both languages** (`name`, `nameHi`, `description`, `descriptionHi`) so switching language needs no refetch. Variants include `kind` and, for loose, the public `loose` config (rate, mrpRate, min/step/max, presets, allowCustomQty, displayUnit). `GET /products/stock` returns `{variantId, kind, stock, stockUnit, status}`. `GET /products?q=` and `/search/suggest` accept Devanagari and Romanised Hindi and an optional `lang` hint (ranking only). `minPrice/maxPrice` filters use the packaged price or, for loose, the price per displayUnit. |
| Pricing *(Rev 3)* | `POST /cart/line-quote` {variantId, qty} → `{ok, lineTotal, lineMrp, qtyLabel, available, errors[]}` — server-checked price and availability for a custom loose quantity before adding to cart (debounced; the client shows its own shared-module price instantly and this confirms it). Rate-limited 60/min/IP. |
| Reviews | `GET /products/:slug/reviews` (implemented, read-only), `POST /products/:id/reviews` (planned, Phase 5) |
| Cart | `GET /cart`, `PUT /cart`, `PATCH /cart/items/:variantId`, `DELETE /cart/items/:variantId`, `POST /cart/quote`, *(Rev 3.1)* `POST /cart/merge` {mergeId, items[]} → {cart, adjustments[], flags[]}, `POST /cart/merge/:mergeId/revert` {keep: `saved` \| `device`} (§5.6) |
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
| Admin – store ops | `POST /admin/store/pause` {message, messageHi, until}, `POST /admin/store/resume`, `PUT /admin/store/mode` |
| Admin – team *(Rev 3.2, 6B, owner only)* | `GET /admin/team`, `POST /admin/team/promote` {email \| phone, role}, `POST /admin/team/invites` {email, role}, `DELETE /admin/team/invites/:id`, `PATCH /admin/team/:userId/role` {role}, `POST /admin/team/:userId/disable`, `POST /admin/team/:userId/enable`, `POST /admin/team/:userId/logout-all`; public `GET /auth/invite/:token` (check) and `POST /auth/invite/:token/accept` {name, password} |
| Admin – activity *(Rev 3.2, 6B, owner only)* | `GET /admin/activity?actor&action&targetType&from&to&page`, `GET /admin/activity/export.csv?from&to` |
| Admin – reviews *(Rev 3.2, 6B)* | `GET /admin/reviews?status=visible\|hidden\|reported&product&page`, `PATCH /admin/reviews/:id` {hidden, reason}; customer `POST /products/:slug/reviews/:id/report` (rate-limited) |
| Admin – me *(Rev 3.2, 6B)* | `GET /admin/me` → {role, permissions[]} so the client can build the role-aware navigation |
| Admin changes *(Rev 3)* | `/admin/products` create/update accept `nameHi`, `descriptionHi`, `searchKeywordsHi`, image `altEn/altHi`, and variants with `kind` + `loose`; **`POST /admin/products/preview-price`** {loose config, sampleQtys} → prices for the live "customer will see" preview; `GET /admin/products?type=packaged\|loose&missingHindi=true&missingImage=true`; **`PATCH /admin/products/:id/variants/:variantId/price`** and **`PATCH …/stock`** (independent price-only / stock-only updates — stock goes through `inventory.service`); `POST /admin/inventory/adjust` accepts `{variantId, delta \| setTo}` in base units **or** `{quantity: "2.5 kg"}` parsed server-side by `@mks/shared` (unit must match the variant's measure); low-stock list shows loose stock in kg/L; import templates/exports gain loose and Hindi columns (§9) |

All admin routes: `protect` + `adminOnly`. *(Rev 3.2)* From Phase 6B, `adminOnly` becomes `staffOnly` (any of `staff`/`manager`/`owner`) and each route also declares `requirePermission(<code>)` from `shared/permissions.js` (§27.1). Rate limits: auth 10/15 min per IP + per-account lockout, imports 20/hour, general 300/15 min.

*(Rev 3)* **Error format**: the existing response `{ success:false, message, details }` (Phase 1 `middleware/error.js`) gains two **additive** fields: `code` (stable, e.g. `INSUFFICIENT_STOCK`, `QTY_BAD_STEP`, `STORE_PAUSED`, `PINCODE_NOT_SERVED`, `VALIDATION_FAILED`) and `params` (values for the message). `message` stays English (logs + fallback); `details[]` entries gain a `code` per field. The client translates `code` + `params` with i18next and falls back to `message`. Existing consumers keep working.

---

## 7. Design system & brand

- **Logo**: original SVG — a stylised basket whose handle forms a leaf, "Manshu" wordmark, "KIRANA STORE" small caps. No resemblance to other brands.
- **Colours**: `brand-600 #1F8A3B` primary, `brand-700 #176B2E` hover, `brand-50 #EEF8F0` / `brand-100 #D6F0DC` accent, `ink-900 #1F2328` text, `ink-500 #5F6670` muted, `surface #F6F7F5` background, white cards, `saffron-500 #F2A51A` for offer badges only.
  - *(Rev 3, contrast)* White text on `brand-600` is ≈ 4.4:1 — below WCAG AA 4.5:1 for normal-size text. Rule: buttons and small green text use **`brand-700`** (≈ 6.6:1 with white); `brand-600` only for large text (≥ 18.66px bold / 24px), icons and borders. Saffron badges always use `ink-900` text, never white. All pairs are checked by axe in CI (§16).
- **Type**: Plus Jakarta Sans (UI) + Inter (body/numbers), tabular numerals for prices.
  - *(Rev 3)* Font stacks append **Noto Sans Devanagari** (same Google Fonts request, `display=swap`, weights 400/500/600/700, Devanagari subset). `<html lang>` is set to `en` or `hi` so the browser and screen readers pick the right font and voice. Hindi text uses line-height ≥ 1.6 (matras above/below the line must not clip); no fixed-height text boxes; buttons grow with their label; `truncate` is avoided on product names (2-line clamp with full name on the detail page).
- **Size & touch** *(Rev 3)*: base font 16px (never smaller than 14px for any customer text; prices 18px+); primary buttons ≥ 48px tall, every tap target ≥ 44×44px with ≥ 8px spacing; quantity +/− buttons 48×48px; "Text size" toggle (100% / 115% / 130%) in the header menu, remembered per device and per account.
- **Icons with words** *(Rev 3)*: every navigation item and primary action shows a lucide icon **and** a short label (never icon-only for customers); icons are consistent everywhere (cart = ShoppingCart, orders = Package, home = Home, search = Search, speaker = Volume2, mic = Mic). Status uses colour **plus** icon **plus** text (never colour alone).
- **Feel**: dense-but-airy grid, 12px radius cards, 1px borders, subtle hover lift, skeleton loaders, sticky header, slide-in cart drawer.
- **Store status banner**: "Closed now — opens 7:00 AM", "Orders paused: <message>", or "Waking up the store server… (can take up to a minute)" during a Render cold start.
- **Mobile**: compact header, bottom nav (Home · Categories · Search · Wishlist · Cart), sticky "View cart ₹X" bar, full-screen filter sheet, single-column checkout.
  - *(Rev 3)* Header gains a visible **language switcher** ("EN | हिं" pill, always visible on mobile and desktop, not hidden in a menu) and a mic button inside the search box (shown only where supported). Bottom-nav labels are translated; it stays at 5 items.
- **Images**: realistic, freely licensed seed images with category-colour fallbacks; replaced by real shop photos via Cloudinary.

---

## 8. Development phases  *(updated)*

| Phase | Deliverable | Done when |
|---|---|---|
| **1. Setup, design system, homepage** ✅ *done (`7e3397a`)* | Monorepo, Vite+Tailwind client, Express skeleton with `MongoMemoryReplSet` / Atlas, env validation, logo, header, hero banners, category grid, product sections, footer, mobile bottom nav, store status banner | Homepage renders API data on desktop & mobile |
| **2. Catalogue, search, filters** ✅ *done (`0cadbb3`, Revision 2 scope)* | Models + seed (~10 categories, ~120 products with variants & SKUs), listing, filters, sorting, pagination, product detail, live suggestions, fuzzy search, empty states | Verified in browser + 46 API tests passing |
| **1A. Language, accessibility & visual foundation** *(Rev 3, new — **next**)* | `shared/` workspace (units, quantity parse/format, bounded `linePrice`, loose rules + unit tests incl. overflow); i18next setup, `en`/`hi` resource files, **LanguageSwitcher**, first-visit language sheet, persistence; Noto Sans Devanagari; contrast token fix (`brand-700` for small text); **QuantityStepper / buttons resized to ≥ 48px**; TextSizeToggle; **picture-first category tiles** (§23.4) on the homepage; **retrofit all Phase 1 and Phase 2 components** (header, nav, footer, banners, homepage, cart drawer, toasts, StoreStatusBanner, listing, filters panel, product detail page) to `t()`; `ApiError` `code`/`params`; `nameHi`/`descriptionHi` on Category/Product + Hindi seed names; `i18n:check` script | Homepage, listing and product detail usable in Hindi and English at 360/768/1280 px; language survives reload; axe has no serious violations; all existing Phase 1–2 tests still pass |
| **2B. Catalogue — Rev 3 additions** *(new, after 1A)* | **`variants.kind` + `loose` schema and validators, loose seed products** (toor/moong/chana dal, rice, sugar, atta, besan, poha…), **LooseQuantityPicker on PDP and product cards** with price & availability before add, **Devanagari search** (§22.4: explicit Hindi terms, aliases, synonyms, optional fuzzy) extending the Phase 2 search service, category photos + alt text, Picture mode for listings (§23.4), `migrate-rev3.js` | Verified in browser + API tests; loose and packaged products browsable and searchable in both languages; Phase 2 tests unchanged and green |
| **3. Cart, wishlist, auth** | Register/login/logout, refresh tokens, lockout, forgot/reset password (email API or dev-only log), protected routes, cart with stock caps, coupon preview, wishlist, **WhatsApp "share cart / order on WhatsApp" link**. *(Rev 3)* Loose cart lines (base-unit qty, re-validation), **explicit cart merge** (`POST /cart/merge`, summary + undo, §5.6), `POST /cart/line-quote`, `User.preferences` + `PATCH /users/me/preferences`, translated auth/validation errors, bilingual WhatsApp share text | Guest→login merge passes the §16 merge tests (incl. loose lines and insufficient stock); tests pass |
| **4. Checkout, addresses, orders** | Address book, pincode check, **store status / pause enforcement, delivery windows & capacity, pickup with instructions**, order summary, COD placement, confirmation, history/detail/timeline, **cancellation with reasons**. *(Rev 3)* Order snapshot fields for loose lines and `customerLanguage`; **simplified checkout** (§23.2); translated statuses, payment messages and errors; clear success screen with icon + text | COD end-to-end with mixed packaged + loose cart in both languages; duplicate-order test passes |
| **5. Backend hardening & inventory** | Transactions + `InventoryMovement`, idempotency, expiry sweep, **low-stock thresholds**, **Socket.IO stock/order events + polling fallback**, reviews, indexes. *(Rev 3)* Loose stock through the same atomic path, `weighing_variance`, unit snapshots on movements, loose concurrency + cancellation-restore tests | **Concurrency test** passes for packaged **and** loose; movements reconcile with stock |
| **6. Admin dashboard** | Stats, product CRUD + variants + Cloudinary, categories, **inventory adjust/history/low-stock**, orders (search/filter/accept/reject/status), **packing queue + pick list + packing slips**, customers, coupons, **store operations settings**, **Excel/CSV templates, import preview, apply, error report, export**, **admin WhatsApp status-update links**. *(Rev 3)* Packaged/loose product form with plain-language fields and live price preview, Hindi name/description fields, missing-Hindi / missing-image filters, independent price-only and stock-only edits, loose stock in kg/L, pick list in kg/L, loose + Hindi columns in import/export (UTF-8 BOM), plain-language validation messages | Every admin action verified in browser; non-admin gets 403 on every admin route; a loose product can be created, imported and exported without technical knowledge |
| **6B. Admin team & control** *(Rev 3.2, new — after 6)* | Roles `owner`/`manager`/`staff` + `shared/permissions.js` + `requirePermission` on every admin route, `migrate-roles.js` (`admin` → `owner`); **Team page** (promote, invite link, change role, disable/enable, log out everywhere, last-owner protection); **AdminAuditLog** written by every admin change + **Activity page**; **review moderation**; role-aware sidebar, Hindi/English labels, staff "today's tasks" card (§27) | Every admin route returns the correct status for all four roles (auto-enumerated test); the last owner cannot be removed or demoted; a disabled account loses its session immediately; every admin change writes exactly one activity record; verified in browser as owner, manager and staff |
| **7. Razorpay, refunds, notifications** | Razorpay order/verify/webhook (raw-body), payment failure & retry, late-capture auto-refund, **refund lifecycle**, optional WhatsApp Cloud API (off by default). *(Rev 3)* Translated payment/refund messages | Tested with Razorpay **test-mode keys** if provided; otherwise built, documented, hidden |
| **7A. Optional audio assistance** *(Rev 3, new)* | `SpeakButton` (speechSynthesis) on key instructions, product name + price, cart total, checkout steps, order status; `VoiceSearchButton` (single-shot SpeechRecognition, `hi-IN` / `en-IN`); support detection, permission explainer, fallbacks (§23.3) | Ordering works identically with audio unsupported/denied; privacy notice shown before any mic permission request; no network request carries audio from our code; tests in §16 pass |
| **8. Testing, security, deployment** | Full test suite (§16), security review, **Atlas transaction verification (§10.2)**, Lighthouse pass, Cloudflare Pages + Pages Function proxy, Render blueprint (`render.yaml`), backup script, README + DEPLOYMENT.md + OPERATIONS.md. *(Rev 3)* Playwright + axe suite, Hindi review of all strings by a native speaker (you or someone you choose), `Permissions-Policy` header, OPERATIONS.md in simple Hindi + English | All tests green locally and against an Atlas test database; production build runs; **pilot launch only after the owner signs the §17.8 acceptance** |

*(Rev 3.1)* **Order confirmed: 1 ✅ → 2 ✅ → 1A → 2B → 3 → … → 8.** Phase 2 was completed before Revision 3 was approved, so its Rev 3 additions moved to **2B**. Dependencies between phases: 1A must land before 2B and 3 (every later screen is built with `t()` and the shared quantity module from the start — retrofitting later costs more). Loose products are split across 2B (model, PDP), 3 (cart), 4 (order snapshot), 5 (inventory proof) and 6 (admin/import), so each phase stays testable. 7A depends only on 1A and can move earlier if you prefer. *(Rev 3.2)* **6B** depends on 6 (it wraps the existing admin routes) and must land before the §17.8 owner acceptance, so a real launch never runs with a single shared admin login.

At the end of each phase: list files changed, explain what was built, run the app, test it in the browser, report remaining issues.

---

## 9. Excel / CSV import & export  *(new)*

**Templates** (downloadable `.xlsx` with a header row, a data-validation dropdown for `unit` and `category_slug`, an "Instructions" sheet, and an equivalent `.csv`):

| Template | Columns |
|---|---|
| `products` (full catalogue) | `sku`*, `product_name`*, `brand`, `category_slug`*, `variant_label`*, `unit_value`*, `unit`*, `mrp`*, `price`*, `stock`*, `low_stock_threshold`, `is_active`, `description`, `tags` (comma-sep), `image_url`, `product_group` (links variants of one product, e.g. `aashirvaad-atta`) |
| `stock_price` (quick bulk update) | `sku`*, `price`, `mrp`, `stock`, `stock_adjustment` (+/-), `is_active` |

Prices in the sheet are rupees (e.g. `52.50`); converted to paise on import.

*(Rev 3)* **Both product types in the same templates**:

| Template | Added columns |
|---|---|
| `products` | `product_type` (`packaged` default \| `loose`), `name_hi`, `description_hi`, `keywords_hi` (comma-sep), `image_alt_hi`; **loose-only**: `price_per_unit` (rupees, e.g. `120`), `price_unit` (e.g. `1 kg`, `500 g`, `1 l`), `mrp_per_unit`, `min_qty` (e.g. `250 g`), `step_qty` (`50 g`), `max_qty` (`10 kg`), `quick_qtys` (`250 g, 500 g, 1 kg, 2 kg`), `allow_custom_qty` (yes/no), `stock` written **with a unit** (`42.5 kg`), `low_stock_threshold` with a unit (`2 kg`) |
| `stock_price` | `price_per_unit`, `price_unit`, `mrp_per_unit` (loose rows); `stock` / `stock_adjustment` accept units for loose rows (`+5 kg`, `-750 g`) |

Rules: packaged rows must leave loose columns empty, and loose rows must leave `variant_label`/`unit_value`/`price`/`mrp` empty (clear error otherwise: "Row 14: this is a loose product — fill 'price_per_unit', not 'price'"). Quantities are parsed by `@mks/shared` (`1.5 kg` → 1500 g; `1,5 kg` and unknown units are rejected with a message naming the cell). A unit from the wrong measure (stock `2 l` for a product sold by weight) is an error. Changing an existing variant's `product_type` via import is rejected (§4). The Instructions sheet has worked examples for both types in English and Hindi.

Encoding: CSV exports are **UTF-8 with BOM** so Excel on Windows shows Hindi correctly; CSV imports accept UTF-8 with or without BOM and reject other encodings with a clear message ("Save as CSV UTF-8"). `.xlsx` is Unicode-native. Hindi text is NFC-normalised on import.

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
*(Rev 3)* Exports include loose and Hindi columns; loose quantities are written with units (`42.5 kg`) so the round-trip is lossless; preview diffs read "₹120/kg → ₹125/kg, stock 42.5 kg → 50 kg". Order exports include `qty_label` and `product_type`.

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
| **Render** | Free web service — **pilot only, not always-on production** (§17.1) | **750 instance-hours/month per workspace**; sleeps after **15 min** without inbound traffic; cold start ~30–60 s; may be restarted at any time; no persistent disk; single instance; **outbound SMTP ports 25/465/587 blocked** | Allowed, but Render's own docs advise **against production use** of Free instances | Main reliability weak point (§17) |
| **MongoDB Atlas** | M0 | 512 MB storage, ~100 ops/s, 10 GB in/out per 7 days, 1 free cluster per project; backups: docs indicate daily snapshot with 4 retained when enabled — to be confirmed in the console | Allowed (free tier usable for production by terms; verify) | Own backups planned anyway (§17.5) |
| **Cloudinary** | Free | **25 credits/month** (1 credit = 1 GB storage *or* 1 GB bandwidth *or* 1,000 transformations), 10 MB/image | Cloudinary states the Free plan can be used in production within credits | Images auto-resized (`f_auto,q_auto,w_…`) to stay within credits |
| **GitHub** | Free | Unlimited private repos; Actions 2,000 min/month on private repos | Allowed | Code hosting + CI tests |
| **Email (optional)** | Brevo or Resend free tier | Daily caps (e.g. ~100–300 emails/day) | Check provider terms | Only for password-reset mail; HTTP API, not SMTP |
| **WhatsApp click-to-chat** | `wa.me` links | Free, no API | Yes | Default notification method |
| **i18next / react-i18next / language detector** *(Rev 3)* | Open source (MIT) | Bundled with the app; no hosted service | Yes | Translations are files in the repo — **no paid translation API**; Hindi text written/reviewed by people |
| **Google Fonts — Noto Sans Devanagari** *(Rev 3)* | Free (SIL OFL) | No quota for normal use | Yes | Already in the CSP allow-list with the other Google Fonts |
| **Web Speech API** *(Rev 3)* | Built into browsers; no account, no key, no bill | Availability differs by browser/OS; Hindi voices depend on the device | Yes | **Limitation:** speech *recognition* may be processed by the browser vendor's online service (e.g. Google for Chrome, Microsoft for Edge, Apple for Safari) — audio may leave the device to that vendor, never to us; Firefox has no recognition. Some text-to-speech voices are online voices (`localService === false`), which send the text being read to the vendor; local voices are preferred. No SLA; may stop working offline. Disclosed **before** any microphone permission request (§23.3) |
| **Playwright + axe-core** *(Rev 3)* | Open source, dev-only | Browser binaries downloaded once (~several hundred MB, cached); runs in GitHub Actions free minutes | Yes | Not shipped to customers |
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
- *(Rev 3)* Templates exist in **English and Hindi**; the customer's `customerLanguage` (order) or current UI language (cart share) picks one. Loose lines read "Toor Dal — 750 g — ₹90" / "तूर दाल — 750 ग्राम — ₹90". Devanagari is percent-encoded as UTF-8 (works in `wa.me` links); the length cap counts encoded bytes.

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
- *(Rev 3) Loose products*: the same `inventory.service.change` path handles base-unit stock; `delta`/`setTo` are always integers in the variant's stock unit (the admin's "2.5 kg" is converted by `@mks/shared` before the service is called). The atomic `$gte` filter makes negative stock impossible for grams exactly as for packs. Low-stock compares base units against the variant's or the store's loose default threshold. `stock:update` events carry `{stock, stockUnit, kind}`; the client formats "1.2 kg left" and disables preset chips larger than the available stock. Reconciliation (`Σdelta`) is per variant and unit-consistent because a variant's kind never changes.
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
- *(Rev 3)* **Loose items in packing**: the pick list sums loose lines per SKU in base units and shows them in the display unit ("Toor Dal (loose): 4.75 kg across 7 orders"), with each order's weight listed so the packer can weigh bag by bag. Packing slips show the weight large ("750 g") next to the item, in the admin's language plus the customer's language when different. The packer weighs out the ordered quantity; "Mark Packed" records the ordered quantity (no weight entry). Any stock difference found later is handled separately by an inventory adjustment (§21.4).

---

## 15. Security  *(extended)*

### 15.1 Admin bootstrap
- No default admin account exists. `npm run create-admin -w server` (run once from your computer against the real database in `server/.env`) reads `ADMIN_EMAIL` / `ADMIN_PASSWORD` (and optional `ADMIN_NAME`) **from the environment only** — never from command-line arguments, and it does not prompt. Set them in the same shell, run the command, then clear them; see [DEPLOYMENT.md §2](DEPLOYMENT.md) for a PowerShell way to type the password hidden.
- Creates an admin only if none exists for that email; `-- --promote` turns an existing customer account into the admin; `-- --reset-password` replaces an existing admin's password and signs out their sessions. It refuses to run when `MONGODB_URI` is empty (in-memory database).
- Password policy: 12–100 characters with both letters and numbers; bcrypt-hashed. The password is never printed.
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` are for this one command only — do not add them to Render. (Local development uses `DEV_ADMIN_EMAIL` / `DEV_ADMIN_PASSWORD` with the in-memory database instead; they are refused in production.)
- Admin login: stricter rate limit + account lockout (5 failures → 15 min), generic error messages, `refreshTokenVersion` bump on password change logs out other sessions.
- *(Rev 3.2, Phase 6B)* `create-admin` creates (or `--promote`s to) an **`owner`**. Everyone else who helps run the shop is added from the Team page with the least role they need (§27.2) — the owner's login is never shared.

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

### 15.6 Rev 3 — quantities, Hindi text, audio  *(new)*
- **Quantity validation**: the client sends only integers in base units; zod rejects non-integers, non-safe integers, negatives, zero, values above the variant's `maxQty` and above the global ceilings in §5.7 (50,000 g/ml, 500 pieces, 50 packs per line); then `validateLooseQty` re-checks min/step/presets inside the order transaction. Strings like "0.75 kg" are accepted **only** on admin endpoints and import, parsed server-side.
- **Loose config validation** (admin + import): rate > 0, `perQty` ≤ 100,000, min/step/max/presets consistent, `mrpRate ≥ rate`, displayUnit in the same measure as baseUnit; violations return field-level codes shown as plain sentences.
- **Hindi/Unicode text**: all user/admin text is NFC-normalised; control and zero-width characters are stripped **except ZWJ/ZWNJ (U+200D/U+200C)**, which Devanagari needs; length limits count characters after normalisation. Product text is rendered as text by React (no `dangerouslySetInnerHTML`); translation strings never contain HTML — `<Trans>` is used only with explicit component maps.
- **Search input**: max 60 characters, NFC-normalised, regex-escaped before any prefix query; alias/synonym lookup and fuzzy matching run on bounded input against indexed terms only.
- **Translation files** are static, bundled assets — not user-editable at runtime, no remote loading.
- **Microphone**: `Permissions-Policy: microphone=(self), camera=(), geolocation=()` via Cloudflare `_headers`; microphone requested only after the user taps the mic button **and accepts the privacy notice that explains possible external browser speech processing** (§23.3); recognition is single-shot (`continuous=false`), stops on result, error, or 8 s; no `MediaRecorder`, no audio upload endpoint, nothing audio-related stored or logged — only the recognised **text** is used as a search query like typed text. No CSP change needed (Web Speech is browser-native).
- **Language preference** is not sensitive; stored in `localStorage` (`mks_lang`) and, for logged-in users, `User.preferences`.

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
| **Role permissions** *(Rev 3.2, 6B)* | The same auto-enumerated route table × `staff`/`manager`/`owner`: each route answers 2xx or 403 exactly as `shared/permissions.js` says; a route without a declared permission fails the test; a disabled staff account → 401 on its next request |
| **Team safety** *(Rev 3.2, 6B)* | Last owner cannot be demoted, disabled or removed (409); an owner cannot demote themselves; invite token single-use, expires after 24 h, stored only as a hash; promote of an unknown email → 404 with a generic message; role change bumps `refreshTokenVersion` |
| **Activity log** *(Rev 3.2, 6B)* | Every state-changing admin route writes exactly one `AdminAuditLog` record (auto-enumerated); a failed (4xx/5xx) action writes none; summaries never contain password hashes, tokens or full addresses; records are not editable or deletable through any route |
| **Review moderation** *(Rev 3.2, 6B)* | Hidden reviews disappear from `GET /products/:slug/reviews` and from the rating average; report endpoint rate-limited; staff cannot moderate |
| Pricing integrity | Client-sent prices ignored; coupon rules; delivery fee/free threshold; minimum order |
| Store operations | Paused / closed → order rejected; full or past-cutoff slot rejected; slot capacity under concurrency |
| Auth & reset | Lockout, token single-use/expiry, generic responses, no token in production responses/logs |
| Frontend | Cart reducer, quantity caps, checkout form validation; manual browser walkthroughs of every customer and admin flow on desktop + mobile viewport |

**Rev 3 additions**

*Loose products* (`shared/tests`, API tests, concurrency suite)

| Test | What it proves |
|---|---|
| Loose price calculation | At ₹120/kg: 250 g → 3000, 500 g → 6000, 750 g → 9000, 1 kg → 12000 paise; same numbers from client module and server quote; half-up rounding case (₹123.45/kg × 250 g → 3086); mrpRate savings |
| Invalid quantities rejected | 0, negative, 12.5 (non-integer), `"500"` string, NaN, above maxQty, above global ceiling → 400 with the right code |
| **Overflow & large prices** *(Rev 3.1)* | `Number.MAX_SAFE_INTEGER`, `1e20`, `Infinity`, `"1e3"` as price/qty/rate → 400; rate at the 10,000,000-paise limit × 50 kg → exact BigInt result, accepted only if ≤ line cap, else `LINE_TOTAL_TOO_LARGE`; 100 lines at the line cap → `ORDER_TOTAL_TOO_LARGE`, no wrapped or rounded total; Mongoose rejects out-of-range values written directly; BigInt and plain-Number paths agree on 10,000 random in-range cases (property test); rupee strings "52.505" (3 decimals) rejected, "52.50" → 5250 exactly |
| Minimum & increments | Below min → `QTY_BELOW_MIN`; 275 g with 50 g step → `QTY_BAD_STEP`; custom qty when `allowCustomQty=false` → `QTY_NOT_PRESET`; presets always valid |
| No negative stock | Order larger than stock → 409 `INSUFFICIENT_STOCK` with `{available, unit}`; admin `delta` that would go below 0 → rejected; stock never < 0 |
| **Loose concurrency** | Stock 2000 g; 10 parallel orders of 500 g (and a mixed set of 250/750 g) → total sold ≤ 2000 g, exact number of successes, final stock = 2000 − Σsold, movements reconcile |
| Cancellation restores exactly | Cancel a 750 g order → +750 g with `order_cancelled`; restores from snapshot even after admin changed rate/step/displayUnit; payment-expiry restore for loose lines |
| Packaged unaffected | Existing packaged tests unchanged and green; mixed cart totals correct; pre-Rev-3 orders (no `kind`) render and cancel correctly |
| Loose import/export | Round-trip of loose + packaged rows; unit parsing (`1.5 kg`, `750 g`, `1 l`); wrong-measure unit, `1,5 kg`, packaged row with loose columns, kind change → row errors; `+5 kg`/`-750 g` adjustments; UTF-8 BOM export opens with Hindi intact; Hindi columns preserved |

*Cart merge* *(Rev 3.1)* (API tests + one Playwright flow)

| Test | What it proves |
|---|---|
| Additive merge | Guest 2 packs + saved 1 pack of the same SKU → 3; guest 500 g + saved 750 g loose → 1250 g; lines only in one cart kept; summary lists every change |
| Limits on merge | Sum above `maxQty` / pack cap → set to the maximum and reported in `adjustments[]` with requested and resulting quantity — never silently reduced |
| Insufficient stock | Sum above available stock → quantity kept as requested, line flagged `INSUFFICIENT_STOCK` with `available`; quote shows it; `POST /orders` → 409 until the customer changes or removes the line |
| Unavailable items | Inactive variant / hidden product in either cart → line kept and flagged, not deleted |
| Undo | "Use only saved cart" / "Use only this phone's cart" restore the exact pre-merge carts within 15 min; after expiry → clear message |
| Idempotency | Same `mergeId` sent twice (also in parallel) → merged once; guest cart cleared only after success; network failure mid-merge leaves both carts intact |
| Empty cases | Empty guest cart → saved cart unchanged, no summary; empty saved cart → guest cart adopted after validation |

*Visual shopping & audio privacy* *(Rev 3.1)*

| Test | What it proves |
|---|---|
| Picture tiles | Homepage tiles render photo + icon + label in the current language (+ second language when enabled); missing photo → icon fallback; tiles ≥ 140 px tall at 360 px width |
| Tile accessibility | Each tile is one focusable link with an accessible name; alt text present in both languages or empty when redundant; Tab order follows visual order; Enter opens the category; axe clean |
| Picture mode | Toggle switches listings to large picture cards, persists (localStorage + profile), and the full purchase flow works in Picture mode by touch and keyboard |
| Voice privacy notice | First mic tap shows our notice and does **not** call `recognition.start()` (no browser prompt) until "Continue"; "Type instead" never requests the mic; notice reachable again via ⓘ |
| Single-shot & no audio upload | Recognition stops after one result / 8 s / second tap / navigation; no request from the app carries audio; no `MediaRecorder` usage; read-aloud never receives address/phone/payment text |

*Language support* (component tests + Playwright)

| Test | What it proves |
|---|---|
| Switch language | Switcher changes all visible UI text, `<html lang>`, product names (with English fallback) without reload or refetch |
| Persist preference | Choice survives reload and a new tab (`localStorage`); logged-in choice restored on another device from `User.preferences`; first-visit sheet shows once |
| Key translations | Snapshot of the table in §22.2 (Home, Search Products, Add to Cart, Buy Now, My Orders, Select Quantity, Checkout, Delivery, Store Pickup, Out of Stock) plus order statuses, payment messages and every error code |
| Missing translations | `npm run i18n:check` fails CI if any key exists in `en` but not `hi` (or vice versa) or if interpolation variables differ; at runtime a missing key falls back to English, never shows the raw key; missing `nameHi` shows English name |
| Hindi product names | Exact Devanagari names find their product first: "तूर दाल", "मूंग दाल", "चना दाल", "चीनी", "आटा", "बेसन", "चावल"; prefix "बेस" suggests बेसन; stored `nameHi` is returned unchanged (canonical spelling preserved, byte-for-byte after NFC) |
| Romanised names & aliases | "toor dal", "tuar", "arhar", "moong", "mung", "chana", "channa", "cheeni", "aata", "chawal", "besan" find the same products as their Devanagari forms; mixed "toor दाल" works |
| Hindi synonyms | "शक्कर" finds sugar products; "अरहर"/"तुअर" find toor dal; "गेहूँ का आटा" finds atta |
| No vowel folding | "दिल" does not match "दील"-only terms through normalisation; ि/ी, ु/ू remain distinct in stored and indexed terms; NFC makes precomposed/decomposed nukta forms equal (Unicode-equivalent only) |
| Fuzzy fallback | Runs only when exact + alias + synonym return nothing; one-grapheme typo ("बेसल" → बेसन) shows "Showing results for बेसन"; never outranks exact matches; disabled for queries < 3 graphemes |
| Search safety | Regex characters, 60+ character input, mixed scripts and empty queries are harmless |
| Audio unavailable | With `speechSynthesis`/`SpeechRecognition` stubbed absent: no speaker/mic buttons rendered, no errors, full order flow works; mic permission denied → help message, typed search still works; no Hindi voice → Hindi speaker hidden (not read in an English voice) |

*Accessibility* (vitest-axe on components, Playwright + `@axe-core/playwright` on pages)

| Test | What it proves |
|---|---|
| Large controls | Computed size of buttons, quantity +/− and preset chips ≥ 48 px (primary) / ≥ 44 px (all), with spacing |
| Keyboard navigation | Whole purchase (search → product → choose 500 g → cart → checkout → place COD order) by keyboard only; visible focus ring; dialogs trap and return focus; Escape closes drawers |
| Text & contrast | axe colour-contrast passes on home, PDP (loose + packaged), cart, checkout, orders in both languages; text-size 130% causes no overlap or horizontal scroll |
| Mobile checkout usability | 360×740 viewport: checkout completes with ≤ 3 screens/steps, sticky primary button visible, no element off-screen, number keypad for phone/pincode |
| Hindi at screen sizes | Hindi UI at 320, 360, 768, 1280 px: no clipped matras, no overflowing buttons, product names wrap to 2 lines, bottom nav labels fit, picture tiles labels fit |

*Deployment readiness* *(Rev 3.1)*: a pilot-launch checklist test confirms `deploymentStage` cannot be set to `pilot`/`production` without a recorded `launchAcceptance`, and that the "Pilot mode" badge shows while on free hosting; cold-start behaviour (waking banner, retry, idempotent order retry) is tested by stopping and restarting the API during a Playwright checkout.

---

## 17. Deployment review — free tier for a commercial grocery shop  *(new)*

### 17.1 Verdict and deployment stages  *(rewritten in Rev 3.1)*
**Render Free is not an always-on production service.** It sleeps after 15 minutes without inbound traffic, the first request after sleep waits for a cold start (typically ~30–60 s, sometimes longer), Render may restart or move the instance at any time, it runs a single instance, and Render itself advises against using Free instances for production. The free-tier-only policy (§11) is unchanged, so the project distinguishes three stages:

| Stage | Hosting | Who uses it | Promise |
|---|---|---|---|
| **Development** | Local: Vite + Express, `MongoMemoryReplSet` (data resets) or an Atlas test DB; Razorpay **test** keys | Developer / owner | None — for building and testing |
| **Pilot launch** (free tier) | Cloudflare Pages + Pages Function, **Render Free**, Atlas M0, Cloudinary Free | Real customers in a limited, announced pilot (e.g. known local customers, shop hours), with COD as the main payment method and phone/WhatsApp as backup | **Best effort**: storefront always loads; ordering may pause for a cold start; no 24/7 or uptime guarantee. Allowed only after the owner signs §17.8 |
| **Reliable production** | Same architecture with an **always-on API instance** (paid) and optionally a paid Atlas tier with point-in-time backups | All customers, any time | Instant API responses and timely background jobs. **Requires paid services → not part of this plan; needs your explicit written approval** before any change (§11) |

Moving from pilot to reliable production changes only the hosting plan of the API (and optionally the database); no code or architecture change is required.

### 17.2 Operational limitations on Render Free (pilot)
| Limitation | Effect | Mitigation built in |
|---|---|---|
| **Cold starts** after 15 min idle | First customer waits ~30–60 s+ for product data, cart quotes and order placement; Socket.IO connects late | Storefront is static and instant; "Waking up the store server…" banner; client retries with backoff; optional business-hours keep-awake ping (below) |
| **Restarts at any time** | In-flight requests fail; Socket.IO connections drop; in-memory timers lost | Orders use transactions + idempotency keys, so a retried order never duplicates; clients reconnect / fall back to polling (§13); no state kept in memory |
| **Webhook delays** | A Razorpay webhook that hits a sleeping or restarting service may time out; Razorpay retries later (its retry schedule applies), so a paid order can stay `pending_payment` for minutes or longer | Customer's own `/payments/verify` call confirms the payment immediately when they return; webhooks are idempotent (§15.4); admin sees "payment pending confirmation" and can trigger an API fetch of the payment |
| **Background jobs only while awake** | The payment-expiry sweep and similar jobs do not run during sleep, so stock reserved by an unpaid online order can stay reserved past `paymentTimeoutMinutes` until the next wake-up | Sweep runs at boot, every 5 min while awake, and **lazily** whenever an affected order or product stock is read — correctness never depends on a timer, only timeliness does |
| **Single instance, 750 instance-hours/month** | No redundancy; a busy month with a 24/7 keep-awake uses ~744 h | Keep-awake limited to business hours by default; usage shown on the dashboard |
| **No SLA / support** | Outages are resolved on Render's schedule | Pilot customers told to call/WhatsApp the shop if ordering fails |

Optional keep-awake ping (e.g. a free external cron every 10–14 min during business hours only) reduces cold starts; it consumes instance-hours and must be checked against Render's terms at the time; it is documented as a choice, not enabled silently.

### 17.3 Persistence
- Render: no persistent disk; nothing is stored on the server filesystem (uploads go straight to Cloudinary, imports are parsed in memory).
- All state is in Atlas (512 MB). Estimated usage: products + images metadata ≪ 50 MB; orders ~2–4 KB each → ~100k orders before 512 MB. Dashboard shows DB size (`dbStats`) with a warning at 70%.

### 17.4 Environment variables
| Where | Variables |
|---|---|
| Render (server, secret) | `NODE_ENV`, `PORT`, `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SOCKET_TICKET_SECRET`, `PROXY_SHARED_SECRET`, `CLIENT_ORIGIN`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM`, `WHATSAPP_ENABLED`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, (`ADMIN_EMAIL`/`ADMIN_PASSWORD` are not Render variables: they are set only in your own shell for `create-admin`, §15.1) |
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

### 17.8 Owner acceptance before a real launch  *(Rev 3.1)*
Before real customers are invited (pilot) the owner must confirm in writing — a signed/dated checklist in `docs/OPERATIONS.md` and a recorded "Launch acceptance" entry in admin Settings (who, when, version) — that they understand and accept:
1. The API **sleeps and cold-starts**; the first order after a quiet period can take a minute or more.
2. The API **can restart at any time**, with no uptime guarantee or support SLA.
3. Online payment confirmations can be **delayed** when webhooks arrive during sleep; some paid orders may show "pending confirmation" for a while.
4. **Background jobs run late** while the service sleeps (e.g. stock held by unpaid online orders is released late).
5. Free Atlas has **no point-in-time recovery**; data since the last manual backup can be lost (§17.5).
6. Reliable 24/7 production needs paid hosting, which will only be added with explicit approval.
The admin dashboard shows a permanent "Pilot mode (free hosting)" badge until reliable production is approved. Without this acceptance the production deployment stays in development/test mode (Razorpay test keys, "Test shop" banner).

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
| *(Rev 3)* List of loose items you sell, with rate per kg/L, smallest quantity and steps | Real loose catalogue | Seeded examples (dal, rice, sugar, atta, besan) editable in admin |
| *(Rev 3)* A Hindi reviewer (you, family or staff) for the UI strings and product names | Natural, shop-appropriate Hindi | I write simple Hindi; a native review before launch is strongly recommended |
| *(Rev 3)* Real product photos, especially of loose items | Recognition for customers who read little | Freely licensed placeholder images + category icons |

## 19. Assumptions to confirm

1. Single store, single admin role (no separate staff roles); first admin created via `npm run create-admin`.
2. ~~English UI (Hindi later).~~ **Superseded in Rev 3:** English **and Hindi** UI from Phase 1A (§22). Other Indian languages remain out of scope but the i18n setup allows adding them later.
3. Delivery in one city by pincode list.
4. Prices are GST-inclusive retail prices (no separate tax line / GST invoice in v1).
5. Returns of delivered items are out of scope for v1 (cancellations and refunds of undelivered orders are in scope).
6. *(Rev 3.1)* Loose items: the customer is **charged for exactly the ordered quantity** and the packer weighs out exactly that amount. v1 has **no actual-weight re-pricing and no automatic refund or charge for weighing differences**. Differences between system stock and physical stock are corrected only by separate admin inventory adjustments (`weighing_variance`, §21.4), which never touch orders or payments.
7. *(Rev 3)* The admin dashboard is built with the same i18n system; Hindi admin labels are included, but admin-only technical terms (SKU, CSV) stay in English with a short Hindi explanation.
8. *(Rev 3)* Audio assistance is a convenience, best-effort, and depends on the customer's browser and installed voices; it is never required to order.
9. *(Rev 3.1)* The first real launch is a **pilot on free hosting** (§17.1) after owner acceptance (§17.8); reliable 24/7 production requires a separately approved paid API instance.
10. *(Rev 3.1)* The catalogue is a general grocery catalogue; no age-restricted products and no age-verification flow are in scope.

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

---

## 21. Packaged and loose products  *(Rev 3, new)*

### 21.1 Concepts
| | Packaged | Loose |
|---|---|---|
| Examples | 1 kg rice packet, 500 g dal packet, 1 L oil bottle, biscuit packet | Toor/moong/chana dal, rice, sugar, atta, besan, poha, other grains & pulses sold from bulk |
| Customer chooses | a variant + number of packs (1, 2, 3…) | a quantity: quick choice (250 g, 500 g, 1 kg, 2 kg) or custom amount (if allowed) |
| Price | fixed per pack (`price`, `mrp`) | rate per unit (`₹120 per 1 kg`), line price computed |
| Stock | whole packs | integer grams / ml / pieces |
| SKU | one per pack size | one per loose variant (e.g. `TOOR-LOOSE`) |
| Data | `variants[]` with `kind:"packaged"` (unchanged) | `variants[]` with `kind:"loose"` + `loose` config (§4) |

Units supported: weight (`g`, `kg` → base `g`), volume (`ml`, `l` → base `ml`), counted (`piece`, `packet`, `dozen`, `pack` → base `piece`; `dozen` = 12). Mixing measures in one variant is impossible by schema.

### 21.2 Customer experience (product card and detail page)
- Product card shows the image, name (current language), and "₹120 / kg" (loose) or "₹179 · 1 kg" (packaged).
- **LooseQuantityPicker**: a row of large preset chips, each showing quantity **and** price ("500 g · ₹60"), a "Other quantity / दूसरी मात्रा" chip (only if `allowCustomQty`) opening a big −/+ stepper that moves by `stepQty` with the quantity shown large ("750 g") and the price updating live, plus availability ("In stock" / "Only 1.2 kg left" / "Out of stock") — all **before** "Add to cart".
- Chips above available stock are disabled with a visible reason. The client price comes from `@mks/shared`; a debounced `POST /cart/line-quote` confirms custom quantities.
- In the cart, loose lines show "Toor Dal · 750 g · ₹90" with the same picker to change quantity; packaged lines keep the pack stepper.

### 21.3 Pricing, inventory and order workflow (summary)
1. **Quote**: `pricing.service` validates quantity rules and computes `linePrice` (integer paise, half-up once per line) — §5.1.
2. **Place order**: in one transaction, conditional `$inc` on base-unit stock (`stock ≥ qty`), `InventoryMovement` with `stockUnit`, slot booking, order with full snapshot (rate, qty, unit, labels in both languages) — §5.2.
3. **Pack**: pick list in kg/L per SKU, per-order weights on slips — §14.
4. **Cancel / expire**: restore exactly the snapshot quantity — §5.4.
5. **Admin edits**: price-only and stock-only updates are separate endpoints; rate changes never affect existing orders (snapshot); stock edits go through `inventory.service`.

### 21.4 Weighing policy (v1)  *(Rev 3.1)*
| Situation | What happens |
|---|---|
| Customer orders 750 g | Charged for 750 g; stock reduced by 750 g in the order transaction |
| Packing | Packer weighs out 750 g; "Mark Packed" records 750 g; no weight is typed in |
| Physical stock count differs from system stock (spillage, scale drift, generous weighing) | Admin records an inventory adjustment with reason `weighing_variance` and a note; it changes stock only |
| Customer reports a different weight | **No automatic refund or extra charge.** Before delivery, normal cancellation rules apply (§5.4). After delivery, returns/refunds are out of scope for v1 (§19 #5): the shop resolves it with the customer directly (WhatsApp/phone) outside the system; if goods are replaced, the stock change is recorded as an admin adjustment |
| Future (not v1) | "Approximate weight, final price after weighing" would need new order fields, payment adjustment and customer consent — requires a separate design and approval |

### 21.5 Migration (no breakage for packaged products)
`scripts/migrate-rev3.js` (idempotent, dry-run by default): sets `kind:"packaged"` on variants lacking it, builds `searchTermsHi` and `searchAliases`; the English text index is unchanged. No packaged field is renamed, retyped or removed; Phase 1 API responses keep all current fields (new ones are additive). The seed gains loose staples with Hindi names; existing seed products keep their SKUs.

---

## 22. Hindi and English  *(Rev 3, new)*

### 22.1 Mechanics
- **Library**: i18next + react-i18next; language detector order `localStorage` (`mks_lang`) → `navigator.languages` (any `hi*` → Hindi) → `StoreSettings.defaultLanguage`. `fallbackLng: "en"`; `supportedLngs: ["en","hi"]`. English bundle loads with the app; Hindi namespaces are lazy-loaded chunks (small, cached by the browser).
- **Switching**: header pill "EN | हिं" — one tap, instant, no reload; also in the mobile menu and on the first-visit sheet ("भाषा चुनें / Choose language" with two big buttons). Logged-in users' choice is saved to `User.preferences.language`; on login the saved choice wins over the device one.
- **Resource files**: `client/src/i18n/locales/{en,hi}/<namespace>.json`, one namespace per feature (common, nav, catalog, product, cart, checkout, payment, orders, account, errors, units, a11y, admin). Keys are semantic (`cart.addToCart`), never English sentences. Plurals via i18next plural keys. Numbers and prices use `en-IN` digits (₹1,20,000) in both languages (Hindi readers in shops use Western digits); dates via `Intl.DateTimeFormat('hi-IN' | 'en-IN')`.
- **Server-generated text** (WhatsApp templates, reset emails, packing slips) lives in `server/src/i18n/messages.{en,hi}.js`. API errors carry `code` + `params` and are translated on the client (§6).
- **Units**: `units.json` maps `g/kg/ml/l/piece/packet/dozen` to "ग्राम/किलो/मि.ली./लीटर/पीस/पैकेट/दर्जन"; quantities render as "750 ग्राम", "1.5 किलो".
- **Admin content**: product and category names/descriptions in both languages (English required, Hindi optional with a "missing Hindi" filter). No machine translation API is used; the admin form may offer a "copy English" helper only.

### 22.2 Core vocabulary (simple, natural Hindi)
| English | Hindi |
|---|---|
| Home | होम |
| Search Products | सामान खोजें |
| Add to Cart | कार्ट में जोड़ें |
| Buy Now | अभी खरीदें |
| My Orders | मेरे ऑर्डर |
| Select Quantity | मात्रा चुनें |
| Checkout | ऑर्डर करें |
| Delivery | घर पर डिलीवरी |
| Store Pickup | दुकान से लें |
| Out of Stock | सामान उपलब्ध नहीं है |
| Other quantity | दूसरी मात्रा |
| Only {{qty}} left | सिर्फ़ {{qty}} बचा है |
| Added to cart | कार्ट में जुड़ गया |
| Order placed | ऑर्डर हो गया |
| Pay on delivery | सामान मिलने पर पैसे दें |
| Order status: Pending / Confirmed / Packed / Out for Delivery / Delivered / Cancelled | ऑर्डर मिला / पक्का हुआ / पैक हो गया / रास्ते में है / पहुँच गया / रद्द हुआ |

All strings are written in everyday spoken Hindi with common English loanwords (कार्ट, ऑर्डर, डिलीवरी) where those are what customers actually say. A native-speaker review is part of Phase 8.

### 22.3 Layout with Hindi
Noto Sans Devanagari in the font stack; line-height ≥ 1.6; no fixed heights or single-line truncation on translatable text; buttons and chips size to content with min-widths; tested at 320–1280 px (§16).

### 22.4 Hindi search  *(rewritten in Rev 3.1)*
Built on the existing Phase 2 search service (word-start matching, Romanised synonyms such as `chawal → rice`, typo suggestions) — extended, not replaced.

**Principles**
- **Canonical spelling is preserved.** `nameHi` is stored and displayed exactly as the admin entered it (after NFC). Normalisation is limited to Unicode-equivalence (NFC, which also unifies precomposed and decomposed nukta letters), removing zero-width characters *for matching only*, trimming and collapsing spaces. **No folding of semantically distinct vowels or marks** (ि/ी, ु/ू, ं/ँ, nukta letters stay distinct in stored and indexed terms).
- **Explicit terms first.** The primary Hindi mechanism is the indexed `searchTermsHi` (canonical Hindi name tokens + admin keywords + curated synonyms) and `searchAliases` (curated Romanised transliterations). Spelling variants that customers really type (e.g. "चाँवल" for चावल, "मूँग" for मूंग) are added as **explicit aliases** in the curated dictionary or per product — not by a global rule.
- **No dependence on MongoDB English stemming for Hindi.** Hindi fields are not in the text index; the English text index continues to serve English fields only.

**Query pipeline** (`hindiSearch.js`, bounded to 60 characters)
1. Normalise the query (NFC, zero-width removal, lower-case Latin, collapse spaces); detect script per token (Devanagari / Latin / mixed).
2. **Exact & prefix match** Devanagari tokens against `searchTermsHi`, Latin tokens against `searchAliases` and the existing English fields.
3. **Synonym expansion** via the curated dictionary (`server/src/services/hindiDictionary.js`, reviewed in Phase 8): e.g. शक्कर → चीनी/sugar, अरहर/तुअर → तूर/toor, गेहूँ का आटा → आटा/atta, plus Romanised aliases (toor/tuar/tur/arhar, moong/mung, chana/channa, cheeni/chini, aata/atta, chawal/chaval).
4. **Optional fuzzy fallback** only if steps 2–3 find nothing: edit distance 1 over Devanagari **grapheme clusters** (or Latin letters) for queries ≥ 3 graphemes, against the indexed terms only; results labelled "Showing results for …" and ranked below any exact match. Can be turned off in StoreSettings.
5. Rank: exact Hindi/English name > exact alias/synonym > prefix > keyword > fuzzy; merge with the English text-index results.

Limits: coverage depends on the curated dictionary and per-product keywords — an unseen spelling may need an alias added by the admin; the admin product list's "missing Hindi" filter helps keep this complete. No external transliteration or translation service is used.

---

## 23. Accessibility and simple use  *(Rev 3, new)*

Target: WCAG 2.2 AA where it applies, plus extra simplicity for customers who cannot read comfortably.

### 23.1 Principles
- **Pictures + icons + few words**: product images on every card (placeholder with category icon if missing); icon + label on every action; prices large and bold.
- **Big targets**: ≥ 48 px primary controls, ≥ 44 px everything, 8 px gaps (§7).
- **Fewer steps**: "Add to cart" turns into the quantity control in place; sticky "View cart ₹X" bar; one-tap "Buy again" from My Orders; reorder of loose items keeps the same weight.
- **Clear feedback**: after every action, a toast with icon + short text ("✓ कार्ट में जुड़ गया"), a cart-count bump animation (respecting `prefers-reduced-motion`), optional short vibration on supported phones; errors in red **with** an icon and a sentence saying what to do.
- **Readable**: 16 px+ text, contrast fixes (§7), text-size toggle, no information by colour alone, no timeouts on customer screens except payment.
- **Semantics**: real buttons/links, labelled inputs, `aria-live` for cart and price updates, focus visible, skip-to-content link, correct `lang` attribute.

### 23.2 Simple checkout
One page with three big numbered blocks — ① Address / pickup ② Time ③ Payment — pre-filled with the default address, earliest available window and the last-used payment method; each block collapses to a one-line summary once valid. A large sticky "Place order — ₹X" button. Phone and pincode fields use numeric keypads. The success screen shows a big tick icon, order number, delivery window and a "Send to shop on WhatsApp" button. Existing rules (store status, slots, pincode, minimum order, idempotency) are unchanged.

### 23.3 Optional audio assistance (browser-native, free)
| Feature | API | Where | Fallback |
|---|---|---|---|
| Read aloud | `speechSynthesis` + `SpeechSynthesisUtterance` (`lang` `hi-IN` / `en-IN`) | 🔊 buttons next to: product name + price, quantity picker, cart total, each checkout step instruction, order status | Button hidden if `speechSynthesis` is missing or no voice exists for the current language (never reads Hindi with an English voice) |
| Voice search | `SpeechRecognition` / `webkitSpeechRecognition`, `lang` from UI, `continuous=false`, `interimResults=true`, `maxAlternatives=3` | 🎤 button in the search box | Button hidden where unsupported (e.g. Firefox); typed search always present |

Rules:
- **Optional**: nothing speaks or listens unless the customer taps a button; ordering never depends on audio. A global "Audio help" switch in the menu hides all speaker/mic buttons.
- **Privacy notice before permission** *(Rev 3.1)*: the first tap on 🎤 opens our own notice sheet **before** `recognition.start()` is called (that call is what triggers the browser's microphone prompt). The notice, in the current language with icons, says: voice search is optional; the shop's app does not record, upload or save your voice; **your browser may send the audio to its own speech service (for example Google, Microsoft or Apple) to turn it into text**, under that company's privacy terms; you can type instead. Buttons: **Continue with voice** / **Type instead**. Only "Continue" proceeds to the browser prompt. The choice is remembered on the device; an ⓘ link next to the mic reopens the notice at any time, and the notice reappears if the browser changes or permission was reset.
- **Single-shot**: one recognition session per tap (`continuous=false`); it stops on the first final result, on error, on a second tap, or after 8 s; a visible "Listening… tap to stop" state with a pulsing mic. Never started automatically, never restarted in the background, stopped on navigation or when the tab is hidden.
- **No audio in our system**: the app uses no `MediaRecorder`/`getUserMedia` capture of its own, has **no backend endpoint that accepts audio**, and stores or logs nothing audio-related; only the recognised **text** is placed in the search box, exactly like typed text, and is not logged separately.
- **Permissions**: if the browser permission is denied, a help sheet explains how to re-enable it, and typed search is focused.
- **Read-aloud privacy**: prefer voices with `localService === true`; read-aloud is limited to UI instructions, product names, prices, cart total and order status — **never** addresses, phone numbers or payment details.
- **Robustness**: voice list loaded via `voiceschanged`; speech cancelled on navigation; errors (`no-speech`, `not-allowed`, `network`) mapped to friendly translated messages.

### 23.4 Visual shopping (picture-first navigation)  *(Rev 3.1)*
Goal: a customer who reads little can find dal, rice or oil by **recognising pictures**, not by reading menus.
- **Homepage starts with large category cards** (below the search bar, above promotions): 2 columns on phones, 3–4 on tablets, 6 on desktop; each card ≥ 140 px tall with a **real product photograph** filling most of the card, a recognisable lucide/category icon badge, and a short label in the current language (one or two words, e.g. "दाल", "चावल", "तेल") with the other language in smaller text underneath (switchable off in Settings).
- **Second level is also pictures**: tapping "दाल / Dal" shows big sub-category or product-type cards (तूर, मूंग, चना, मसूर…) with photos of the actual grain, then products. At most two picture levels before products.
- **Picture mode** (header menu toggle, remembered in `User.preferences.visualMode` / localStorage): product lists switch to large picture cards (1–2 per row on phones) showing photo, price and a big "+ / कार्ट में जोड़ें" button; secondary text (brand, MRP strike-through, tags) hidden. Default off; turned on automatically for nobody — the first-visit sheet offers it with a picture example.
- **Images**: categories get `tileImage` (photo, uploaded via Cloudinary, auto-resized/`f_auto`) and `tileIcon`; missing photo → category colour + large icon (never a blank card). Admin dashboard flags categories and products without photos.
- **Accessibility kept**: every card is a single real link/button with an accessible name = label text; images have **alt text in both languages** (`altEn`/`altHi`, defaulting to the label) or `alt=""` when the label already says the same thing; cards are reachable in DOM order with Tab, activated with Enter/Space, with a visible focus ring; colour is never the only cue; text size toggle scales labels.
- **Performance**: images lazy-loaded below the fold, fixed aspect ratio to avoid layout shift, small (~30–60 KB) transformed versions to stay within Cloudinary credits.

---

## 24. Conflicts with the existing architecture / Phase 1 code  *(Rev 3, new)*

| # | Conflict | Resolution |
|---|---|---|
| 1 | §19 assumption "English UI (Hindi later)" | Superseded: Hindi from Phase 1A |
| 2 | Phase 1 components contain hard-coded English strings | Retrofitted to `t()` in Phase 1A |
| 3 | Phase 1 `Product.js` variant has no `kind`; `UNITS` includes `pack` (missing from Rev 2 §4) | Add `kind` (default `packaged`) + `loose` sub-schema; §4 now lists `pack`. Additive, non-breaking |
| 4 | Rev 2 "qty" always meant packs; `soldCount` += qty | `qty` = integer in the variant's stock unit; loose lines add 1 to `soldCount` (§5.2) |
| 5 | Low-stock threshold default 5 (packs) meaningless for grams | Separate loose defaults per base unit (§4 StoreSettings) |
| 6 | Text index is English-only; Hindi needs separate handling; a document field named `language` could change text-index language | Text index stays English-only with `language_override` set to an unused field; Hindi uses explicit `searchTermsHi` + `searchAliases` + curated synonyms, optional fuzzy (§22.4) |
| 7 | Phase 2 (Rev 2 scope) was completed and committed (`0cadbb3`) before Revision 3 was approved | Kept as is. **Decided (2026-12-05): Phase 1A next**, which also converts the Phase 2 screens to `t()`; Rev 3 catalogue additions (loose products, Devanagari search, picture mode) form **Phase 2B** (§8) |
| 17 | Plan listed `GET /search?q=`; implementation uses `GET /products?q=` | Plan updated to match the code (§6) |
| 18 | Rev 3 draft proposed folding Hindi vowels/marks and adding Hindi fields to the English text index | Replaced by canonical-spelling terms, explicit aliases and optional fuzzy fallback; text index stays English-only (§22.4) |
| 19 | Rev 3 draft merged guest/account loose lines by taking the larger quantity (silent loss) | Replaced by additive merge with validation, summary and undo (§5.6) |
| 20 | Rev 3 draft mixed "pack exact weight" with weighing variances | Exact-quantity charging; variances are stock-only admin adjustments (§21.4) |
| 21 | Rev 2 §17 described free hosting as suitable to "launch and run" | Split into development / pilot / reliable production; pilot needs owner acceptance (§17.1, §17.8) |
| 8 | Fonts (Plus Jakarta Sans, Inter) lack Devanagari | Add Noto Sans Devanagari (§7) |
| 9 | `brand-600` + white text ≈ 4.4:1 (< AA 4.5:1) | `brand-700` for small text/buttons (§7) |
| 10 | Phase 1 `QuantityStepper` is 32–36 px tall | Resize to 48 px (Phase 1A) |
| 11 | Error responses are `{success, message, details}` (English only) | Add `code` + `params` (additive) for client translation (§6) |
| 12 | WhatsApp templates, packing slips, reset email English-only | Bilingual server message files (§12, §22) |
| 13 | CSV exports without BOM garble Hindi in Excel | UTF-8 BOM on CSV export (§9) |
| 14 | Import columns assume fixed-price variants | `product_type` + loose columns; strict per-type validation (§9) |
| 15 | Root workspaces are `client`, `server` only | Add `shared` workspace (§3) |
| 16 | Microphone not addressed in headers | `Permissions-Policy` microphone=(self) (§15.6) |

No previously approved feature is removed; the free-tier policy (§11) is unchanged. No age-restricted products, age-verification or related ordering rules exist anywhere in this plan or in the committed code (checked 2026-12-05).

---

## 25. Revision 3 — list of modifications

*(Items marked superseded were corrected in Revision 3.1, §26: Hindi search normalisation/text-index plan, loose cart merge rule, weighing wording, deployment verdict.)*

1. **Header / revision history / §0** — Rev 3 status; Phase 1 state and in-progress work noted.
2. **§1 principles** — integer base-unit quantities, shared quantity/price module, bilingual & simple-by-default.
3. **§2 tech decisions** — i18next stack, Noto Sans Devanagari, `shared/` workspace, Web Speech API, axe + Playwright.
4. **§3 folder structure** — `shared/`, `client/src/i18n`, `client/src/accessibility`, new components (LanguageSwitcher, LooseQuantityPicker, TextSizeToggle…), admin form changes, server `i18n/`, `hindiSearch.js`, `textSanitize.js`, `migrate-rev3.js`, `e2e/`.
5. **§4 database** — quantity convention; `User.preferences`; `Category.nameHi/descriptionHi`; `Product.nameHi/descriptionHi/searchKeywordsHi/searchTerms`, image alt text, `variants.kind` + `loose` config, indexes; `InventoryMovement.kind/stockUnit` + `weighing_variance`; Cart qty semantics + merge rule; Order item snapshot additions + `customerLanguage`; packing note; `StoreSettings` loose defaults, language, accessibility; `ImportJob` note.
6. **§5 flows** — loose pricing and rounding (§5.1), loose stock in the order transaction (§5.2), snapshot-based restoration (§5.4).
7. **§6 API** — bilingual payloads, loose variant config, `POST /cart/line-quote`, `PATCH /users/me/preferences`, admin price-only/stock-only endpoints, preview-price, filters, quantity-with-unit adjustments, error `code`/`params`.
8. **§7 design** — contrast rule, Devanagari font & line-height, size/touch targets, icons with words, language switcher and mic in header.
9. **§8 phases** — Phase 1 marked done; new **1A** (language & accessibility foundation) and **7A** (audio assistance); Rev 3 work added to Phases 2–8 with dependencies.
10. **§9 import/export** — `product_type`, loose and Hindi columns, unit parsing, per-type validation, UTF-8 BOM, bilingual instructions.
11. **§11 free tier** — i18next, Noto font, Web Speech API (with privacy/availability limitations), Playwright/axe; no paid service added.
12. **§12 WhatsApp** — bilingual templates, loose line format, UTF-8 encoding.
13. **§13 inventory** — loose stock through the same atomic path, events with units.
14. **§14 store operations** — pick list and slips for loose items.
15. **§15.6 security (new)** — quantity validation, loose config validation, Unicode/ZWJ handling, search input limits, static translations, microphone policy, no audio storage.
16. **§16 testing** — loose products, language support, accessibility test tables.
17. **§18 / §19** — new inputs needed; assumption 2 superseded; assumptions 6–8 added.
18. **New §21–§24** — loose products, Hindi/English, accessibility & audio, conflicts.

---

## 26. Revision 3.1 — final corrections (list of modifications)

1. **Project status (§0, header, §6, §8, §24)** — verified git state: Phase 1 (`7e3397a`) and Phase 2 (`0cadbb3`) committed, 46 tests passing, only this document uncommitted. §0 split into historical inspection (0.1) and current state (0.2: completed / uncommitted / planned). Phase 2 marked done; its Rev 3 additions moved to new **Phase 2B** after 1A; 1A now also retrofits Phase 2 screens. §6 records implemented endpoints, drops `GET /search` in favour of the implemented `GET /products?q=`, and fixes the reviews path.
2. **Loose weighing (§4 Order.packing, §4 InventoryMovement, §14, §19 #6, new §21.4)** — customers charged for exactly the ordered quantity; packer weighs out that amount; `weighing_variance` is a stock-only admin adjustment never linked to orders; no actual-weight re-pricing or automatic refunds in v1; post-delivery complaints handled outside the system consistent with §19 #5. Migration section renumbered to §21.5.
3. **Cart merging (§4 Cart, new §5.6, §6, §8 Phase 3, §16)** — silent max-quantity merge replaced by additive merge, limit reductions reported, insufficient-stock lines kept and flagged (checkout blocked until resolved), unavailable lines kept, merge summary with undo, idempotent `mergeId`; new `POST /cart/merge` and `/revert`; merge test table.
4. **Hindi search (§3, §4 Product fields & indexes, §15.6, §16, §21.5, §22.4, §24)** — canonical spelling preserved; normalisation limited to NFC/zero-width removal; no vowel or mark folding; explicit `searchTermsHi` + `searchAliases` + curated `hindiDictionary.js` as primary mechanism; optional grapheme-level fuzzy fallback (toggle in StoreSettings); Hindi fields removed from the English text index; tests for Hindi names, Romanised names, synonyms, no folding, fuzzy, safety.
5. **Price arithmetic (§3 `shared/limits.js`, §4 loose rate, §5.1, new §5.7, §15.6, §16)** — explicit limits for prices, rates, quantities, stock, lines, line and order totals; safe-integer input validation; BigInt intermediates with half-up rounding; cap check before converting back; decimal-string rupee parsing; overflow and large-price tests.
6. **Free-tier deployment (§11 Render row, §17.1–§17.2 rewritten, new §17.8, §4 StoreSettings `deploymentStage`/`launchAcceptance`, §8 Phase 8, §16, §19 #9)** — development / pilot / reliable-production stages; Render Free described as pilot-only, not always-on; cold starts, restarts, webhook delays and background-job limits tabulated with mitigations; owner acceptance required before real launch; free-tier-only policy unchanged.
7. **Audio privacy (§3, §11, §15.6, §23.3, §8 Phase 7A, §16)** — own privacy notice before the browser microphone prompt, disclosing possible external browser speech processing; single-shot recognition rules tightened; no audio capture, endpoint or storage; online TTS voices disclosed, local voices preferred, no personal data read aloud.
8. **Visual shopping (§3, §4 User/Category/StoreSettings, §6 preferences, §8 Phases 1A/2B, new §23.4, §16)** — picture-first category tiles with photos, icons and short bilingual labels; second picture level; optional Picture mode for listings; bilingual alt text, keyboard access, image fallbacks; tests.
9. **Final validation** — all `§` cross-references checked (fixed `§6.2` → `§5.4`, `§21.3` → `§5.1/§5.7`, weighing/migration numbering); assumptions reordered and extended (§19 #9, #10); conflicts table extended (§24 #17–#21); revision history updated; no age-restricted product, age-verification or related ordering functionality exists in this document or the committed code.


---

## 27. Phase 6B — admin team & control  *(Rev 3.2, new)*

**Baseline.** Phase 6 gives one role, `admin`, with full access to all ten admin sections (overview, products, categories, inventory, orders, packing, customers, coupons, settings, import/export). The server already enforces `protect` + `adminOnly` on every `/api/v1/admin/*` route, and `phase6.adminAuth.test.js` enumerates them. The gap is that the shop owner can't give a packer or helper limited access, can't see who changed what, and can't moderate reviews. Phase 6B closes that gap without removing any Phase 6 feature.

### 27.1 Roles and permissions
- `User.role`: `customer` | `staff` | `manager` | `owner`. `migrate-roles.js` (idempotent) changes every `admin` to `owner`; the code keeps accepting `admin` as an alias for `owner` until the migration has run in every environment.
- **`shared/permissions.js`** is the single source: `PERMISSIONS` (stable codes such as `orders.view`, `orders.status.packing`, `orders.status.any`, `orders.cancel`, `orders.refund`, `products.view`, `products.edit`, `inventory.adjust`, `customers.view`, `customers.manage`, `coupons.manage`, `import.apply`, `export.run`, `settings.edit`, `store.pause`, `store.acceptLaunch`, `reviews.moderate`, `team.manage`, `activity.view`) and `ROLE_PERMISSIONS` per role. The server and the client both import it.
- Server: `staffOnly` replaces `adminOnly` at the router level. Every route adds `requirePermission(code)`; a route without a declared permission fails the enumeration test (§16). The client gate (`AdminRoute`, sidebar) is a convenience only.

| Area | Staff (packer) | Manager | Owner |
|---|---|---|---|
| View orders, packing queue, pick list, packing slips | ✅ | ✅ | ✅ |
| Change order status | packing steps only (`confirmed → packed → ready/out_for_delivery`) | ✅ | ✅ |
| Products, categories, stock | view only | ✅ edit, adjust stock | ✅ |
| Customers | — | view (contact details masked except for their open orders) | ✅ incl. reset link |
| Cancel orders | — | ✅ (reason required) | ✅ |
| Refunds (initiate / manual) | — | — | ✅ |
| Coupons, import apply, exports | — | ✅ | ✅ |
| Settings, delivery windows, banners | — | — | ✅ |
| Pause / resume store | — | ✅ | ✅ |
| Accept launch (§17.8), store mode | — | — | ✅ |
| Review moderation | — | ✅ | ✅ |
| Team page, activity log | — | — | ✅ |

### 27.2 Team page (`/admin/team`, owner only)
- **List**: name, role, contact, last admin action, status (active / disabled / invited).
- **Add someone**, two ways:
  1. **Promote** an existing customer account by email or phone and pick `staff` or `manager`.
  2. **Invite link**: the owner enters an email and a role; the server creates an `AdminInvite` (token hash only, 24 h, single use). The link goes out through the existing password-reset email channel, or in development it is shown once on screen and logged, same as §15.2. The new person sets their own name and password on `/invite/:token`. The owner never types or sees anyone else's password.
- **Change role**, **disable / enable**, and **log out everywhere** (`refreshTokenVersion` bump). Disabling also blocks login and ends the session on the next request.
- **Safety rules**: the last active owner can't be demoted, disabled or removed (409, plain-language message). An owner can't demote themselves. Additional owners are allowed but need a confirmation step. Every action asks for confirmation and writes an activity record.

### 27.3 Activity log (`/admin/activity`, owner only)
- Every state-changing admin route (product/price/stock edits, order status, cancellations, refunds, coupons, settings, store pause/resume/mode, import apply, review moderation, team changes) writes one `AdminAuditLog` record (§4) **after** the change succeeds, in the same transaction where one exists.
- Summaries hold only the changed fields (e.g. price ₹52 → ₹55, stock +5 kg, reason). They never hold passwords, tokens, payment secrets or full customer addresses.
- Page: newest first, filters for person, action and date; each row is a plain sentence in the chosen language ("Ravi changed the price of Toor Dal 1 kg from ₹160 to ₹165"). CSV export for a date range.
- Append-only (no edit or delete route). TTL 365 days keeps it inside Atlas M0 (§11); expected size is well under 10 MB/year for one shop.

### 27.4 Review moderation
- `Review` gains `hidden: Boolean`, `hiddenReason`, `hiddenBy`, `reportCount`. Hidden reviews are left out of public lists and the rating average (recomputed on change).
- Admin list with filters visible / hidden / reported; hide or show with a reason. Customers can report a review (rate-limited, one report per account per review).

### 27.5 Admin experience
- `GET /admin/me` returns the role and permissions; the sidebar (`adminNav.js` gains a `permission` field per section) shows only what the person may use. A direct URL to a hidden section shows a friendly "You don't have access to this — ask the owner" screen, and the API still answers 403.
- Buttons the person can't use are hidden, not just disabled, so staff screens stay simple.
- **Staff "today's tasks" card** on Overview: orders to pack by delivery window, items running low. One tap opens the packing queue.
- Same Rev 3 rules as the rest of admin: Hindi/English labels, controls ≥ 48 px, plain-language errors (§22, §23).

### 27.6 Security notes
- Role changes, disable and logout-all take effect on the **next request**, because `protect` reloads role / isActive / `refreshTokenVersion` from the database (no role in a long-lived token).
- Invite and promote endpoints use `checkOrigin` and `adminWriteLimiter`. Accepting an invite uses the auth rate limit, and the §15.1 password policy applies to invited accounts.
- Socket.IO admin rooms (§13) join by permission (`orders.view`), not by role name.

### 27.7 Free-tier impact
No new paid service. Two small collections (`AdminAuditLog`, `AdminInvite`), both with TTL indexes. Emails use the existing reset-email path (§15.2). The free-tier policy in §11 is unchanged.

### 27.8 Order of work and done-when
6B.1 roles + permissions + migration → 6B.2 team page + invites → 6B.3 activity log → 6B.4 review moderation and 6B.5 admin experience. Done when the §16 tests "Role permissions", "Team safety", "Activity log" and "Review moderation" pass, all Phase 6 tests still pass, and each role has been verified in the browser at 360 px and 1280 px.

### 27.9 Revision 3.2 — list of modifications
1. **Header and revision history**: Rev 3.2 entry.
2. **§4 User**: `role` gains `staff` / `manager` / `owner` (`admin` → `owner`), plus a new `staffMeta` field. **§4** adds the new `AdminAuditLog` and `AdminInvite` models.
3. **§6 API**: new rows for Admin – team, activity, reviews and me, the public invite endpoints and the review report endpoint. The admin guard note now describes `staffOnly` + `requirePermission`.
4. **§8 Phases**: new **6B** row after 6, plus a dependency note (after 6, before the §17.8 acceptance).
5. **§15.1**: `create-admin` creates an owner; everyone else is added from the Team page.
6. **§16 Tests**: new rows for Role permissions, Team safety, Activity log and Review moderation.
7. **New §27** (this section). Nothing from earlier revisions was removed, and the free-tier policy is unchanged.

## 28. Telegram delivery routes  *(Rev 3.3, new)*

Packed home-delivery orders are grouped into a `DeliveryRoute` and assigned to a `DeliveryPerson`, who works it through the existing Telegram bot and a Mini App (`/driver`). Stop order comes from `services/routing/*` (OSRM `table` distances + Held–Karp ≤ 10 stops, heuristics above); order status changes reuse `orderLifecycle.js`; live updates reuse Socket.IO (rooms `admin`, `driver:<id>`). Drivers authenticate with Telegram initData exchanged for a 30-minute driver token — never the customer/admin session. Everything is optional and free; without Telegram or routing settings the feature is off or keeps the admin's order.

- Setup, daily use, API and troubleshooting: [DELIVERY_ROUTES.md](DELIVERY_ROUTES.md)
- Plan and decisions: [DELIVERY_ROUTES_PHASE0_PLAN.md](DELIVERY_ROUTES_PHASE0_PLAN.md)
- Security review and accepted risks: [DELIVERY_ROUTES_SECURITY_REVIEW.md](DELIVERY_ROUTES_SECURITY_REVIEW.md)
