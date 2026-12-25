import 'server-only';
import type { ContainerView } from '@/lib/types';
import type { NetworkView } from '@/lib/topology';

export type ContainerAction = 'start' | 'stop' | 'restart';

export interface DockerProvider {
  kind: 'docker' | 'demo';
  available(): Promise<boolean>;
  list(): Promise<ContainerView[]>;
  /** Lightweight sorted container names without per-container stats calls. */
  listNames?(): Promise<string[]>;
  health(nameOrId: string): Promise<{ state: string; health: string | null } | null>;
  action(id: string, action: ContainerAction): Promise<void>;
  prune(): Promise<{ deleted: number; reclaimed: number }>;
  /** User-visible networks (bridge, macvlan, ipvlan, overlay) with their containers' names. Read-only. */
  networks(): Promise<NetworkView[]>;
  /** Streams log lines until the signal aborts. */
  logs(id: string, tail: number, onLine: (line: string, stream: 'out' | 'err') => void, signal: AbortSignal): Promise<void>;
}
