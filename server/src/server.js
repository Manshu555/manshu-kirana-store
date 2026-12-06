import http from 'node:http';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { connectDB, disconnectDB, verifyTransactions } from './config/db.js';
import { createApp } from './app.js';
import { Product } from './models/Product.js';
import { runSeed } from './seed/seed.js';
import { syncHouseholdCatalogOnce } from './seed/syncHousehold.js';
import { sweepExpiredPendingOrders } from './services/expirySweep.service.js';
import { attachRealtime, closeRealtime } from './realtime/index.js';
import { isShopAlertConfigured, startShopAlerts } from './services/shopAlert.service.js';
import { ensureAdminAccount } from './services/adminAccount.service.js';

async function main() {
  const { inMemory } = await connectDB();
  const txn = await verifyTransactions();
  console.log(
    `[db] connected (${inMemory ? 'in-memory replica set — data resets on restart' : 'MongoDB'}; ` +
      `replica set "${txn.setName}", v${txn.version}, transactions OK)`,
  );

  if (inMemory || env.AUTO_SEED) {
    const count = await Product.estimatedDocumentCount();
    if (count === 0) {
      const summary = await runSeed({ quiet: true });
      console.log(`[seed] loaded ${summary.categories} categories and ${summary.products} products`);
    }
  }

  // Local development only: the in-memory database starts empty, so an admin can be supplied through
  // DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD (env.js rejects them in production). Never applied to a real database.
  if (inMemory && env.DEV_ADMIN_EMAIL && env.DEV_ADMIN_PASSWORD) {
    try {
      const r = await ensureAdminAccount({ email: env.DEV_ADMIN_EMAIL, password: env.DEV_ADMIN_PASSWORD });
      console.log(`[admin] development admin ${r.action}: ${r.email}`);
    } catch (err) {
      console.error(`[admin] development admin not created: ${err.message}`);
    }
  }

  const app = createApp();
  const server = http.createServer(app);
  attachRealtime(server); // Socket.IO, CORS limited to CLIENT_ORIGIN (§13)
  // Telegram alert to the shop owner for every new order (free; off until TELEGRAM_* are set)
  startShopAlerts();
  console.log(
    `[shop-alert] Telegram new-order alerts ${isShopAlertConfigured() ? 'on' : 'off (set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID)'}`,
  );
  server.listen(env.PORT, () => {
    console.log(`[api] Manshu Kirana Store API on http://localhost:${env.PORT}/api/v1 (${env.NODE_ENV})`);
    if (!inMemory && env.NODE_ENV !== 'test') {
      void syncHouseholdCatalogOnce({
        cloudinaryCreds: {
          cloudName: env.CLOUDINARY_CLOUD_NAME,
          apiKey: env.CLOUDINARY_API_KEY,
          apiSecret: env.CLOUDINARY_API_SECRET,
        },
        log: (msg) => console.log(`[migration] ${msg}`),
      }).then(
        (res) => !res.skipped && console.log('[migration] household catalog synced:', JSON.stringify(res.report)),
        (err) => console.error('[migration] household sync failed:', err.message),
      );
    }
  });

  // Payment-expiry sweep: once at boot (a Render Free instance that slept catches up on wake-up), then on an
  // interval. Orders are also expired lazily when read (expireOrderIfDue). EXPIRY_SWEEP_ENABLED=false turns
  // the timer off; EXPIRY_SWEEP_INTERVAL_MS sets it (default 5 minutes).
  let sweepTimer = null;
  if (env.EXPIRY_SWEEP_ENABLED) {
    sweepExpiredPendingOrders().catch((err) => console.error('[sweep] boot error:', err.message));
    sweepTimer = setInterval(() => {
      sweepExpiredPendingOrders().catch((err) => console.error('[sweep] interval error:', err.message));
    }, env.EXPIRY_SWEEP_INTERVAL_MS);
    sweepTimer.unref();
  }

  const shutdown = async (signal) => {
    console.log(`[api] ${signal} received, shutting down`);
    clearInterval(sweepTimer);
    await closeRealtime().catch(() => {}); // disconnects sockets and closes the HTTP server
    server.close();
    await disconnectDB().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch(async (err) => {
  console.error('[fatal]', err.message);
  if (mongoose.connection.readyState) await disconnectDB().catch(() => {});
  process.exit(1);
});
