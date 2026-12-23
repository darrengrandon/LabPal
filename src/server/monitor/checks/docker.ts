import 'server-only';
import type { DockerConfig } from '@/lib/schemas';
import { getDocker } from '@/server/docker';
import type { CheckResult } from './types';

export async function checkDocker(cfg: DockerConfig): Promise<CheckResult> {
  const start = performance.now();
  try {
    const h = await getDocker().health(cfg.container);
    const latencyMs = Math.round(performance.now() - start);
    if (!h) return { ok: false, latencyMs: null, message: `Container ${cfg.container} not found` };
    if (h.state !== 'running') return { ok: false, latencyMs, message: `Container ${h.state}` };
    if (h.health === 'unhealthy') return { ok: false, latencyMs, message: 'Health check: unhealthy' };
    return { ok: true, latencyMs, message: h.health ? `Running, ${h.health}` : 'Running' };
  } catch (e) {
    return { ok: false, latencyMs: null, message: (e as Error).message || 'Docker unavailable' };
  }
}
