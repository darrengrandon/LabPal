import 'server-only';
import type { ContainerView } from '@/lib/types';

export type ContainerAction = 'start' | 'stop' | 'restart';

export interface DockerProvider {
  kind: 'docker' | 'demo';
  available(): Promise<boolean>;
  list(): Promise<ContainerView[]>;
  health(nameOrId: string): Promise<{ state: string; health: string | null } | null>;
  action(id: string, action: ContainerAction): Promise<void>;
  prune(): Promise<{ deleted: number; reclaimed: number }>;
  /** Streams log lines until the signal aborts. */
  logs(id: string, tail: number, onLine: (line: string, stream: 'out' | 'err') => void, signal: AbortSignal): Promise<void>;
}
