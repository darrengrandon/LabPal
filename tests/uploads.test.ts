import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CHUNK_SIZE, Uploads } from '@/server/files/uploads';

let base: string;
let root: string;
let up: Uploads;

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-up-'));
  root = path.join(base, 'root');
  fs.mkdirSync(path.join(root, 'in'), { recursive: true });
  up = new Uploads(root, path.join(base, 'tmp'));
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

describe('chunked upload', () => {
  it('assembles chunks in order into the target folder', async () => {
    const data = Buffer.alloc(CHUNK_SIZE * 2 + 123, 7);
    data[0] = 1;
    data[data.length - 1] = 9;
    const { id, chunkSize } = await up.init('in', 'big.bin', data.length);
    for (let off = 0; off < data.length; off += chunkSize) {
      await up.write(id, off, data.subarray(off, off + chunkSize));
    }
    const done = await up.complete(id);
    expect(done).toEqual({ path: 'in/big.bin', size: data.length });
    expect(Buffer.compare(fs.readFileSync(path.join(root, 'in/big.bin')), data)).toBe(0);
    expect(fs.readdirSync(path.join(base, 'tmp'))).toEqual([]);
  });

  it('rejects out-of-order chunks but tolerates a retried chunk', async () => {
    const { id } = await up.init('in', 'f.txt', 10);
    await expect(up.write(id, 5, Buffer.from('12345'))).rejects.toThrow(/Expected offset 0/);
    await up.write(id, 0, Buffer.from('12345'));
    expect(await up.write(id, 0, Buffer.from('12345'))).toEqual({ received: 5 });
    await up.write(id, 5, Buffer.from('67890'));
    await up.complete(id);
    expect(fs.readFileSync(path.join(root, 'in/f.txt'), 'utf8')).toBe('1234567890');
  });

  it('refuses incomplete, oversize, and traversal uploads', async () => {
    const { id } = await up.init('in', 'g.txt', 4);
    await expect(up.write(id, 0, Buffer.from('12345'))).rejects.toThrow(/exceeds/);
    await up.write(id, 0, Buffer.from('12'));
    await expect(up.complete(id)).rejects.toThrow(/Incomplete/);
    await expect(up.init('../', 'x', 1)).rejects.toThrow();
    await expect(up.init('in', '../x', 1)).rejects.toThrow();
    await expect(up.write('../../etc/passwd', 0, Buffer.from('x'))).rejects.toThrow(/Unknown upload/);
  });

  it('does not overwrite existing files unless asked', async () => {
    fs.writeFileSync(path.join(root, 'in/dup.txt'), 'old');
    await expect(up.init('in', 'dup.txt', 3)).rejects.toThrow(/exists/);
    const { id } = await up.init('in', 'dup.txt', 3, true);
    await up.write(id, 0, Buffer.from('new'));
    await up.complete(id, true);
    expect(fs.readFileSync(path.join(root, 'in/dup.txt'), 'utf8')).toBe('new');
  });

  it('cancel removes temp data', async () => {
    const { id } = await up.init('in', 'c.txt', 3);
    await up.cancel(id);
    await expect(up.write(id, 0, Buffer.from('x'))).rejects.toThrow(/Unknown/);
  });

  it('handles empty files', async () => {
    const { id } = await up.init('in', 'empty.txt', 0);
    expect(await up.complete(id)).toEqual({ path: 'in/empty.txt', size: 0 });
  });
});
