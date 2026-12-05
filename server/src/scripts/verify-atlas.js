/**
 * Verifies that a MongoDB Atlas cluster supports multi-document ACID transactions
 * (both commit and abort) before launching pilot/production (ARCHITECTURE.md §10.2).
 *
 * Usage: MONGODB_URI="mongodb+srv://..." npm run verify:atlas
 */
import mongoose from 'mongoose';
import { env } from '../config/env.js';

async function main() {
  const uri = process.env.MONGODB_URI || env.MONGODB_URI;
  if (!uri) {
    console.error('[verify:atlas] Set MONGODB_URI to your Atlas connection string.');
    process.exit(1);
  }

  await mongoose.connect(uri, { dbName: env.MONGODB_DB_NAME, serverSelectionTimeoutMS: 15_000 });
  const db = mongoose.connection.db;
  const hello = await db.admin().command({ hello: 1 });
  if (!hello.setName) {
    throw new Error('Cluster is not a replica set — transactions are unavailable.');
  }

  const col = db.collection('_atlas_txn_verify');
  const probeId = `probe-${Date.now()}`;

  // 1. Test committed transaction
  const s1 = await mongoose.startSession();
  try {
    await s1.withTransaction(async () => {
      await col.insertOne({ _id: probeId, step: 'init' }, { session: s1 });
      await col.updateOne({ _id: probeId }, { $set: { step: 'committed' } }, { session: s1 });
    });
  } finally {
    await s1.endSession();
  }
  const committedDoc = await col.findOne({ _id: probeId });
  if (committedDoc?.step !== 'committed') throw new Error('Committed transaction did not persist.');

  // 2. Test aborted transaction rollback
  const s2 = await mongoose.startSession();
  try {
    await s2.startTransaction();
    await col.updateOne({ _id: probeId }, { $set: { step: 'aborted' } }, { session: s2 });
    await s2.abortTransaction();
  } finally {
    await s2.endSession();
  }
  const afterAbort = await col.findOne({ _id: probeId });
  if (afterAbort?.step !== 'committed') throw new Error('Aborted transaction leaked changes.');

  await col.deleteOne({ _id: probeId });

  let version = 'unknown';
  try {
    version = (await db.admin().buildInfo()).version;
  } catch {
    /* M0 may restrict buildInfo */
  }

  console.log(`[verify:atlas] OK — replica set "${hello.setName}", MongoDB v${version}, commit + abort verified.`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('[verify:atlas] FAILED:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
