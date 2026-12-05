# Route and authorization inventory (read-only, 2026-12-06)

Generated from `server/src/routes/*.js` and `server/src/app.js` at commit `6db1d0e`. All paths are under `/api/v1`. A global IP-keyed limiter covers all of `/api` (see H-2 in the audit report).

Legend: **P** = `protect` (valid access cookie, user reloaded from DB) · **OP** = `optionalProtect` · **A** = `adminOnly` · **O** = `checkOrigin` (CSRF Origin check) · **L** = route-specific rate limiter · **V** = zod validation · Ownership = how the record is scoped to the caller.

## Public (no auth)
| Method | Path | Guards | Notes |
|---|---|---|---|
| GET | /health | — | Reports DB connected state |
| GET | /categories | — | |
| GET | /products, /products/:slug, /products/sections/home | OP, V | Wholesale prices only if account approved |
| GET | /products/:slug/reviews | V | |
| GET | /products/stock | V | `ids` CSV of ObjectIds |
| GET | /search/suggest | V | q ≤ 60 chars |
| GET | /settings/public, /store/status | — | Exposes store pin + radius (intended) |
| GET | /store/slots, /delivery/check, /delivery/check-location | V | Location check validates coordinates |
| POST | /cart/line-quote | L, V | IP-keyed limiter |
| POST | /cart/quote | O, V | Guest quote, no persistence |
| GET | /payments/config | — | Returns public key id only |
| GET | /auth/session | — | Returns whether a session exists |
| POST | /payments/webhook | Raw body + HMAC-SHA256 (timing-safe) + event-ID idempotency | Mounted in `app.js` before `express.json` |
| GET | /wholesale/schedule | OP, V | |

## Authentication
| Method | Path | Guards |
|---|---|---|
| POST | /auth/register | L (auth 10/15 min prod), O, V — role forced to `customer` |
| POST | /auth/login | L, O, V — per-account lockout 5/15 min |
| POST | /auth/logout | O — revokes all sessions only with `allDevices` (M-3) |
| POST | /auth/refresh | O |
| POST | /auth/forgot-password | L, O, V |
| POST | /auth/reset-password/:token | L, O, V — token in URL (L-4) |
| GET | /auth/me | P |

## Customer (signed in)
| Method | Path | Guards | Ownership |
|---|---|---|---|
| PATCH | /users/me/preferences | P, O, V | `req.user` |
| GET/POST | /users/me/addresses | P (+O, V on POST) | embedded in `req.user` |
| PATCH/DELETE | /users/me/addresses/:addressId(/default) | P, O, V | `user.addresses.id(addressId)` |
| GET/PUT/DELETE | /cart | P (+O on writes) | cart by `user` |
| POST/PATCH/DELETE | /cart/items(/:variantId) | P, O, V | cart by `user` |
| POST | /cart/merge, /cart/merge/:mergeId/revert | P, O, V | by `user` |
| POST | /orders | P, O, V | server computes totals; geofence enforced |
| GET | /orders, /orders/:orderId | P, V | `buildOrderFilter` / `buildOrderLookupFilter` add `user` |
| POST | /orders/:orderId/cancel, /retry-payment | P, O, V | same filters |
| POST | /payments/init, /payments/verify | P, O, V | order looked up with `user` |
| GET | /payments/orders/:orderId | P, V | with `user` |
| GET/POST/DELETE | /wishlist(/:productId) | P (+O on writes) | by `user` |
| POST | /products/:id/reviews | P, O, V | reviewer = `req.user` |
| POST | /realtime/ticket | L, P, O | 60 s single-use ticket |
| GET/POST/PATCH/DELETE | /wholesale/account, /account/apply, /crates, /cart, /cart/items, /cart/notes | P (+O, V on writes) | by `user`; approval only by admin |
| POST | /wholesale/cart/quote | OP, O, V | |

## Admin (`router.use(protect, adminOnly, adminReadLimiter)` at `admin.routes.js:147`)
All mutations below also carry **O** and `adminWriteLimiter` (keyed per user), except `POST /products/preview-price` and `POST /coupons/validate` (O only, read-like).

| Area | Endpoints |
|---|---|
| Dashboard | GET /admin/dashboard… |
| Products | GET /products, /products/:id; POST /products, /products/preview-price; PUT /products/:id; PATCH status/variants/stock |
| Uploads | POST /uploads/image (multer, 5 MB, magic bytes) |
| Categories | GET, POST, PUT /:id, DELETE /:id |
| Orders | GET list/:id; PATCH status/payment; POST notes, /refund, cancellation; GET/POST invoices/packing |
| Packing | GET /packing-queue; PATCH packing item |
| Customers | GET list/:id; POST /customers/:id/reset-link (customers only) |
| Coupons | GET, POST, POST /validate, PUT /:id, DELETE /:id |
| Settings/store | GET/PUT /settings (incl. geofence); POST /store/pause, /store/resume, /store/accept-launch; PUT /store/mode |
| Import/export | POST /import/preview, /import/:jobId/commit; GET /import/:jobId(/errors.csv), /export/products/:ext, /export/orders…, /export/inventory-movements.csv (CSV formula-escaped) |
| Wholesale | GET accounts, overview, reports, crates; PATCH account status; POST crate entries |
| Inventory (`phase5.routes.js`, sub-router `admin.use(protect, adminOnly)`) | POST /admin/inventory/adjust (O, V); GET /movements, /low-stock, /verify |

## Realtime (Socket.IO)
`allowRequest` checks Origin against the allow-list; connection requires a valid single-use ticket (HS256 pinned, audience set); account re-checked; admin rooms only for admins.

## Observations
- No route found that returns another user's data without an ownership filter or admin guard.
- Frontend role checks exist but are not the boundary; every admin path is enforced server-side.
- IP-keyed limiters (global, auth, line-quote, ticket) share one bucket behind the proxy — see H-2.
