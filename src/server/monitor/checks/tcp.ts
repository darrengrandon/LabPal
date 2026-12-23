import 'server-only';
import net from 'node:net';
import type { TcpConfig } from '@/lib/schemas';
import type { CheckResult } from './types';

export function checkTcp(cfg: TcpConfig, timeoutMs: number): Promise<CheckResult> {
  return new Promise((resolve) => {
    const start = performance.now();
    const sock = net.connect({ host: cfg.host, port: cfg.port });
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
