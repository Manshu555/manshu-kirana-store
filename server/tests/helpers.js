import { connectDB, disconnectDB } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { runSeed } from '../src/seed/seed.js';

/** Starts an in-memory replica set, seeds it and returns an Express app. */
export async function setupTestApp() {
  await connectDB({ dbName: `mks_test_${process.pid}` });
  await runSeed({ quiet: true });
  return createApp();
}

export async function teardown() {
  await disconnectDB();
}
