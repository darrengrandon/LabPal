import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseArpTable, readArpTable } from '@/server/discovery/arp';
import { classifyCandidate, DEMO_CANDIDATES, scanLan } from '@/server/discovery/scan';

describe('LAN ARP discovery', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'labpal-arp-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const sampleArp = [
    'IP address       HW type     Flags       HW address            Mask     Device',
    '10.0.0.45        0x1         0x2         DC:A6:32:4B:91:0E     *        eth0',
    '10.0.0.45        0x1         0x2         DC:A6:32:4B:91:0E     *        eth1',
    '10.0.0.50        0x1         0x0         00:00:00:00:00:00     *        eth0',
    '10.0.0.51        0x1         0x2         00:00:00:00:00:00     *        eth0',
    '10.0.0.52        0x1         0x2         ff:ff:ff:ff:ff:ff     *        eth0',
    '127.0.0.1        0x1         0x2         aa:bb:cc:dd:ee:01     *        lo',
    '169.254.1.2      0x1         0x2         aa:bb:cc:dd:ee:02     *        eth0',
    '224.0.0.251      0x1         0x2         01:00:5e:00:00:fb     *        eth0',
    '10.0.0.1         0x1         0x2         f4:92:bf:10:00:01     *        eth0',
  ].join('\n');

  it('parses valid entries, normalizes lowercase, deduplicates, and filters invalid rows', () => {
    expect(parseArpTable(sampleArp)).toEqual([
      { ip: '10.0.0.45', mac: 'dc:a6:32:4b:91:0e', iface: 'eth0' },
      { ip: '10.0.0.1', mac: 'f4:92:bf:10:00:01', iface: 'eth0' },
    ]);
  });

  it('readArpTable falls back to the first readable path and returns [] if none exist', async () => {
    const file = path.join(root, 'arp');
    writeFileSync(file, sampleArp);
    expect(await readArpTable([path.join(root, 'missing'), file])).toHaveLength(2);
    expect(await readArpTable([path.join(root, 'missing')])).toEqual([]);
  });

  it('classifies candidates accurately from open ports and hostnames', () => {
    expect(classifyCandidate([22], null)).toEqual({ kind: 'computer', hint: 'SSH' });
    expect(classifyCandidate([22, 80], null)).toEqual({ kind: 'computer', hint: 'SSH · Web' });
    expect(classifyCandidate([3389], null)).toEqual({ kind: 'computer', hint: 'Windows' });
    expect(classifyCandidate([3389, 443], null)).toEqual({ kind: 'computer', hint: 'Windows · Web' });
    expect(classifyCandidate([80, 443], 'gateway.lan')).toEqual({ kind: 'appliance', hint: 'Web' });
    expect(classifyCandidate([], 'sw-core')).toEqual({ kind: 'appliance', hint: 'Network device' });
    expect(classifyCandidate([], null)).toEqual({ kind: 'appliance', hint: 'Reachable on LAN' });
  });

  it('scanLan in demo mode filters out already-added host IPs', async () => {
    const all = await scanLan(new Set(), { demo: true });
    expect(all).toEqual(DEMO_CANDIDATES);
    const filtered = await scanLan(new Set(['10.0.0.45', '10.0.0.1']), { demo: true });
    expect(filtered.map((d) => d.ip)).toEqual(['10.0.0.52']);
  });
});
