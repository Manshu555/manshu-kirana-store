import mongoose from 'mongoose';
import { env } from './env.js';

let memoryReplSet = null;

/**
 * Connects to MongoDB.
 * - MONGODB_URI set  -> Atlas / any replica set.
 * - MONGODB_URI empty -> in-process replica set (development & tests only),
 *   so multi-document transactions behave like Atlas.
 */
export async function connectDB({ uri = env.MONGODB_URI, dbName = env.MONGODB_DB_NAME } = {}) {
  let mongoUri = uri;
  let inMemory = false;

  if (!mongoUri) {
    if (env.isProd) throw new Error('MONGODB_URI is required in production');
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    memoryReplSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    mongoUri = memoryReplSet.getUri();
    inMemory = true;
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 15000 });
  return { inMemory };
}

/**
 * Verifies the deployment is a replica set and can commit a multi-document
 * transaction. The app refuses to run without this (stock safety depends on it).
 */
export async function verifyTransactions() {
  const db = mongoose.connection.db;
  const hello = await db.admin().command({ hello: 1 });
  if (!hello.setName) {
    throw new Error('MongoDB is not a replica set: transactions are unavailable');
  }
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await db
        .collection('_txn_probe')
        .updateOne({ _id: 'probe' }, { $set: { at: new Date() } }, { upsert: true, session });
    });
  } finally {
    await session.endSession();
  }
  let version = 'unknown';
  try {
    version = (await db.admin().buildInfo()).version;
  } catch {
    /* some hosted tiers restrict buildInfo */
  }
  return { setName: hello.setName, version };
}

export async function disconnectDB() {
  await mongoose.disconnect();
  if (memoryReplSet) {
    await memoryReplSet.stop();
    memoryReplSet = null;
  }
}
