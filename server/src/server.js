import http from 'node:http';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { connectDB, disconnectDB, verifyTransactions } from './config/db.js';
import { createApp } from './app.js';
import { Product } from './models/Product.js';
import { runSeed } from './seed/seed.js';
import { sweepExpiredPendingOrders } from './services/expirySweep.service.js';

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

  const app = createApp();
  const server = http.createServer(app);
  server.listen(env.PORT, () => {
    console.log(`[api] Manshu Kirana Store API on http://localhost:${env.PORT}/api/v1 (${env.NODE_ENV})`);
  });

  sweepExpiredPendingOrders().catch((err) => console.error('[sweep] boot error:', err.message));
  const sweepTimer = setInterval(() => {
    sweepExpiredPendingOrders().catch((err) => console.error('[sweep] interval error:', err.message));
  }, 5 * 60 * 1000);
  sweepTimer.unref();

  const shutdown = async (signal) => {
    console.log(`[api] ${signal} received, shutting down`);
    clearInterval(sweepTimer);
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
