import 'server-only';
import { bounded } from '@/lib/timeout';
import { buildTopology, type NetworkView, type Topology } from '@/lib/topology';
import type { DB } from './db';
import { getDocker } from './docker';
import { listHosts, listMonitors } from './queries';

/**
 * The network map's data: hosts and monitors from the database, Docker networks from the
 * socket when it answers within a second (the map never waits on Docker).
 */
export async function topologyData(db: DB, now = Date.now()): Promise<Topology & { now: number; docker: boolean }> {
  const d = getDocker();
  let networks: NetworkView[] = [];
  let docker = false;
  if (await bounded(d.available(), 1000, false)) {
    const got = await bounded(d.networks().catch(() => null), 1500, null);
    if (got) {
      networks = got;
      docker = true;
    }
  }
  return { ...buildTopology(listHosts(db, now), listMonitors(db, now), networks), now, docker };
}
