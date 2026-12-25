import 'server-only';
import { shared } from '@/server/global';
import type { ContainerView } from '@/lib/types';
import type { ContainerAction, DockerProvider } from './types';
import type { NetworkView } from '@/lib/topology';

type DemoContainer = ContainerView & { baseCpu: number; baseMem: number };

const MB = 1024 * 1024;
const seed: [string, string, number, number, string[], ContainerView['health']][] = [
  ['jellyfin', 'jellyfin/jellyfin:10.10', 6, 620, ['8096:8096/tcp'], 'healthy'],
  ['home-assistant', 'ghcr.io/home-assistant/home-assistant:stable', 3, 410, ['8123:8123/tcp'], null],
  ['pihole', 'pihole/pihole:2025.11', 1, 96, ['53:53/udp', '8053:80/tcp'], 'healthy'],
  ['caddy', 'caddy:2.10', 0.4, 38, ['80:80/tcp', '443:443/tcp'], null],
  ['postgres', 'postgres:17', 2, 210, ['5432:5432/tcp'], 'healthy'],
  ['grafana', 'grafana/grafana:12.2', 1.2, 150, ['3001:3000/tcp'], null],
  ['vaultwarden', 'vaultwarden/server:1.34', 0.2, 42, ['8081:80/tcp'], 'healthy'],
  ['immich-ml', 'ghcr.io/immich-app/immich-machine-learning:release', 0, 0, [], null],
];

const logTemplates = [
  'GET /api/health 200 1.2ms',
  'scheduled task completed in 84ms',
  'cache hit ratio 0.97',
  'GET /library/items?limit=50 200 18ms',
  'worker 2: job finished',
  'tls: certificate valid, 61 days left',
  'connection from 10.0.0.42 accepted',
];

const slot = shared('demoDocker', (): { containers?: DemoContainer[] } => ({}));

function state() {
  if (!slot.containers) {
    const now = Date.now();
    slot.containers = seed.map(([name, image, cpu, mem, ports, health], i) => {
      const running = name !== 'immich-ml';
      return {
        id: (0xabc000 + i * 4099).toString(16).padStart(12, '0'),
        name,
        image,
        state: running ? 'running' : 'exited',
        status: running ? `Up ${3 + i} days${health ? ` (${health})` : ''}` : 'Exited (137) 2 hours ago',
        health: running ? health : null,
        cpu: running ? cpu : null,
        memUsed: running ? mem * MB : null,
        memLimit: running ? 16 * 1024 * MB : null,
        ports,
        created: now - (20 + i) * 86_400_000,
        baseCpu: cpu,
        baseMem: mem,
      };
    });
  }
  return slot.containers;
}

export class DemoDocker implements DockerProvider {
  kind = 'demo' as const;
  async available() {
    return true;
  }
  async list(): Promise<ContainerView[]> {
    return state().map(({ baseCpu, baseMem, ...c }) => {
      if (c.state !== 'running') return { ...c };
      const jitter = 0.7 + Math.random() * 0.6;
      return { ...c, cpu: baseCpu * jitter, memUsed: Math.round(baseMem * MB * (0.95 + Math.random() * 0.1)) };
    });
  }
  async listNames(): Promise<string[]> {
    return state().map((c) => c.name).sort((a, b) => a.localeCompare(b));
  }
  async networks(): Promise<NetworkView[]> {
    const running = new Set(state().filter((c) => c.state === 'running').map((c) => c.name));
    const nets: [string, string, string, string[]][] = [
      ['bridge', 'bridge', '172.17.0.0/16', ['pihole']],
      ['media', 'bridge', '172.20.0.0/24', ['jellyfin', 'immich-ml']],
      ['proxy', 'bridge', '172.21.0.0/24', ['caddy', 'grafana', 'home-assistant', 'vaultwarden']],
      ['db', 'bridge', '172.22.0.0/24', ['grafana', 'postgres']],
    ];
    return nets.map(([name, driver, subnet, cs], i) => ({ id: (0xdef000 + i * 977).toString(16).padStart(12, '0'), name, driver, subnet, containers: cs.filter((c) => running.has(c)) }));
  }

  async health(nameOrId: string) {
    const c = state().find((x) => x.name === nameOrId || x.id.startsWith(nameOrId));
    return c ? { state: c.state, health: c.health } : null;
  }
  async action(id: string, action: ContainerAction) {
    const c = state().find((x) => x.id === id || x.name === id);
    if (!c) throw new Error('No such container');
    if (action === 'stop') {
      Object.assign(c, { state: 'exited', status: 'Exited (0) just now', cpu: null, memUsed: null });
    } else {
      Object.assign(c, {
        state: 'running',
        status: `Up 1 second${c.health ? ' (health: starting)' : ''}`,
        cpu: c.baseCpu,
        memUsed: c.baseMem * MB,
        memLimit: 16 * 1024 * MB,
        baseCpu: c.baseCpu || 1,
        baseMem: c.baseMem || 120,
      });
    }
  }
  async prune() {
    const s = state();
    const stopped = s.filter((c) => c.state === 'exited');
    slot.containers = s.filter((c) => c.state !== 'exited');
    return { deleted: stopped.length, reclaimed: stopped.length * 312 * MB };
  }
  async logs(id: string, tail: number, onLine: (l: string, s: 'out' | 'err') => void, signal: AbortSignal) {
    const c = state().find((x) => x.id === id || x.name === id);
    if (!c) throw new Error('No such container');
    const stamp = () => new Date().toISOString();
    for (let i = 0; i < Math.min(tail, 12); i++) onLine(`${stamp()} ${c.name}: ${logTemplates[i % logTemplates.length]}`, 'out');
    if (c.state !== 'running') return;
    await new Promise<void>((resolve) => {
      let n = 0;
      const t = setInterval(() => {
        n++;
        const err = n % 9 === 0;
        onLine(`${stamp()} ${c.name}: ${err ? 'warn: upstream slow (1.8s)' : logTemplates[n % logTemplates.length]}`, err ? 'err' : 'out');
      }, 1500);
      signal.addEventListener('abort', () => {
        clearInterval(t);
        resolve();
      }, { once: true });
    });
  }
}
