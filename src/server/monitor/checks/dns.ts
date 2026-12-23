import 'server-only';
import { Resolver } from 'node:dns/promises';
import type { DnsConfig } from '@/lib/schemas';
import type { CheckResult } from './types';

function flatten(records: unknown[]): string[] {
  return records.map((r) => {
    if (typeof r === 'string') return r;
    if (Array.isArray(r)) return r.join('');
    if (r && typeof r === 'object' && 'exchange' in r) return String((r as { exchange: string }).exchange);
    return JSON.stringify(r);
  });
}

export async function checkDns(cfg: DnsConfig, timeoutMs: number): Promise<CheckResult> {
  const resolver = new Resolver({ timeout: timeoutMs, tries: 1 });
  if (cfg.server) resolver.setServers([cfg.server]);
  const start = performance.now();
  try {
    const records = flatten((await resolver.resolve(cfg.hostname, cfg.recordType)) as unknown[]);
    const latencyMs = Math.round(performance.now() - start);
    if (cfg.expected && !records.some((r) => r.includes(cfg.expected))) {
      return { ok: false, latencyMs, message: `Got ${records.join(', ') || 'no records'}, expected ${cfg.expected}` };
    }
    return { ok: true, latencyMs, message: records.slice(0, 3).join(', ') || 'Resolved' };
  } catch (e) {
    return { ok: false, latencyMs: null, message: (e as NodeJS.ErrnoException).code || (e as Error).message };
  }
}
