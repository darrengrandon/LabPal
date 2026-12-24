import 'server-only';
import { bounded } from '@/lib/timeout';
import type { DockerTarget } from './target';
import Docker from 'dockerode';
import { PassThrough } from 'node:stream';
import type { ContainerView } from '@/lib/types';
import type { NetworkView } from '@/lib/topology';
import { cpuPercent, memUsage, type RawStats } from './stats';
import type { ContainerAction, DockerProvider } from './types';

function splitLines(onLine: (l: string) => void) {
  let buf = '';
  return (chunk: Buffer) => {
    buf += chunk.toString('utf8');
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const l of lines) onLine(l);
  };
}

export class RealDocker implements DockerProvider {
  kind = 'docker' as const;
  private d: Docker;
  private cache: { at: number; data: ContainerView[] } | null = null;

  constructor(target: DockerTarget | string) {
    this.d = new Docker(typeof target === 'string' ? { socketPath: target } : target);
  }

  async available() {
    try {
      return await bounded(this.d.ping().then(() => true), 2000, false);
    } catch {
      return false;
    }
  }

  async list(): Promise<ContainerView[]> {
    if (this.cache && Date.now() - this.cache.at < 4000) return this.cache.data;
    const items = await this.d.listContainers({ all: true });
    const data = await Promise.all(
      items.map(async (c): Promise<ContainerView> => {
        let cpu: number | null = null;
        let mem: { used: number; limit: number } | null = null;
        if (c.State === 'running') {
          const stats = await bounded(this.d.getContainer(c.Id).stats({ stream: false }) as Promise<RawStats>, 3000, {} as RawStats);
          cpu = cpuPercent(stats);
          mem = memUsage(stats);
        }
        const healthMatch = /\((healthy|unhealthy|health: starting)\)/.exec(c.Status);
        const health = healthMatch ? (healthMatch[1] === 'health: starting' ? 'starting' : (healthMatch[1] as 'healthy' | 'unhealthy')) : null;
        return {
          id: c.Id.slice(0, 12),
          name: (c.Names[0] ?? c.Id).replace(/^\//, ''),
          image: c.Image,
          state: c.State as ContainerView['state'],
          status: c.Status,
          health,
          cpu,
          memUsed: mem?.used ?? null,
          memLimit: mem?.limit ?? null,
          ports: (c.Ports ?? [])
            .filter((p) => p.PublicPort)
            .map((p) => `${p.PublicPort}:${p.PrivatePort}/${p.Type}`)
            .filter((v, i, a) => a.indexOf(v) === i),
          created: c.Created * 1000,
        };
      }),
    );
    data.sort((a, b) => a.name.localeCompare(b.name));
    this.cache = { at: Date.now(), data };
    return data;
  }

  async networks(): Promise<NetworkView[]> {
    const [nets, items] = await Promise.all([this.d.listNetworks(), this.d.listContainers({ all: false })]);
    const members = new Map<string, string[]>();
    for (const c of items)
      for (const n of Object.values(c.NetworkSettings?.Networks ?? {})) {
        if (!n.NetworkID) continue;
        members.set(n.NetworkID, [...(members.get(n.NetworkID) ?? []), (c.Names[0] ?? c.Id).replace(/^\//, '')]);
      }
    return nets
      .filter((n) => /^(bridge|macvlan|ipvlan|overlay)$/.test(n.Driver) && n.Name !== 'none')
      .map((n) => ({ id: n.Id.slice(0, 12), name: n.Name, driver: n.Driver, subnet: n.IPAM?.Config?.[0]?.Subnet ?? null, containers: (members.get(n.Id) ?? []).sort() }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async health(nameOrId: string) {
    try {
      const info = await this.d.getContainer(nameOrId).inspect();
      return { state: info.State.Status, health: info.State.Health?.Status ?? null };
    } catch (e) {
      if ((e as { statusCode?: number }).statusCode === 404) return null;
      throw e;
    }
  }

  async action(id: string, action: ContainerAction) {
    const c = this.d.getContainer(id);
    if (action === 'start') await c.start();
    else if (action === 'stop') await c.stop();
    else await c.restart();
    this.cache = null;
  }

  async prune() {
    const r = await this.d.pruneContainers();
    this.cache = null;
    return { deleted: r.ContainersDeleted?.length ?? 0, reclaimed: r.SpaceReclaimed ?? 0 };
  }

  async logs(id: string, tail: number, onLine: (l: string, s: 'out' | 'err') => void, signal: AbortSignal) {
    const c = this.d.getContainer(id);
    const info = await c.inspect();
    const stream = (await c.logs({ follow: true, stdout: true, stderr: true, tail })) as NodeJS.ReadableStream & { destroy?: () => void };
    const out = new PassThrough();
    const err = new PassThrough();
    out.on('data', splitLines((l) => onLine(l, 'out')));
    err.on('data', splitLines((l) => onLine(l, 'err')));
    if (info.Config.Tty) stream.pipe(out);
    else this.d.modem.demuxStream(stream, out, err);
    await new Promise<void>((resolve) => {
      const stop = () => {
        stream.destroy?.();
        resolve();
      };
      if (signal.aborted) return stop();
      signal.addEventListener('abort', stop, { once: true });
      stream.on('end', resolve);
      stream.on('error', resolve);
    });
  }
}
