import 'server-only';
import { eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type { DB } from './index';
import { settings } from './schema';
import { QUIET_DEFAULT, type QuietHours } from '@/lib/alerting';
import { POWER_DEFAULT, type PowerSettings } from '@/lib/power';

export type SettingsMap = {
  setupComplete: boolean;
  passwordHash: string;
  sessionSecret: string;
  ingestToken: string;
  dockerActions: boolean;
  statusTitle: string;
  statusDescription: string;
  /** Notice at the top of the status page (planned work, a known problem); empty for none. */
  statusNotes: string;
  /** When the System Self-Check last wrote to the database (its write test). */
  selfCheckAt: number;
  /** Opt-in: compare this version with the latest GitHub release. Off by default. */
  updateCheck: boolean;
  /** Global quiet hours: alerts are held (and recorded as such) inside the window. */
  quietHours: QuietHours;
  /** Days of history kept (check results, events, resolved incidents): 7, 30, 90 or 365. */
  retentionDays: number;
  /** Let checks and alerts reach link-local addresses (cloud metadata). Off by default. */
  allowLinkLocal: boolean;
  /** Optional electricity price for the power cost tracker. */
  power: PowerSettings;
  /** Auto-generated VAPID keypair for Web Push (base64url uncompressed public key, JWK private key). */
  vapidPublicKey: string;
  vapidPrivateKey: string;
  demoSeeded: boolean;
};

const defaults: SettingsMap = {
  setupComplete: false,
  passwordHash: '',
  sessionSecret: '',
  ingestToken: '',
  dockerActions: false,
  statusTitle: 'Service status',
  statusDescription: '',
  statusNotes: '',
  retentionDays: 30,
  quietHours: QUIET_DEFAULT,
  selfCheckAt: 0,
  updateCheck: false,
  allowLinkLocal: false,
  power: POWER_DEFAULT,
  vapidPublicKey: '',
  vapidPrivateKey: '',
  demoSeeded: false,
};

export function getSetting<K extends keyof SettingsMap>(db: DB, key: K): SettingsMap[K] {
  const row = db.select().from(settings).where(eq(settings.key, key)).get();
  if (!row) return defaults[key];
  try {
    return JSON.parse(row.value) as SettingsMap[K];
  } catch {
    return defaults[key];
  }
}

export function setSetting<K extends keyof SettingsMap>(db: DB, key: K, value: SettingsMap[K]) {
  const v = JSON.stringify(value);
  db.insert(settings).values({ key, value: v }).onConflictDoUpdate({ target: settings.key, set: { value: v } }).run();
}

/** Returns a secret setting, generating and storing it on first use. */
export function ensureSecret(db: DB, key: 'sessionSecret' | 'ingestToken'): string {
  const cur = getSetting(db, key);
  if (cur) return cur;
  const next = randomBytes(24).toString('base64url');
  setSetting(db, key, next);
  return next;
}
