import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPLICAS, replicaFor } from '@/lib/hardware/replicas';
import { ALL_PROFILES } from '@/lib/hardware/registry';

const models = path.resolve(__dirname, '../public/models');
const licences = fs.readFileSync(path.join(models, 'LICENSES.md'), 'utf8');

describe('drop-in GLB replicas', () => {
  it('every replica names a known profile, ships its file, is credited in LICENSES.md, and has its decoder', () => {
    for (const [id, r] of Object.entries(REPLICAS)) {
      expect(ALL_PROFILES.some((p) => p.id === id), id).toBe(true);
      expect(r.file).toMatch(/^[a-z0-9-]+\.(glb|gltf)$/);
      expect(fs.existsSync(path.join(models, r.file)), r.file).toBe(true);
      expect(licences, `${r.file} recorded in LICENSES.md`).toContain(r.file);
      expect(r.scale).toBeGreaterThan(0);
      if (r.draco) for (const f of ['draco_decoder.wasm', 'draco_wasm_wrapper.js']) expect(fs.existsSync(path.join(models, 'draco', f)), f).toBe(true);
    }
  });

  it('nothing ships without a replica: no stray model files or decoder', () => {
    const files = fs.readdirSync(models).filter((f) => f !== 'LICENSES.md');
    const used = new Set(Object.values(REPLICAS).flatMap((r) => [r.file, ...(r.draco ? ['draco'] : [])]));
    expect(files.filter((f) => !used.has(f))).toEqual([]);
  });

  it('profiles without a replica keep the procedural model', () => {
    expect(replicaFor('raspberry-pi-5')).toBe(REPLICAS['raspberry-pi-5']);
    expect(replicaFor('no-such-profile')).toBeUndefined();
  });
});
