import { spawn } from 'node:child_process';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

// The preload runs in a child process so it never patches this test worker's `http`.
let child: ReturnType<typeof spawn>;
let port = 0;
const server = `
const http = require('node:http');
http.createServer((req, res) => res.end(JSON.stringify({ peer: req.headers['x-labpal-peer'], flag: process.env.LABPAL_PEER_HEADER }))).listen(0, '127.0.0.1', function () { console.log(this.address().port); });
`;

beforeAll(async () => {
  child = spawn(process.execPath, ['--import', path.resolve('scripts/peer.mjs'), '-e', server], { stdio: ['ignore', 'pipe', 'inherit'] });
  port = await new Promise<number>((resolve) => child.stdout!.once('data', (d: Buffer) => resolve(Number(String(d).trim()))));
});
afterAll(() => child.kill());

it('the preload pins the socket address and overwrites a client-sent value', async () => {
  const plain = await (await fetch(`http://127.0.0.1:${port}/`)).json();
  expect(plain).toEqual({ peer: '127.0.0.1', flag: '1' });
  const spoofed = await (await fetch(`http://127.0.0.1:${port}/`, { headers: { 'x-labpal-peer': '6.6.6.6', 'x-forwarded-for': '7.7.7.7' } })).json();
  expect(spoofed.peer).toBe('127.0.0.1');
});
