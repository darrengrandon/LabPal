import 'server-only';
import dgram from 'node:dgram';
import { reverse } from 'node:dns/promises';
import net from 'node:net';
import os from 'node:os';
import { bounded } from '@/lib/timeout';
import { readArpTable } from './arp';

export type CandidateKind = 'computer' | 'appliance';

export type DiscoveredDevice = {
  ip: string;
  mac: string;
  hostname: string | null;
  ports: number[];
  hint: string;
  kind: CandidateKind;
};

const PROBE_PORTS = [22, 80, 443, 3389] as const;
const MAX_ARP_ENTRIES = 32;
const PORT_TIMEOUT_MS = 450;
const DNS_TIMEOUT_MS = 450;
const MDNS_TIMEOUT_MS = 700;
const MAX_SCAN_MS = 3000;

export const DEMO_CANDIDATES: DiscoveredDevice[] = [
  { ip: '10.0.0.45', mac: 'dc:a6:32:4b:91:0e', hostname: 'pi-garage.local', ports: [22], hint: 'SSH', kind: 'computer' },
  { ip: '10.0.0.52', mac: '74:56:3c:88:1a:22', hostname: 'media-box.local', ports: [22, 80], hint: 'SSH · Web', kind: 'computer' },
  { ip: '10.0.0.1', mac: 'f4:92:bf:10:00:01', hostname: 'gateway.lan', ports: [80, 443], hint: 'Web', kind: 'appliance' },
];

const APPLIANCE_NAME = /^(gw|gateway|router|switch|sw-|ap-|unifi|udm|mikrotik|printer|ups|cam)/i;

/** Classifies a discovered LAN device into a pairable computer or monitorable appliance. Pure. */
export function classifyCandidate(ports: number[], hostname: string | null): { kind: CandidateKind; hint: string } {
  const hasSsh = ports.includes(22);
  const hasWin = ports.includes(3389) || ports.includes(5985);
  const hasWeb = ports.includes(80) || ports.includes(443);
  if (hasSsh) return { kind: 'computer', hint: hasWeb ? 'SSH · Web' : 'SSH' };
  if (hasWin) return { kind: 'computer', hint: hasWeb ? 'Windows · Web' : 'Windows' };
  if (hasWeb) return { kind: 'appliance', hint: 'Web' };
  if (hostname && APPLIANCE_NAME.test(hostname)) return { kind: 'appliance', hint: 'Network device' };
  return { kind: 'appliance', hint: 'Reachable on LAN' };
}

function localIpv4s(): Set<string> {
  const out = new Set<string>();
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const iface of list ?? []) {
      if (iface.family === 'IPv4' && iface.address) out.add(iface.address);
    }
  }
  return out;
}

function probePort(ip: string, port: number, timeoutMs = PORT_TIMEOUT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, ip);
  });
}

async function reverseName(ip: string, timeoutMs = DNS_TIMEOUT_MS): Promise<string | null> {
  const names = await bounded(reverse(ip), timeoutMs, [] as string[]);
  const first = names[0]?.replace(/\.$/, '').trim();
  return first || null;
}

/** Minimal read-only DNS wire-format name reader for mDNS A-record responses. */
function readDnsName(buf: Buffer, offset: number): { name: string; next: number } | null {
  const labels: string[] = [];
  let pos = offset;
  let next = offset;
  let jumped = false;
  let steps = 0;
  while (pos < buf.length && steps++ < 64) {
    const len = buf[pos]!;
    if (len === 0) {
      if (!jumped) next = pos + 1;
      return { name: labels.join('.'), next };
    }
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= buf.length) return null;
      const ptr = ((len & 0x3f) << 8) | buf[pos + 1]!;
      if (!jumped) next = pos + 2;
      pos = ptr;
      jumped = true;
      continue;
    }
    pos += 1;
    if (pos + len > buf.length) return null;
    labels.push(buf.subarray(pos, pos + len).toString('utf8'));
    pos += len;
  }
  return null;
}

function parseMdnsResponse(buf: Buffer): Map<string, string> {
  const map = new Map<string, string>();
  if (buf.length < 12) return map;
  const qd = buf.readUInt16BE(4);
  const an = buf.readUInt16BE(6);
  let pos = 12;
  for (let i = 0; i < qd; i++) {
    const name = readDnsName(buf, pos);
    if (!name || name.next + 4 > buf.length) return map;
    pos = name.next + 4;
  }
  for (let i = 0; i < an; i++) {
    const name = readDnsName(buf, pos);
    if (!name || name.next + 10 > buf.length) return map;
    const type = buf.readUInt16BE(name.next);
    const rdlen = buf.readUInt16BE(name.next + 8);
    const rdata = name.next + 10;
    if (rdata + rdlen > buf.length) return map;
    if (type === 1 && rdlen === 4 && name.name) {
      const ip = `${buf[rdata]}.${buf[rdata + 1]}.${buf[rdata + 2]}.${buf[rdata + 3]}`;
      if (!map.has(ip)) map.set(ip, name.name);
    }
    pos = rdata + rdlen;
  }
  return map;
}

/** Sends a single read-only mDNS query (`_services._dns-sd._udp.local`) to collect LAN `.local` names. */
function mdnsNames(timeoutMs = MDNS_TIMEOUT_MS): Promise<Map<string, string>> {
  return new Promise((resolve) => {
    const found = new Map<string, string>();
    let socket: dgram.Socket | null = null;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // ignore close errors
      }
      resolve(found);
    };
    const timer = setTimeout(done, timeoutMs);
    try {
      socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      socket.once('error', done);
      socket.on('message', (msg) => {
        for (const [ip, name] of parseMdnsResponse(msg)) {
          if (!found.has(ip)) found.set(ip, name);
        }
      });
      socket.bind(0, () => {
        // Query PTR _workstation._tcp.local
        const query = Buffer.from([
          0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
          0x0c, ...Buffer.from('_workstation'),
          0x04, ...Buffer.from('_tcp'),
          0x05, ...Buffer.from('local'),
          0x00,
          0x00, 0x0c, 0x00, 0x01,
        ]);
        try {
          socket?.send(query, 5353, '224.0.0.251');
        } catch {
          done();
        }
      });
    } catch {
      done();
    }
  });
}

function ipOrder(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 4; i++) {
    if (pa[i] !== pb[i]) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

/**
 * Discovers active devices on the local network from the ARP cache, mDNS responses, reverse DNS,
 * and lightweight TCP port hints, excluding already-added hosts and this machine.
 */
export async function scanLan(existingIps: Set<string>, opts: { demo?: boolean; arpPaths?: readonly string[]; timeoutMs?: number } = {}): Promise<DiscoveredDevice[]> {
  if (opts.demo) {
    return DEMO_CANDIDATES.filter((d) => !existingIps.has(d.ip));
  }
  const budget = Math.min(opts.timeoutMs ?? MAX_SCAN_MS, MAX_SCAN_MS);
  return bounded(
    (async () => {
      const entries = await readArpTable(opts.arpPaths);
      const selfIps = localIpv4s();
      const targets = entries.filter((e) => !existingIps.has(e.ip) && !selfIps.has(e.ip)).slice(0, MAX_ARP_ENTRIES);
      if (!targets.length) return [];
      const [mdns, results] = await Promise.all([
        mdnsNames(Math.min(MDNS_TIMEOUT_MS, budget)),
        Promise.all(
          targets.map(async (entry) => {
            const [openFlags, rdns] = await Promise.all([
              Promise.all(PROBE_PORTS.map((port) => probePort(entry.ip, port, PORT_TIMEOUT_MS))),
              reverseName(entry.ip, DNS_TIMEOUT_MS),
            ]);
            const ports = PROBE_PORTS.filter((_, i) => openFlags[i]);
            return { entry, ports, rdns };
          }),
        ),
      ]);
      const devices: DiscoveredDevice[] = results.map(({ entry, ports, rdns }) => {
        const hostname = mdns.get(entry.ip) ?? rdns ?? null;
        const { kind, hint } = classifyCandidate(ports, hostname);
        return { ip: entry.ip, mac: entry.mac, hostname, ports, hint, kind };
      });
      return devices.sort((a, b) => (a.kind === b.kind ? ipOrder(a.ip, b.ip) : a.kind === 'computer' ? -1 : 1));
    })(),
    budget,
    [],
  );
}
