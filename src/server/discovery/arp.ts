import 'server-only';
import { readFile } from 'node:fs/promises';

export type ArpEntry = {
  ip: string;
  mac: string;
  iface: string;
};

function isUsableIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = nums as [number, number, number, number];
  if (a === 0 || a === 127 || a >= 224) return false;
  if (a === 169 && b === 254) return false;
  return true;
}

const EMPTY_HW_ADDR = /^(00:){5}00$|^(ff:){5}ff$/i;
const VALID_HW_ADDR = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i;

/** Parses Linux `/proc/net/arp` contents into unique active LAN IPv4 entries. Pure. */
export function parseArpTable(text: string): ArpEntry[] {
  const seen = new Set<string>();
  const out: ArpEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 6) continue;
    const ip = cols[0]!;
    const flags = cols[2]!;
    const hwAddr = cols[3]!;
    const iface = cols[5]!;
    if (ip === 'IP' || flags === '0x0') continue;
    if (!isUsableIpv4(ip)) continue;
    if (!VALID_HW_ADDR.test(hwAddr) || EMPTY_HW_ADDR.test(hwAddr)) continue;
    if (seen.has(ip)) continue;
    seen.add(ip);
    out.push({ ip, mac: hwAddr.toLowerCase(), iface });
  }
  return out;
}

/** Reads the host ARP table from `/host/proc/net/arp` (Docker) or `/proc/net/arp`. */
export async function readArpTable(paths: readonly string[] = ['/host/proc/net/arp', '/proc/net/arp']): Promise<ArpEntry[]> {
  for (const p of paths) {
    try {
      const text = await readFile(/*turbopackIgnore: true*/ p, 'utf8');
      return parseArpTable(text);
    } catch {
      // try next path
    }
  }
  return [];
}
