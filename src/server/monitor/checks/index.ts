import 'server-only';
import { dnsConfig, dockerConfig, httpConfig, pingConfig, tcpConfig } from '@/lib/schemas';
import type { MonitorType } from '@/lib/types';
import { checkDns } from './dns';
import { checkDocker } from './docker';
import { checkHttp } from './http';
import { checkPing } from './ping';
import { checkTcp } from './tcp';
import type { CheckResult } from './types';
import type { Egress } from '../../net/egress';

export type { CheckResult };

/** Runs one check by type. Config is re-validated with zod before use. */
export async function runCheck(type: MonitorType, rawConfig: unknown, timeoutMs: number, egress: Egress = { allowLinkLocal: false }): Promise<CheckResult> {
  try {
    switch (type) {
      case 'http':
        return await checkHttp(httpConfig.parse(rawConfig), timeoutMs, Date.now, egress);
      case 'tcp':
        return await checkTcp(tcpConfig.parse(rawConfig), timeoutMs, egress);
      case 'ping':
        return await checkPing(pingConfig.parse(rawConfig), timeoutMs);
      case 'dns':
        return await checkDns(dnsConfig.parse(rawConfig), timeoutMs);
      case 'docker':
        return await checkDocker(dockerConfig.parse(rawConfig));
    }
  } catch (e) {
    return { ok: false, latencyMs: null, message: (e as Error).message || 'Check failed' };
  }
}

/** Short human-readable target string for lists. */
export function describeTarget(type: MonitorType, cfg: Record<string, unknown>): string {
  switch (type) {
    case 'http':
      return String(cfg.url ?? '');
    case 'tcp':
      return `${cfg.host}:${cfg.port}`;
    case 'ping':
      return String(cfg.host ?? '');
    case 'dns':
      return `${cfg.hostname} ${cfg.recordType ?? 'A'}`;
    case 'docker':
      return String(cfg.container ?? '');
  }
}
