import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import fsp from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

  it('across filesystems (EXDEV) an overwrite replaces a symlink at the target, never writes through it', async () => {
    fs.writeFileSync(path.join(root, 'in/original.txt'), 'keep me');
    fs.symlinkSync(path.join(root, 'in/original.txt'), path.join(root, 'in/link.txt'));
    const { id } = await up.init('in', 'link.txt', 3, true);
    await up.write(id, 0, Buffer.from('new'));
    const rename = vi.spyOn(fsp, 'rename').mockRejectedValueOnce(Object.assign(new Error('cross-device'), { code: 'EXDEV' }));
    try {
      await up.complete(id, true);
    } finally {
      rename.mockRestore();
    }
    expect(fs.readFileSync(path.join(root, 'in/original.txt'), 'utf8')).toBe('keep me');
    expect(fs.lstatSync(path.join(root, 'in/link.txt')).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(path.join(root, 'in/link.txt'), 'utf8')).toBe('new');
  });

  it('a name that appears between the check and the move is not clobbered (EXDEV path too)', async () => {
    for (const exdev of [false, true]) {
      const name = `late-${exdev}.txt`;
      const { id } = await up.init('in', name, 3);
      await up.write(id, 0, Buffer.from('new'));
      fs.writeFileSync(path.join(root, 'in', name), 'theirs'); // appears after init
      const spies = exdev ? [vi.spyOn(fsp, 'link').mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'EXDEV' }))] : [];
      // Skip the up-front check so the atomic step itself must refuse.
      const lstat = vi.spyOn(fs, 'lstatSync').mockReturnValueOnce(undefined);
      try {
        await expect(up.complete(id)).rejects.toThrow(/exists/);
      } finally {
        lstat.mockRestore();
        spies.forEach((s) => s.mockRestore());
      }
      expect(fs.readFileSync(path.join(root, 'in', name), 'utf8')).toBe('theirs');
    }
  });

  it('two uploads racing for one name: one wins, the other is refused, no torn file', async () => {
    const a = await up.init('in', 'race.txt', 4);
    const b = await up.init('in', 'race.txt', 4);
    await Promise.all([up.write(a.id, 0, Buffer.from('AAAA')), up.write(b.id, 0, Buffer.from('BBBB'))]);
    const results = await Promise.allSettled([up.complete(a.id), up.complete(b.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(['AAAA', 'BBBB']).toContain(fs.readFileSync(path.join(root, 'in/race.txt'), 'utf8'));
  });

  it('a chunk retried while the first copy is still in flight is written once', async () => {
    const chunk = Buffer.alloc(CHUNK_SIZE, 1);
    const { id } = await up.init('in', 'retry.bin', CHUNK_SIZE * 2);
    const results = await Promise.allSettled([up.write(id, 0, chunk), up.write(id, 0, chunk), up.write(id, 0, chunk)]);
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(fs.statSync(path.join(base, 'tmp', `${id}.part`)).size).toBe(CHUNK_SIZE);
    await up.write(id, CHUNK_SIZE, chunk);
    expect((await up.complete(id)).size).toBe(CHUNK_SIZE * 2);
  });

  it('an upload interrupted by a restart resumes where it stopped', async () => {
    const data = Buffer.from('0123456789');
    const { id } = await up.init('in', 'resume.txt', 10);
    await up.write(id, 0, data.subarray(0, 4));
    const after = new Uploads(root, path.join(base, 'tmp')); // a new process
    expect(await after.status(id)).toMatchObject({ id, size: 10, received: 4, dirRel: 'in', name: 'resume.txt' });
    await expect(after.write(id, 0, data.subarray(0, 8))).rejects.toThrow(/Expected offset 4/);
    await after.write(id, 4, data.subarray(4));
    expect(await after.complete(id)).toEqual({ path: 'in/resume.txt', size: 10 });
    expect(fs.readFileSync(path.join(root, 'in/resume.txt'), 'utf8')).toBe('0123456789');
  });

  it('ensureDirs creates nested folders safely inside STORAGE_ROOT and refuses traversal', async () => {
    const { id } = await up.init('in/nested/deep', 'note.txt', 5, false, true);
    await up.write(id, 0, Buffer.from('hello'));
    expect(await up.complete(id)).toEqual({ path: 'in/nested/deep/note.txt', size: 5 });
    expect(fs.readFileSync(path.join(root, 'in/nested/deep/note.txt'), 'utf8')).toBe('hello');
    await expect(up.init('in/../../escape', 'bad.txt', 1, false, true)).rejects.toThrow();
  });
});

