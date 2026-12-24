import { describe, expect, it } from 'vitest';
import { ALL_PROFILES, resolveProfile } from '@/lib/hardware/registry';
import { ARCHETYPES, type Archetype } from '@/lib/types';
import { detectArchetype } from '@/server/hosts/archetype';

const r = (model: string, archetype: Archetype) => resolveProfile({ model, archetype });

describe('resolveProfile', () => {
  it('matches the demo hardware exactly', () => {
    expect(r('Raspberry Pi 5 Model B Rev 1.0', 'sbc')).toMatchObject({ level: 'exact', profile: { id: 'raspberry-pi-5' } });
    expect(r('Dell PowerEdge R740', 'rack2u')).toMatchObject({ level: 'exact', profile: { id: 'dell-poweredge-r740' } });
    expect(r('Dell PowerEdge R640', 'rack1u')).toMatchObject({ level: 'exact', profile: { id: 'dell-poweredge-r640' } });
    expect(r('UniFi USW-24-PoE', 'switch')).toMatchObject({ level: 'exact', profile: { id: 'unifi-usw-24-poe' } });
    expect(r('Synology DS923+ (4-bay)', 'nas')).toMatchObject({ level: 'exact', profile: { id: 'synology-ds923plus' } });
    expect(r('Dell OptiPlex 7080 Micro', 'minipc')).toMatchObject({ level: 'exact', profile: { id: 'dell-optiplex-micro' } });
  });

  it('matches real DMI and device-tree strings as the collector builds them', () => {
    // "<manufacturer> <model>" from systeminformation.system()
    expect(r('Raspberry Pi Foundation Raspberry Pi 5 Model B Rev 1.0', 'sbc').profile.id).toBe('raspberry-pi-5');
    expect(r('Raspberry Pi Foundation Raspberry Pi 4 Model B Rev 1.4', 'sbc').profile.id).toBe('raspberry-pi-4');
    expect(r('Dell Inc. PowerEdge R740xd', 'rack2u').profile.id).toBe('dell-poweredge-r740');
    // The collector's archetype detection agrees, so the exact profile is used.
    expect(detectArchetype({ manufacturer: 'Dell Inc.', model: 'PowerEdge R640' })).toBe('rack1u');
    expect(detectArchetype({ manufacturer: 'Raspberry Pi Foundation', model: 'Raspberry Pi 5 Model B Rev 1.0' })).toBe('sbc');
  });

  it('falls back to the series, then to the device class', () => {
    // (Pi 3B+, R650, DS220+, M720q and ROCK 5B became exact profiles; these models have none.)
    expect(r('Raspberry Pi 2 Model B Rev 1.1', 'sbc')).toMatchObject({ level: 'series', profile: { id: 'raspberry-pi' } });
    expect(r('Dell Inc. PowerEdge R440', 'rack1u')).toMatchObject({ level: 'series', profile: { id: 'dell-poweredge-rack1u', archetype: 'rack1u' } });
    expect(r('Ubiquiti USW-Pro-48', 'switch')).toMatchObject({ level: 'series', profile: { id: 'unifi-switch' } });
    expect(r('Synology DS118', 'nas').level).toBe('series');
    expect(r('LENOVO ThinkCentre M70q Gen 3', 'minipc').level).toBe('series');
    expect(r('Pine64 RockPro64', 'sbc')).toMatchObject({ level: 'class', profile: { id: 'sbc-generic' } });
    expect(r('', 'tower')).toMatchObject({ level: 'class', profile: { id: 'tower-generic' } });
  });

  it('respects the class the user chose over the model string', () => {
    // A Pi set to "mini PC" (e.g. in a case) gets the mini PC model.
    expect(r('Raspberry Pi 5 Model B Rev 1.0', 'minipc')).toMatchObject({ level: 'class', profile: { archetype: 'minipc' } });
    // An R740 marked as 1U gets the PowerEdge series in 1U form.
    expect(r('Dell PowerEdge R740', 'rack1u')).toMatchObject({ level: 'series', profile: { archetype: 'rack1u' } });
  });

  it('every device class resolves to a profile of that class with parts', () => {
    for (const a of ARCHETYPES) {
      const { profile } = r('Unknown Thing 9000', a.id);
      expect(profile.archetype).toBe(a.id);
      expect(profile.parts.length).toBeGreaterThan(2);
    }
  });

  it('profiles are well formed: unique ids, unique part ids, a CPU-class part', () => {
    const ids = ALL_PROFILES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of ALL_PROFILES) {
      const partIds = p.parts.map((x) => x.id);
      expect(new Set(partIds).size, p.id).toBe(partIds.length);
      if (p.archetype !== 'switch') expect(p.parts.some((x) => x.kind === 'cpu'), p.id).toBe(true);
      for (const part of p.parts) expect(part.label.length, `${p.id}/${part.id}`).toBeGreaterThan(0);
    }
  });
});

describe('inspector materials', () => {
  it('every material has a colour token in globals.css', async () => {
    const { readFileSync } = await import('node:fs');
    const { MAT_TOKENS } = await import('@/lib/hardware/shapes');
    const css = readFileSync('src/app/globals.css', 'utf8');
    for (const token of Object.values(MAT_TOKENS)) expect(css, token).toMatch(new RegExp(`--${token}:\\s*#[0-9a-f]{6};`));
  });
});
