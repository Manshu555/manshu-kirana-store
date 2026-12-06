# Manshu Kirana Store

Online grocery store for **Manshu Kirana Store** — a neighbourhood kirana shop.
React + Vite + Tailwind storefront, Node.js + Express + MongoDB API.

> Build status: **Phase 2 of 8 complete** (setup, design system, homepage, catalogue with search, filters and product pages). See
> [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full plan and what each phase adds.

## Requirements

- Node.js **20.19+** (tested on 22.18)
- npm 10+
- Internet access on first run (downloads a MongoDB binary of ~100 MB for local development, cached afterwards)
- MongoDB is **not** required locally — see below.

## Quick start (local development)

```powershell
npm install
Copy-Item server/.env.example server/.env
npm run dev
```

- Storefront: http://localhost:5173
- API: http://localhost:5000/api/v1/health

With `MONGODB_URI` left empty, the API starts an **in-memory MongoDB replica set** (transactions work exactly
like Atlas), seeds 10 categories and 107 products, and **resets on every restart**.

To use a persistent database, put a MongoDB Atlas connection string in `server/.env`:

```
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/?retryWrites=true&w=majority
```

then load the sample catalogue once:

```powershell
npm run seed
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API (port 5000, auto-restart) + storefront (port 5173) together |
| `npm run build` | Production build of the storefront into `client/dist` |
| `npm test` | API test suite (Vitest + Supertest on an in-memory replica set) |
| `npm run seed` | Wipes and re-seeds catalogue + store settings in the database at `MONGODB_URI` |
| `node server/src/scripts/resolve-seed-images.js` | (Dev helper) finds freely licensed photos for seed products |
| `npm run telegram:webhook -w server -- https://<api-host>` | Registers the delivery bot's Telegram webhook (once, after deploying) — see [docs/DELIVERY_ROUTES.md](docs/DELIVERY_ROUTES.md) |

## Project structure

```
client/   React storefront (Vite, Tailwind v4, Redux Toolkit, React Router)
server/   Express API (Mongoose, zod validation)
docs/     Architecture, deployment and operations guides
```

## Environment variables

All variables are documented in [`server/.env.example`](server/.env.example) and
[`client/.env.example`](client/.env.example). The client only ever receives public values — no secrets.

| Variable | Needed | Notes |
|---|---|---|
| `MONGODB_URI` | Production | Atlas M0 (free). Empty in dev = in-memory DB |
| `CLIENT_ORIGIN` | Always | Allowed browser origins (comma-separated) |
| `AUTO_SEED` | Optional | Seed automatically when the database is empty |

Delivery routes (Telegram bot + Mini App for delivery people, free OSRM routing) add `TELEGRAM_WEBHOOK_SECRET`,
`TELEGRAM_BOT_USERNAME`, `DRIVER_APP_URL`, `DRIVER_SESSION_SECRET` and `ROUTING_PROVIDER` — all optional; see
[docs/DELIVERY_ROUTES.md](docs/DELIVERY_ROUTES.md).

Later phases add JWT secrets (Phase 3), Cloudinary (Phase 6), Razorpay (Phase 7) and others — each is listed in
`.env.example` with the phase that needs it. Integrations stay switched off until their credentials are set.

## Seed data & images

The sample catalogue (`server/src/seed/data`) uses real Indian grocery brands at realistic prices. Product photos
come from **Open Food Facts** (CC BY-SA) and **Wikimedia Commons** (free licences) and are placeholders for
development — replace them with your own shop photos from the admin panel (Phase 6). Products without a photo show
a neutral illustrated tile.

Store details (address, phone, WhatsApp number, delivery pincodes, hours) in the seed are **placeholders** — they
will be editable in Admin → Settings (Phase 6).

## Deployment

Planned: Cloudflare Pages (storefront) + Render free web service (API) + MongoDB Atlas M0, documented in Phase 8.
Read [docs/ARCHITECTURE.md §17](docs/ARCHITECTURE.md) for the free-tier limitations (the free API server sleeps
after 15 minutes of inactivity).
