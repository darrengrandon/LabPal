import 'server-only';
import { shared } from '@/server/global';
import { env } from '../env';
import { DemoDocker } from './demo';
import { RealDocker } from './real';
import type { DockerProvider } from './types';

export type { DockerProvider, ContainerAction } from './types';

const slot = shared('docker', (): { provider?: DockerProvider } => ({}));

export function getDocker(): DockerProvider {
  if (!slot.provider) {
    const e = env();
    slot.provider = e.demo ? new DemoDocker() : new RealDocker(e.dockerTarget);
  }
  return slot.provider;
}
