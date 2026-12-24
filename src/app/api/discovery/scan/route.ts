import { api, json } from '@/server/api';
import { getDb } from '@/server/db';
import { hosts } from '@/server/db/schema';
import { scanLan } from '@/server/discovery/scan';
import { env } from '@/server/env';

export const GET = api(async () => {
  const db = getDb();
  const existingIps = new Set(
    db
      .select({ ip: hosts.ip })
      .from(hosts)
      .all()
      .map((r) => r.ip.trim())
      .filter(Boolean),
  );
  const devices = await scanLan(existingIps, { demo: env().demo });
  return json({ devices, scannedAt: Date.now() });
});
