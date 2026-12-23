import type { ContainerView } from './types';

export type ContainerStatusKind = 'up' | 'down' | 'pending' | 'paused';

/** Container state + health → status kind and label (icon + text in the UI). */
export function containerStatus(c: Pick<ContainerView, 'state' | 'health'>): { s: ContainerStatusKind; label: string } {
  if (c.state === 'running') {
    if (c.health === 'unhealthy') return { s: 'down', label: 'Unhealthy' };
    if (c.health === 'starting') return { s: 'pending', label: 'Starting' };
    return { s: 'up', label: c.health === 'healthy' ? 'Healthy' : 'Running' };
  }
  if (c.state === 'restarting') return { s: 'pending', label: 'Restarting' };
  if (c.state === 'paused') return { s: 'paused', label: 'Paused' };
  return { s: 'down', label: c.state === 'exited' ? 'Exited' : c.state };
}
