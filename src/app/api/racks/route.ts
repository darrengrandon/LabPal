import { randomUUID } from 'node:crypto';
import { api, body, json } from '@/server/api';
import { getDb } from '@/server/db';
import { racks } from '@/server/db/schema';
import { rackInput } from '@/lib/schemas';

export const POST = api(async (req) => {
  const p = await body(req, rackInput);
  const id = randomUUID().slice(0, 8);
  getDb().insert(racks).values({ id, ...p }).run();
  return json({ id }, 201);
});
