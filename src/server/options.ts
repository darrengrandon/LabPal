import 'server-only';
import { asc } from 'drizzle-orm';
import type { DB } from './db';
import { channels, hosts } from './db/schema';
import { getDocker } from './docker';

/** Select options shared by monitor forms. */
export async function monitorFormOptions(db: DB) {
  const d = getDocker();
  const containers = (await d.available())
    ? d.listNames
      ? await d.listNames().catch(() => [])
      : (await d.list().catch(() => [])).map((c) => c.name)
    : [];
  return {
    hosts: db.select({ id: hosts.id, name: hosts.name }).from(hosts).orderBy(asc(hosts.name)).all(),
    channels: db.select({ id: channels.id, name: channels.name }).from(channels).orderBy(asc(channels.name)).all(),
    containers,
  };
}
