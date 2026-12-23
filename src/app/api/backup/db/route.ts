import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { api, HttpError, json } from '@/server/api';
import { getDb, migrationsFolder } from '@/server/db';
import { env } from '@/server/env';
import { logEvent } from '@/server/events';
import { restoreInPlace, saveBody, snapshot } from '@/server/backup/sqlite';
import { exportFileName } from '@/server/backup/tabular';

/** Largest snapshot accepted for restore. 30 days of 1-minute checks for 100 monitors is ~400 MiB; a year of them would not fit, which is why 365-day retention suits longer intervals. */
const MAX_RESTORE = 2 * 1024 * 1024 * 1024;
const tmpDir = () => path.join(env().dataDir, 'tmp');

/** Consistent snapshot of the whole database (history, settings, secrets) as a download. */
export const GET = api(async (req) => {
  const file = path.join(tmpDir(), `snapshot-${randomUUID()}.db`);
  await snapshot(getDb().$client, file);
  const size = fs.statSync(file).size;
  const stream = fs.createReadStream(file);
  const cleanup = () => fs.rm(file, { force: true }, () => {});
  stream.on('close', cleanup);
  req.signal.addEventListener('abort', () => stream.destroy(), { once: true });
  return new Response(Readable.toWeb(stream) as ReadableStream, {
    headers: {
      'content-type': 'application/vnd.sqlite3',
      'content-length': String(size),
      'content-disposition': `attachment; filename="${exportFileName('backup', 'db')}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
});

/** Replaces all data with an uploaded snapshot (raw body). The current database is kept as a safety copy. */
export const POST = api(async (req) => {
  const e = env();
  if (e.demo) throw new HttpError(403, 'Restore is not available in demo mode');
  const upload = path.join(tmpDir(), `restore-${randomUUID()}.db`);
  try {
    await saveBody(req.body, upload, MAX_RESTORE);
    const db = getDb();
    const safety = await restoreInPlace(db.$client, upload, { dataDir: e.dataDir, migrationsDir: migrationsFolder() });
    logEvent(db, 'warn', 'system', `Database restored from a snapshot; previous data kept as ${path.basename(safety)}`);
    return json({ ok: true, safetyCopy: path.relative(e.dataDir, safety) });
  } finally {
    for (const ext of ['', '-wal', '-shm', '-journal']) fs.rmSync(upload + ext, { force: true });
  }
});
