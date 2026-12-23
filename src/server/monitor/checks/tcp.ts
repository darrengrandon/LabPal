import 'server-only';
import net from 'node:net';
import type { TcpConfig } from '@/lib/schemas';
import type { CheckResult } from './types';
import { assertAllowedIp, guardedLookup, type Egress } from '../../net/egress';

export function checkTcp(cfg: TcpConfig, timeoutMs: number, egress: Egress = { allowLinkLocal: false }): Promise<CheckResult> {
  return new Promise((resolve) => {
    const start = performance.now();
    try {
      assertAllowedIp(cfg.host, egress.allowLinkLocal);
    } catch (e) {
      return resolve({ ok: false, latencyMs: null, message: (e as Error).message });
    }
    const sock = net.connect({ host: cfg.host, port: cfg.port, lookup: guardedLookup(egress.allowLinkLocal) as never });
    const done = (r: CheckResult) => {
      sock.destroy();
      resolve(r);
    };
    sock.setTimeout(timeoutMs, () => done({ ok: false, latencyMs: null, message: `Timed out after ${timeoutMs} ms` }));
    sock.once('connect', () =>
      done({ ok: true, latencyMs: Math.round(performance.now() - start), message: `Port ${cfg.port} open` }),
    );
    sock.once('error', (e) => done({ ok: false, latencyMs: null, message: e.message }));
  });
}
