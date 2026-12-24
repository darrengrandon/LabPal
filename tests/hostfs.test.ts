import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { chassisTypeName, readDmi, readHostName } from '@/server/hosts/hostfs';
import { detectArchetype, cleanDmi, systemModel } from '@/server/hosts/archetype';
import { pickCpuTemp } from '@/server/hosts/hwmon';
import { resolveProfile } from '@/lib/hardware/registry';

describe('hostfs Docker mounts', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'labpal-hostfs-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const writeFiles = (dir: string, files: Record<string, string>) => {
    mkdirSync(dir, { recursive: true });
    for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
    return dir;
  };

  it('reads and trims /host/etc/hostname, returning null when missing or blank', async () => {
    const file = path.join(root, 'hostname');
    writeFileSync(file, 'homelab-box\n');
    expect(await readHostName([file])).toBe('homelab-box');
    const blank = path.join(root, 'blank');
    writeFileSync(blank, '  \n');
    expect(await readHostName([blank, path.join(root, 'missing'), file])).toBe('homelab-box');
    expect(await readHostName([path.join(root, 'missing'), blank])).toBeNull();
  });

  it('decodes SMBIOS numeric chassis codes and preserves text strings', () => {
    expect(chassisTypeName('35')).toBe('Mini PC');
    expect(chassisTypeName('15')).toBe('Space-saving');
    expect(chassisTypeName('23')).toBe('Rack Mount Chassis');
    expect(chassisTypeName('3')).toBe('Desktop');
    expect(chassisTypeName('Desktop')).toBe('Desktop');
    expect(chassisTypeName('')).toBe('');
  });

  it('reads DMI fields from the first populated root and falls back to board_name when product_name is junk', async () => {
    const dell35 = writeFiles(path.join(root, 'dmi-35'), {
      sys_vendor: 'Dell Inc.\n',
      product_name: 'OptiPlex 3060\n',
      product_version: '\n',
      board_name: '0NV0M7\n',
      chassis_type: '35\n',
    });
    const dmi = await readDmi([path.join(root, 'missing-dmi'), dell35]);
    expect(dmi).toEqual({ manufacturer: 'Dell Inc.', model: 'OptiPlex 3060', version: '', boardName: '0NV0M7', chassisType: 'Mini PC' });

    const junk = writeFiles(path.join(root, 'dmi-junk'), {
      sys_vendor: 'Dell Inc.',
      product_name: 'To Be Filled By O.E.M.',
      board_name: '0NV0M7',
      chassis_type: '3',
    });
    const d2 = await readDmi([junk]);
    expect(d2?.chassisType).toBe('Desktop');
    expect(systemModel({ manufacturer: d2!.manufacturer, model: d2!.model, boardName: d2!.boardName })).toBe('Dell Inc. 0NV0M7');
    expect(await readDmi([path.join(root, 'nope')])).toBeNull();
  });

  it('detects Dell OptiPlex 3060 as Mini PC (exact profile) even when chassis_type is Desktop', () => {
    for (const chassisType of ['Mini PC', 'Desktop', 'Low Profile Desktop', '']) {
      const archetype = detectArchetype({ manufacturer: 'Dell Inc.', model: 'OptiPlex 3060', chassisType });
      expect(archetype, chassisType).toBe('minipc');
      expect(systemModel({ manufacturer: 'Dell Inc.', model: 'OptiPlex 3060' })).toBe('Dell Inc. OptiPlex 3060');
      expect(resolveProfile({ model: 'Dell Inc. OptiPlex 3060', archetype })).toMatchObject({ level: 'exact', profile: { id: 'dell-optiplex-3060-micro' } });
    }
    expect(detectArchetype({ manufacturer: 'Dell Inc.', model: 'OptiPlex 3060 Tower', chassisType: 'Mini Tower' })).toBe('tower');
    expect(systemModel({ model: 'Docker Container' })).toBe('');
  });

  it('cleanDmi and systemModel filter OEM placeholder strings and control characters', () => {
    for (const junk of [
      'To Be Filled By O.E.M.',
      'Default string',
      'System manufacturer',
      'System Product Name',
      'Chassis Manufacture',
      'Not Applicable',
      'Unknown',
      'TBD',
      '00000000',
      'FFFFFF',
      '   \x00\t\n  ',
    ]) {
      expect(cleanDmi(junk), junk).toBe('');
      expect(systemModel({ manufacturer: junk, model: junk }), junk).toBe('');
    }
    expect(cleanDmi('Dell\x00 Inc.\n  OptiPlex\t3060')).toBe('Dell Inc. OptiPlex 3060');
    expect(systemModel({ manufacturer: 'System manufacturer', model: 'To Be Filled By O.E.M.', boardName: 'B550M PRO' })).toBe('B550M PRO');
  });

  it('pickCpuTemp chooses CPU package/zone sensors and ignores NVMe/NIC chips', () => {
    expect(
      pickCpuTemp([
        { chip: 'nvme', label: 'Composite', c: 41 },
        { chip: 'coretemp', label: 'Core 0', c: 48 },
        { chip: 'coretemp', label: 'Package id 0', c: 53 },
      ]),
    ).toBe(53);
    expect(
      pickCpuTemp([
        { chip: 'nvme', label: 'Composite', c: 40 },
        { chip: 'k10temp', label: 'Tctl', c: 61 },
      ]),
    ).toBe(61);
    expect(pickCpuTemp([{ chip: 'cpu_thermal', label: '', c: 45 }])).toBe(45);
    expect(pickCpuTemp([{ chip: 'acpitz', label: '', c: 39 }])).toBe(39);
    expect(pickCpuTemp([{ chip: 'nvme', label: 'Composite', c: 42 }])).toBeNull();
    expect(pickCpuTemp(undefined)).toBeNull();
  });
});
