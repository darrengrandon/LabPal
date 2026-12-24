import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from './fixtures';

// The production server is what Docker and install.sh ship. Next's file tracing copies only
// what the server reads; a filesystem call it cannot scope pulls in the whole project instead
// (sources, tests, local data, untracked files), so the shipped server must contain none of it.
test('the standalone server ships no sources, tests or stray project files', async ({}, info) => {
  test.skip(info.project.name !== 'desktop', 'checks build output, not a page');
  const out = path.resolve(__dirname, '../.next/standalone');
  const top = fs.readdirSync(out).sort();
  for (const needed of ['server.js', 'package.json', 'node_modules', 'drizzle', '.next']) expect(top).toContain(needed);
  const allowed = new Set(['server.js', 'package.json', 'node_modules', 'drizzle', '.next', 'public', 'peer.mjs']);
  expect(top.filter((n) => !allowed.has(n))).toEqual([]);
});
