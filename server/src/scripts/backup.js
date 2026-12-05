/**
 * Creates a gzipped mongodump backup locally (ARCHITECTURE.md §17.5).
 * Backups contain customer data and must NEVER be committed to Git.
 *
 * Usage: MONGODB_URI="mongodb+srv://..." npm run backup
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { env } from '../config/env.js';

const uri = process.env.MONGODB_URI || env.MONGODB_URI;
if (!uri) {
  console.error('[backup] MONGODB_URI is empty. Backups apply to a persistent MongoDB Atlas database.');
  process.exit(1);
}

const outDir = join(process.cwd(), 'backups');
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const archivePath = join(outDir, `manshu-kirana-${stamp}.archive.gz`);

const res = spawnSync('mongodump', [`--uri=${uri}`, `--archive=${archivePath}`, '--gzip'], {
  stdio: 'inherit',
});

if (res.error) {
  console.error('[backup] Failed to launch mongodump (install MongoDB Database Tools):', res.error.message);
  process.exit(1);
}
if (res.status !== 0) {
  process.exit(res.status || 1);
}
console.log(`[backup] Saved backup archive to ${archivePath}`);
console.log(`[backup] To restore: mongorestore --uri="<URI>" --archive="${archivePath}" --gzip`);
