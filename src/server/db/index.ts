import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema';
import { env } from '../env';

export type DB = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

const g = globalThis as unknown as { __labpalDb?: { db: DB; sqlite: Database.Database; file: string } };

export function migrationsFolder() {
  const candidates = [path.join(process.cwd(), 'drizzle'), path.join(__dirname, '../../../drizzle')];
  const found = candidates.find((p) => fs.existsSync(path.join(p, 'meta', '_journal.json')));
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
  const file = path.join(env().dataDir, 'labpal.db');
  if (!g.__labpalDb || g.__labpalDb.file !== file) {
    g.__labpalDb = { ...openDb(file), file };
  }
  return g.__labpalDb.db;
}

export { schema };
