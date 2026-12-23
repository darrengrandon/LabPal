import 'server-only';
import { env } from '../env';
import { DemoDocker } from './demo';
import { RealDocker } from './real';
import type { DockerProvider } from './types';

export type { DockerProvider, ContainerAction } from './types';

const g = globalThis as unknown as { __labpalDocker?: DockerProvider };

export function getDocker(): DockerProvider {
  if (!g.__labpalDocker) {
    const e = env();
    g.__labpalDocker = e.demo ? new DemoDocker() : new RealDocker(e.dockerSocket);
  }
  return g.__labpalDocker;
}
