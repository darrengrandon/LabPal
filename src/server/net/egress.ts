import 'server-only';
import dns from 'node:dns';
import net from 'node:net';

/**
 * Outbound guard for monitor checks and alert channels. LAN, loopback, Tailscale and internet
 * targets are the point of a homelab monitor and stay allowed; link-local addresses (where cloud
 * metadata services live: 169.254.169.254, fd00:ec2::254) are refused unless Settings opts in.
 */
export type Egress = { allowLinkLocal: boolean };

export class EgressError extends Error {}

function v4(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  return m ? m.slice(1).map(Number) : null;
}

/** Why an address may not be contacted, or null. Accepts brackets and zone ids. */
export function blockedReason(raw: string): string | null {
  const ip = raw.trim().replace(/^\[|\]$/g, '').replace(/%.*$/, '').toLowerCase();
  if (!net.isIP(ip)) return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip)?.[1];
  const four = v4(mapped ?? ip);
  if (four) return four[0] === 169 && four[1] === 254 ? `${mapped ?? ip} is link-local (cloud metadata range)` : null;
  if (/^fe[89ab][0-9a-f]:/.test(ip)) return `${ip} is link-local`;
  if (ip === 'fd00:ec2::254') return `${ip} is a link-local metadata address`;
  return null;
}

const hint = ' Allow link-local targets in Settings to reach it.';

export function assertAllowedIp(ip: string, allowLinkLocal: boolean) {
  const why = allowLinkLocal ? null : blockedReason(ip);
  if (why) throw new EgressError(`Refused: ${why}.${hint}`);
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;
type Lookup = (hostname: string, options: dns.LookupOptions, cb: LookupCb) => void;

/** A `lookup` for node:http / node:net that checks every resolved address at connect time. */
export function guardedLookup(allowLinkLocal: boolean, base: Lookup = dns.lookup as unknown as Lookup): Lookup {
  return (hostname, options, cb) => {
    base(hostname, options, (err, address, family) => {
      if (err) return cb(err, address, family);
      const list = Array.isArray(address) ? address.map((a) => a.address) : [address];
      try {
        for (const a of list) assertAllowedIp(a, allowLinkLocal);
      } catch (e) {
        return cb(e as NodeJS.ErrnoException, address, family);
      }
      cb(null, address, family);
    });
  };
}

const resolveAll = async (host: string) => (await dns.promises.lookup(host, { all: true })).map((a) => a.address);

/** For clients without a lookup hook (fetch): resolve first and check every address. */
export async function assertAllowedHost(host: string, allowLinkLocal: boolean, resolve = resolveAll): Promise<void> {
  const h = host.replace(/^\[|\]$/g, '');
  if (net.isIP(h)) return assertAllowedIp(h, allowLinkLocal);
  if (allowLinkLocal) return;
  for (const a of await resolve(h)) assertAllowedIp(a, false);
}
