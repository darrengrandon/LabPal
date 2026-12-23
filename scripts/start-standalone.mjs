// Starts the standalone production server (output: 'standalone'), copying static assets first.
// Plain ESM JS because the dev box's Node has no TypeScript stripping; it has no app logic.
import { cpSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';

const out = '.next/standalone';
if (!existsSync(`${out}/server.js`)) {
  console.error('Run `pnpm build` first.');
  process.exit(1);
}
cpSync('.next/static', `${out}/.next/static`, { recursive: true });
cpSync('public', `${out}/public`, { recursive: true });
cpSync('scripts/peer.mjs', `${out}/peer.mjs`);
if (process.argv.includes('--prepare')) process.exit(0);
const child = spawn(process.execPath, ['--import', './peer.mjs', 'server.js'], { cwd: out, stdio: 'inherit', env: { ...process.env, HOSTNAME: process.env.HOSTNAME || '0.0.0.0' } });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
