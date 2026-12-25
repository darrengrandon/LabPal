import 'server-only';
import { dockerTarget } from './docker/target';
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
    storageRootsRaw: process.env.STORAGE_ROOTS || '',
    storageDockDir: process.env.STORAGE_DOCK_DIR ? path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DOCK_DIR) : null,
    demo,
    /** Tests only: scale data on top of the demo (60 monitors, 1,200 incidents, 5,000 events). */
    demoStress: demo && flag(process.env.DEMO_STRESS),
    agent: flag(process.env.AGENT_MODE),
    agentServer: process.env.LABPAL_SERVER || '',
    agentToken: process.env.LABPAL_TOKEN || '',
    agentInterval: Math.max(5, Number(process.env.AGENT_INTERVAL || 15)),
    dockerTarget: dockerTarget(process.env),
    disableBackground: flag(process.env.LABPAL_NO_BACKGROUND),
    /** Reverse proxies in front of LabPal whose X-Forwarded-For entries are trusted (0 = none). */
    trustProxy: Math.max(0, Math.min(5, Math.floor(Number(process.env.TRUST_PROXY || 0)) || 0)),
    /** Set by `scripts/peer.mjs`: the peer-address header is written by the server itself. */
    peerHeader: process.env.LABPAL_PEER_HEADER === '1',
  };
}
