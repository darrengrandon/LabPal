import 'server-only';
import { shared } from '@/server/global';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema';
import { env } from '../env';

export type DB = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

const slot = shared('db', (): { open?: { db: DB; sqlite: Database.Database; file: string } } => ({}));

// Runtime paths carry `turbopackIgnore`: Next's file tracing would otherwise turn them into globs
// over the whole project (every labpal.db and meta/_journal.json, test data included) and ship
// the matches. The migrations folder is shipped by outputFileTracingIncludes in next.config.ts.
export function migrationsFolder() {
  const candidates = [path.join(process.cwd(), 'drizzle'), path.join(/*turbopackIgnore: true*/ __dirname, '../../../drizzle')];
  const found = candidates.find((p) => fs.existsSync(path.join(/*turbopackIgnore: true*/ p, 'meta', '_journal.json')));
  if (!found) throw new Error('drizzle migrations folder not found');
  return found;
}

/** Open (and migrate) a database file. ':memory:' is supported for tests. */
export function openDb(file: string): { db: DB; sqlite: Database.Database } {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: migrationsFolder() });
  return { db, sqlite };
}

/** Process-wide database handle shared across Next bundles via globalThis. */
export function getDb(): DB {
  const file = path.join(/*turbopackIgnore: true*/ env().dataDir, 'labpal.db');
  if (!slot.open || slot.open.file !== file) {
    slot.open = { ...openDb(file), file };
  }
  return slot.open.db;
}

export { schema };
