import { describe, expect, it } from 'vitest';
import { buildTopology, childrenOf, layoutTopology, linkText, nodeLines, NODE_H, NODE_W, targetHost, type NetworkView } from '@/lib/topology';
import type { HostView, MonitorView } from '@/lib/types';

const host = (id: string, archetype: HostView['archetype'], model: string, ip: string, over: Partial<HostView> = {}) => ({ id, name: id, archetype, model, ip, status: 'up', source: 'agent', hub: false, witnessLatencyMs: 1.4, ...over }) as HostView;
const mon = (id: number, name: string, type: MonitorView['type'], target: string, over: Partial<MonitorView> = {}) => ({ id, name, type, target, enabled: true, status: 'up', lastLatencyMs: 12, hostId: null, ...over }) as MonitorView;

const HOSTS = [host('udm', 'switch', 'UniFi Dream Machine Pro', '10.0.0.1'), host('core-sw', 'switch', 'UniFi USW-24-PoE', '10.0.0.2'), host('desk-sw', 'switch', 'MikroTik CRS305-1G-4S+IN', '10.0.0.3'), host('atlas', 'rack2u', 'Dell PowerEdge R740', '10.0.0.10', { source: 'local' }), host('vault', 'nas', 'Synology DS923+', '10.0.0.30', { status: 'degraded' })];
const NETS: NetworkView[] = [{ id: 'n1', name: 'proxy', driver: 'bridge', subnet: '172.21.0.0/24', containers: ['caddy', 'grafana'] }];

describe('buildTopology', () => {
  const t = buildTopology(
    HOSTS,
    [
      mon(1, 'DSM web', 'http', 'https://10.0.0.30:5001/'),
      mon(2, 'Cloudflare DNS', 'dns', '1.1.1.1'),
      mon(3, 'grafana', 'docker', 'grafana'),
      mon(4, 'Proxmox', 'tcp', 'atlas:8006', { hostId: 'atlas' }),
      mon(5, 'Paused', 'ping', '10.0.0.99', { enabled: false }),
      mon(6, 'Example', 'http', 'https://example.com', { status: 'down', lastLatencyMs: null }),
    ],
    NETS,
  );
  const parent = (id: string) => t.nodes.find((n) => n.id === id)?.parent;

  it('gateway under the internet, core switch under the gateway, other switches and hosts under the core', () => {
    expect(parent('host:udm')).toBe('internet');
    expect(t.nodes.find((n) => n.id === 'host:udm')?.kind).toBe('gateway');
    expect(parent('host:core-sw')).toBe('host:udm');
    expect(parent('host:desk-sw')).toBe('host:core-sw');
    expect(parent('host:atlas')).toBe('host:core-sw');
    expect(parent('host:vault')).toBe('host:core-sw');
  });

  it('services attach to their host (by host id or target address), Docker monitors to their network', () => {
    expect(parent('mon:1')).toBe('host:vault');
    expect(parent('mon:4')).toBe('host:atlas');
    expect(parent('net:n1')).toBe('host:atlas');
    expect(parent('mon:3')).toBe('net:n1');
    expect(t.nodes.find((n) => n.id === 'mon:3')?.kind).toBe('service');
  });

  it('outside endpoints hang off the internet, which is up while any answers; disabled monitors are left out', () => {
    expect(parent('mon:2')).toBe('internet');
    expect(t.nodes.find((n) => n.id === 'mon:2')?.kind).toBe('external');
    expect(parent('mon:6')).toBe('internet');
    expect(t.nodes.some((n) => n.id === 'mon:5')).toBe(false);
    expect(t.nodes[0]).toMatchObject({ id: 'internet', status: 'up' });
  });

  it('without a switch, hosts gather under a LAN node; without Docker networks, no bridges', () => {
    const flat = buildTopology([host('pi', 'sbc', 'Raspberry Pi 5', '10.0.0.21')], []);
    expect(flat.nodes.map((n) => [n.id, n.parent])).toEqual([
      ['internet', null],
      ['lan', 'internet'],
      ['host:pi', 'lan'],
    ]);
    expect(flat.nodes[0]!.status).toBe('unknown');
  });

  it('the core switch is the one with the most ports', () => {
    const t2 = buildTopology([host('a', 'switch', 'MikroTik CRS305-1G-4S+IN', '1'), host('b', 'switch', 'UniFi USW-48-PoE', '2')], []);
    expect(t2.nodes.find((n) => n.id === 'host:b')?.parent).toBe('internet');
    expect(t2.nodes.find((n) => n.id === 'host:a')?.parent).toBe('host:b');
  });
});

describe('helpers', () => {
  it('targetHost reads URLs, host:port, bare names and IPv6', () => {
    expect(targetHost('https://10.0.0.30:5001/x')).toBe('10.0.0.30');
    expect(targetHost('atlas:8006')).toBe('atlas');
    expect(targetHost('Vault')).toBe('vault');
    expect(targetHost('http://[fd00::1]:8080/')).toBe('fd00::1');
    expect(targetHost('')).toBeNull();
  });

  it('linkText gives status and latency in words; a down link has no latency', () => {
    expect(linkText({ status: 'up', latencyMs: 3.24 })).toBe('Up, 3.2 ms');
    expect(linkText({ status: 'degraded', latencyMs: 182.6 })).toBe('Degraded, 183 ms');
    expect(linkText({ status: 'down', latencyMs: 12 })).toBe('Down');
    expect(linkText({ status: 'unknown', latencyMs: null })).toBe('No check');
  });
});

describe('layoutTopology', () => {
  const t = buildTopology(HOSTS, [mon(1, 'DSM web', 'http', '10.0.0.30'), mon(2, 'DNS', 'dns', '1.1.1.1')], NETS);
  const l = layoutTopology(t);

  it('places every node once, columns by depth, parents between their children', () => {
    expect(l.nodes).toHaveLength(t.nodes.length);
    const byId = new Map(l.nodes.map((n) => [n.id, n]));
    for (const n of l.nodes) {
      const kids = childrenOf(t, n.id).map((k) => byId.get(k.id)!);
      if (!kids.length) continue;
      expect(kids.every((k) => k.x > n.x)).toBe(true);
      expect(n.y).toBeGreaterThanOrEqual(Math.min(...kids.map((k) => k.y)));
      expect(n.y).toBeLessThanOrEqual(Math.max(...kids.map((k) => k.y)));
    }
    expect(l.links).toHaveLength(t.nodes.length - 1);
  });

  it('leaves never overlap and fit the reported size', () => {
    const cols = new Map<number, number[]>();
    for (const n of l.nodes) cols.set(n.x, [...(cols.get(n.x) ?? []), n.y]);
    for (const ys of cols.values()) {
      const s = [...ys].sort((a, b) => a - b);
      for (let i = 1; i < s.length; i++) expect(s[i]! - s[i - 1]!).toBeGreaterThanOrEqual(NODE_H);
    }
    expect(Math.max(...l.nodes.map((n) => n.x + NODE_W))).toBeLessThanOrEqual(l.width);
    expect(Math.max(...l.nodes.map((n) => n.y + NODE_H))).toBeLessThanOrEqual(l.height + 0.01);
  });

  it('is deterministic', () => {
    expect(layoutTopology(t)).toEqual(l);
  });

  it('node text stays inside its box (IBM Plex Mono advances 0.6 em; the sub line is 11 px)', () => {
    const busy = buildTopology(HOSTS, [], [{ id: 'n2', name: 'a-very-long-network-name-indeed', driver: 'bridge', subnet: '172.21.0.0/24', containers: ['a', 'b', 'c', 'd'] }]);
    for (const n of layoutTopology(busy).nodes) {
      const { label, sub } = nodeLines(n);
      expect(12 + sub.length * 0.6 * 11).toBeLessThanOrEqual(NODE_W - 4);
      expect(12 + label.length * 0.56 * 13).toBeLessThanOrEqual(NODE_W - 4);
    }
    const bridge = layoutTopology(busy).nodes.find((n) => n.kind === 'bridge')!;
    expect(nodeLines(bridge).sub).toBe('172.21.0.0/24 · 4 containers');
  });
});
