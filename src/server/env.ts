import path from 'node:path';

/** Environment, read lazily so tests can override process.env. */
export function env() {
  const flag = (v: string | undefined) => v === 'true' || v === '1';
  // User data paths are runtime configuration: keep them out of build-time file tracing.
  const dataDir = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || './data');
  const demo = flag(process.env.DEMO_MODE);
  return {
    dataDir,
    storageRoot: path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_ROOT || path.join(/*turbopackIgnore: true*/ dataDir, demo ? 'demo-files' : 'files')),
    demo,
    agent: flag(process.env.AGENT_MODE),
    agentServer: process.env.LABPAL_SERVER || '',
    agentToken: process.env.LABPAL_TOKEN || '',
    agentInterval: Math.max(5, Number(process.env.AGENT_INTERVAL || 15)),
    dockerSocket: process.env.DOCKER_SOCKET || '/var/run/docker.sock',
    disableBackground: flag(process.env.LABPAL_NO_BACKGROUND),
  };
}
