# Manshu Kirana Store — Security Remediation Plan (proposed)

Based on `SECURITY_AUDIT_REPORT.md` (2026-12-06). **Nothing here has been started.** Each phase needs explicit approval by name. Approval to change code locally is not approval to commit, push, deploy, migrate data or change cloud settings.

Rules for every phase: local branch only, smallest change, targeted tests then full suite (`npx vitest run` in `server` with external keys blanked, `shared`, `client`) and `npm run build -w client`, diff review for secrets, stop before commit.

---

## Phase 1 — Contain the two High findings (recommended first)
| Item | Change | Files (expected) | Risk / migration | Acceptance tests |
|---|---|---|---|---|
| H-1 | Build the packing slip with `textContent` (or a shared HTML-escape helper) for every value | `client/src/features/admin/PackingPage.jsx` (+ small helper and test) | None; output looks the same | Payload `<img src=x onerror=…>` in name/address renders as text; no element created |
| H-2 | Set Express `trust proxy` to the verified hop count and/or key limiters on `req.trustedClientIp`; auth limiter keyed by IP + email | `server/src/app.js`, `server/src/routes/auth.routes.js`, other IP limiters, `middleware/proxyTrust.js` | Needs owner to confirm Render/Vercel topology first; wrong value could let clients spoof IPs | Two client IPs get separate buckets; spoofed `X-Forwarded-For` without trusted hop ignored; existing tests pass |

**Pre-requisite owner answers:** Render proxy hops; how Vercel forwards `/api`.

## Phase 2 — Browser hardening
| Item | Change | Files | Risk | Tests |
|---|---|---|---|---|
| M-1 | Add security headers to the frontend host: CSP (start as `Content-Security-Policy-Report-Only`), `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, HSTS | `client/vercel.json` (and Cloudflare `_headers` if that host is kept) | CSP can break Razorpay checkout, OSM tiles/Nominatim, Cloudinary images — report-only first | Config test for header presence; manual preview check of checkout, map, images |
| L-3 | Require `Origin` or `Sec-Fetch-Site` same-origin/same-site on cookie-authenticated mutations | `server/src/middleware/auth.js` | Non-browser clients without Origin would be refused (none known) | Cross-site and header-less mutation requests rejected |

## Phase 3 — Sessions and authentication
| Item | Change | Files | Risk / migration | Tests |
|---|---|---|---|---|
| M-3 | Server-side refresh-token IDs with rotation, revoke on logout, reuse detection | `server/src/services/auth.service.js`, `models/User.js` (or new Session model), `middleware/auth.js` | All users re-login once at rollout; document | Old refresh cookie rejected after logout; reused rotated token revokes session |
| L-1 | Pin `algorithms: ['HS256']`, add `iss`/`aud`, check `type` | same | Existing tokens lack `aud` → accept both for one access-TTL window or force re-login | Wrong alg/aud/type rejected |
| L-2 | Generic lock message, dummy bcrypt for unknown users, IP+account throttling | `auth.service.js`, `auth.routes.js` | Low | Same response/timing class for known vs unknown email |
| L-5 | Optional TOTP for admins | auth service, admin UI | New dependency choice needs approval | Admin login requires second factor when enabled |

## Phase 4 — Payments
| Item | Change | Files | Risk | Tests |
|---|---|---|---|---|
| M-4 | Treat `authorized` as pending (or capture server-side) and assert `currency === 'INR'` | `server/src/services/payment.service.js` | Depends on Razorpay auto-capture setting (owner to confirm) | Mocked `authorized` does not mark paid; currency mismatch rejected |

## Phase 5 — Operational hygiene
| Item | Change | Files | Risk | Tests |
|---|---|---|---|---|
| M-2 | Blank all external credentials under vitest (or skip dotenv in test) | `server/vitest.config.js` (and/or `config/env.js`) | None | Assert env credentials empty in tests |
| L-4 | Move reset token to request body or redact path in logs | `auth.routes.js`, `auth.controller.js`, client reset page, logging | Client + server change together | Logs contain no token |
| L-6 | Backup: URI via env/config file, encrypt archive, retention notes | `server/src/scripts/backup.js`, docs | Needs an encryption tool decision | Script refuses to print/argv the URI |
| L-7 | Upgrade `socket.io-client` (patched `ws`) and track `exceljs` advisories without forced downgrades | `client/package.json`, lockfile | Lockfile change; test realtime | Realtime tests + build pass; `npm audit` re-run |
| I-1 | Privacy notice: Telegram, OpenStreetMap | content pages | None | — |
| I-8 | Restrict admin image URLs to `https:` | `validators/adminProducts.validators.js` | Existing http images (none expected) | Non-https rejected |

## Phase 6 — Owner / cloud verification (no code; owner performs)
Render proxy & env vars, Vercel `/api` routing & headers, Atlas user privileges/IP list/backups and confirmation that the previously shared DB password was rotated, Razorpay auto-capture & webhook secret, Cloudinary unsigned presets disabled, admin account inventory.

## Phase 7 — Regression and re-audit
Full test suites + build, `npm audit` report-only, optional Gitleaks/Semgrep if the owner approves installing them, update the report's residual-risk table.

---

### Suggested order
Phase 1 → Phase 5 (M-2 only, it is tiny and protects future test runs) → Phase 2 → Phase 3 → Phase 4 → rest of Phase 5 → Phase 7, with Phase 6 owner checks in parallel (H-2 and M-4 depend on them).
