import type { HostStatus, HostView, MonitorStatus, MonitorView } from './types';

/**
 * Network topology from what LabPal already knows: hosts (switches and gateways among them),
 * Docker networks on the server's own host, and monitors (attached to their host, or outside
 * the lab). Pure: data in, a tree of nodes with status and latency out, and a deterministic
 * left-to-right layout for the map. LabPal does not see cabling, so the tree is logical: hosts
 * hang off the core switch, switches off the gateway, external endpoints off the internet.
 */

export type NetworkView = { id: string; name: string; driver: string; subnet: string | null; containers: string[] };

export type NodeKind = 'internet' | 'gateway' | 'switch' | 'host' | 'bridge' | 'service' | 'external';
export type LinkStatus = 'up' | 'degraded' | 'down' | 'maintenance' | 'pending' | 'unknown';

export type TopoNode = {
  id: string;
  kind: NodeKind;
  label: string;
  detail: string;
  status: LinkStatus;
  /** Latency of the link to the parent, when measured. */
  latencyMs: number | null;
  parent: string | null;
  /** Host id or monitor id the node links to in the app. */
  ref: { host?: string; monitor?: number } | null;
};

export type Topology = { nodes: TopoNode[] };

const GATEWAY = /\b(udm|dream machine|gateway|router|opnsense|pfsense|edgerouter|usg|er-\d|rb\d{4}|hex)\b/i;

const hostStatus = (s: HostStatus): LinkStatus => s;
const monitorStatus = (s: MonitorStatus): LinkStatus => s;

/** Hostname or IP a monitor target points at ("https://10.0.0.30:5001/x" → "10.0.0.30"). */
export function targetHost(target: string): string | null {
  const t = target.trim();
  if (!t) return null;
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return new URL(t).hostname.replace(/^\[|\]$/g, '').toLowerCase() || null;
  } catch {
    return null;
  }
  const m = /^\[?([^\]\s/]+?)\]?(?::\d+)?$/.exec(t);
  return m ? m[1]!.toLowerCase() : null;
}

export function buildTopology(hosts: HostView[], monitors: MonitorView[], networks: NetworkView[] = []): Topology {
  const nodes: TopoNode[] = [{ id: 'internet', kind: 'internet', label: 'Internet', detail: 'Outside the lab', status: 'unknown', latencyMs: null, parent: null, ref: null }];
  const sorted = [...hosts].sort((a, b) => a.name.localeCompare(b.name));
  const switches = sorted.filter((h) => h.archetype === 'switch');
  const gateway = switches.find((h) => GATEWAY.test(h.model)) ?? null;
  // The core switch: the one with the most ports reported in its model, else the first.
  const core = switches.filter((h) => h !== gateway).sort((a, b) => portsOf(b.model) - portsOf(a.model))[0] ?? null;
  const lanRoot = core ?? gateway;
  const hostNode = (h: HostView, kind: NodeKind, parent: string): TopoNode => ({ id: `host:${h.id}`, kind, label: h.name, detail: [h.model, h.ip].filter(Boolean).join(' · '), status: hostStatus(h.status), latencyMs: h.witnessLatencyMs, parent, ref: { host: h.id } });
  if (gateway) nodes.push(hostNode(gateway, 'gateway', 'internet'));
  if (!lanRoot) nodes.push({ id: 'lan', kind: 'switch', label: 'LAN', detail: 'No managed switch reported', status: 'unknown', latencyMs: null, parent: 'internet', ref: null });
  const lan = lanRoot ? `host:${lanRoot.id}` : 'lan';
  if (core) nodes.push(hostNode(core, 'switch', gateway ? `host:${gateway.id}` : 'internet'));
  for (const s of switches) if (s !== gateway && s !== core) nodes.push(hostNode(s, 'switch', lan));
  for (const h of sorted) if (h.archetype !== 'switch') nodes.push(hostNode(h, 'host', lan));

  // Docker networks belong to the host LabPal itself runs on.
  const self = sorted.find((h) => h.source === 'local') ?? sorted.find((h) => h.hub) ?? null;
  if (self)
    for (const n of networks)
      nodes.push({ id: `net:${n.id}`, kind: 'bridge', label: n.name, detail: [n.driver === 'bridge' ? null : n.driver, n.subnet, `${n.containers.length} ${n.containers.length === 1 ? 'container' : 'containers'}`].filter(Boolean).join(' · '), status: 'unknown', latencyMs: null, parent: `host:${self.id}`, ref: null });

  const byIp = new Map(sorted.flatMap((h) => [[h.ip.toLowerCase(), h] as const, [h.name.toLowerCase(), h] as const]));
  for (const m of [...monitors].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!m.enabled) continue;
    let parent: string;
    let kind: NodeKind = 'service';
    if (m.type === 'docker') {
      const net = networks.find((n) => n.containers.includes(m.target));
      parent = net && self ? `net:${net.id}` : self ? `host:${self.id}` : 'internet';
    } else {
      const host = m.hostId ? sorted.find((h) => h.id === m.hostId) : byIp.get(targetHost(m.target) ?? '');
      if (host) parent = `host:${host.id}`;
      else {
        parent = 'internet';
        kind = 'external';
      }
    }
    nodes.push({ id: `mon:${m.id}`, kind, label: m.name, detail: `${m.type.toUpperCase()} · ${m.target}`, status: monitorStatus(m.status), latencyMs: m.lastLatencyMs, parent, ref: { monitor: m.id } });
  }
  // The internet's status: up when any external endpoint answers, down when all fail.
  const ext = nodes.filter((n) => n.parent === 'internet' && n.kind === 'external');
  if (ext.length) nodes[0]!.status = ext.some((n) => n.status === 'up') ? 'up' : ext.every((n) => n.status === 'down') ? 'down' : 'degraded';
  return { nodes };
}

function portsOf(model: string) {
  const m = /(\d{2})(?:-?p(?:oe)?)?\b/i.exec(model.replace(/\b(19|10)["″]/g, ''));
  return m ? Number(m[1]) : 0;
}

export const childrenOf = (t: Topology, id: string | null) => t.nodes.filter((n) => n.parent === id);

/** Status and latency shown together as text (never colour alone). */
export function linkText(n: Pick<TopoNode, 'status' | 'latencyMs'>) {
  const s = { up: 'Up', degraded: 'Degraded', down: 'Down', maintenance: 'Maintenance', pending: 'Pending', unknown: 'No check' }[n.status];
  return n.latencyMs !== null && n.status !== 'down' ? `${s}, ${n.latencyMs < 10 ? n.latencyMs.toFixed(1) : Math.round(n.latencyMs)} ms` : s;
}

export type Placed = TopoNode & { x: number; y: number; depth: number };
export type MapLayout = { nodes: Placed[]; links: { from: Placed; to: Placed }[]; width: number; height: number };

export const COL_W = 224;
export const ROW_H = 52;
export const NODE_W = 204;
export const NODE_H = 40;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A node's two lines on the map, clipped so they stay inside its box (name, then detail or state). */
export function nodeLines(n: TopoNode) {
  return { label: clip(n.label, 24), sub: clip(n.kind === 'bridge' || n.kind === 'internet' ? n.detail : linkText(n), 28) };
}

/**
 * Tidy left-to-right tree: each leaf takes a row, a parent sits at the middle of its children,
 * columns by depth. Deterministic, so the map does not jump between polls.
 */
export function layoutTopology(t: Topology): MapLayout {
  const placed: Placed[] = [];
  let row = 0;
  let maxDepth = 0;
  const visit = (n: TopoNode, depth: number): number => {
    maxDepth = Math.max(maxDepth, depth);
    const kids = childrenOf(t, n.id);
    const ys = kids.map((k) => visit(k, depth + 1));
    const y = ys.length ? (ys[0]! + ys[ys.length - 1]!) / 2 : row++ * ROW_H;
    placed.push({ ...n, depth, x: depth * COL_W, y });
    return y;
  };
  for (const root of childrenOf(t, null)) visit(root, 0);
  const byId = new Map(placed.map((p) => [p.id, p]));
  const links = placed.filter((p) => p.parent && byId.has(p.parent)).map((p) => ({ from: byId.get(p.parent!)!, to: p }));
  placed.sort((a, b) => a.depth - b.depth || a.y - b.y);
  return { nodes: placed, links, width: maxDepth * COL_W + NODE_W, height: Math.max(1, row) * ROW_H - (ROW_H - NODE_H) };
}
