import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openDb } from '../db';
import { HttpError } from '../api';

/** First 16 bytes of every SQLite 3 database file. */
const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'latin1');
/** Tables a LabPal database must have. */
const REQUIRED_TABLES = ['settings', 'monitors', 'heartbeats', 'incidents', 'channels', 'hosts', 'racks', 'events', '__drizzle_migrations'];
/** Pre-restore safety copies kept in `<dataDir>/backups`. */
export const KEEP_SAFETY_COPIES = 3;

export class BackupError extends HttpError {
  constructor(message: string, status = 400) {
    super(status, message);
  }
}

/** Consistent online snapshot (SQLite backup API; safe while the app keeps writing). */
export async function snapshot(sqlite: Database.Database, dest: string): Promise<void> {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await sqlite.backup(dest);
}

function migrationCount(file: string): number {
  const journal = JSON.parse(fs.readFileSync(path.join(/*turbopackIgnore: true*/ file, 'meta', '_journal.json'), 'utf8')) as { entries: unknown[] };
  return journal.entries.length;
}

/**
 * Checks an uploaded file before it touches the live database: SQLite header, integrity,
 * the LabPal tables, and a schema that is not newer than this build's migrations.
 */
export function validateBackup(file: string, migrationsDir: string): { migrations: number } {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(16);
  try {
    fs.readSync(fd, head, 0, 16, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (!head.equals(SQLITE_HEADER)) throw new BackupError('Not a SQLite database file');
  let db: Database.Database | null = null;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    const check = db.pragma('quick_check', { simple: true });
    if (check !== 'ok') throw new BackupError(`Database file is damaged (${String(check)})`);
    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));
    const missing = REQUIRED_TABLES.filter((t) => !tables.has(t));
    if (missing.length) throw new BackupError(`Not a LabPal database (missing ${missing.join(', ')})`);
    const applied = (db.prepare('SELECT count(*) AS n FROM __drizzle_migrations').get() as { n: number }).n;
    if (applied > migrationCount(migrationsDir)) throw new BackupError('This snapshot comes from a newer LabPal version. Update LabPal first.');
    return { migrations: applied };
  } catch (e) {
    if (e instanceof BackupError) throw e;
    throw new BackupError(`Could not read the database file: ${(e as Error).message}`);
  } finally {
    db?.close();
  }
}

/** Live tables to copy, in dependency order (parents first), excluding SQLite and Drizzle internals. */
function tablesOf(sqlite: Database.Database, schema: 'main' | 'src'): string[] {
  const rows = sqlite.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations'`).all() as { name: string }[];
  const names = rows.map((r) => r.name);
  const deps = new Map(names.map((n) => [n, (sqlite.prepare(`SELECT "table" AS t FROM pragma_foreign_key_list(?, ?)`).all(n, schema) as { t: string }[]).map((d) => d.t).filter((t) => t !== n)]));
  const out: string[] = [];
  const visit = (n: string, seen: Set<string>) => {
    if (out.includes(n) || seen.has(n)) return;
    seen.add(n);
    for (const d of deps.get(n) ?? []) if (names.includes(d)) visit(d, seen);
    out.push(n);
  };
  for (const n of names) visit(n, new Set());
  return out;
}

const q = (id: string) => `"${id.replace(/"/g, '""')}"`;

/**
 * Replaces the live database's rows with the snapshot's, on the open connection, so every
 * holder of the handle (scheduler, collectors) keeps working. Steps: migrate a copy of the
 * snapshot to this build's schema, keep a safety copy of the live database, then swap all
 * rows in one transaction. Returns the safety copy's path.
 */
/**
 * Tables derived from others (kept by triggers). A restore never copies them; it rebuilds them
 * from the restored rows, so they cannot disagree with the data.
 */
const DERIVED: Record<string, string> = {
  heartbeat_hours: 'INSERT INTO main.heartbeat_hours (monitor_id, hour, status, n) SELECT monitor_id, ts / 3600000, status, count(*) FROM main.heartbeats GROUP BY 1, 2, 3',
};

export async function restoreInPlace(sqlite: Database.Database, upload: string, opts: { dataDir: string; migrationsDir: string; now?: number }): Promise<string> {
  validateBackup(upload, opts.migrationsDir);
  // Bring an older snapshot up to the current schema (openDb runs the migrations).
  openDb(upload).sqlite.close();
  for (const ext of ['-wal', '-shm']) fs.rmSync(upload + ext, { force: true });

  const stamp = new Date(opts.now ?? Date.now()).toISOString().replace(/[:.]/g, '-');
  const safety = path.join(opts.dataDir, 'backups', `pre-restore-${stamp}.db`);
  await snapshot(sqlite, safety);
  pruneSafetyCopies(path.dirname(safety));

  sqlite.pragma('foreign_keys = OFF');
  sqlite.prepare('ATTACH DATABASE ? AS src').run(upload);
  try {
    const live = tablesOf(sqlite, 'main');
    const incoming = new Set(tablesOf(sqlite, 'src'));
    sqlite.transaction(() => {
      for (const t of [...live].reverse()) sqlite.prepare(`DELETE FROM main.${q(t)}`).run();
      for (const t of live) {
        if (!incoming.has(t) || DERIVED[t]) continue;
        const cols = (sqlite.prepare(`SELECT name FROM pragma_table_info(?, 'main')`).all(t) as { name: string }[]).map((c) => q(c.name));
        const srcCols = new Set((sqlite.prepare(`SELECT name FROM pragma_table_info(?, 'src')`).all(t) as { name: string }[]).map((c) => q(c.name)));
        const shared = cols.filter((c) => srcCols.has(c)).join(', ');
        sqlite.prepare(`INSERT INTO main.${q(t)} (${shared}) SELECT ${shared} FROM src.${q(t)}`).run();
      }
      for (const [t, rebuild] of Object.entries(DERIVED)) {
        sqlite.prepare(`DELETE FROM main.${q(t)}`).run();
        sqlite.prepare(rebuild).run();
      }
      const broken = sqlite.prepare('PRAGMA main.foreign_key_check').all();
      if (broken.length) throw new BackupError(`Snapshot has ${broken.length} broken references`);
    })();
  } finally {
    sqlite.prepare('DETACH DATABASE src').run();
    sqlite.pragma('foreign_keys = ON');
  }
  return safety;
}

export function pruneSafetyCopies(dir: string, keep = KEEP_SAFETY_COPIES) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^pre-restore-.*\.db$/.test(f))
    .sort()
    .reverse();
  for (const f of files.slice(keep)) fs.rmSync(path.join(dir, f), { force: true });
}

/** Writes a request body to `dest`, refusing more than `max` bytes. */
export async function saveBody(body: ReadableStream<Uint8Array> | null, dest: string, max: number): Promise<number> {
  if (!body) throw new BackupError('Expected a file in the request body');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const out = fs.createWriteStream(dest);
  // Errors reach the end() callback or the catch below; without a listener they would be thrown.
  out.on('error', () => {});
  let size = 0;
  try {
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new BackupError(`File is larger than ${Math.round(max / 1024 / 1024)} MiB`, 413);
      }
      if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()));
    }
  } catch (e) {
    // The stream opens its file asynchronously: remove it only once the stream has closed, or a
    // late open would recreate it.
    await new Promise<void>((r) => {
      out.once('close', () => r());
      out.destroy();
    });
    fs.rmSync(dest, { force: true });
    throw e;
  }
  await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
  if (size === 0) {
    fs.rmSync(dest, { force: true });
    throw new BackupError('The file is empty');
  }
  return size;
}
