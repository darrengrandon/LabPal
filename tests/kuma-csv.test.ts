import { describe, expect, it } from 'vitest';
import { parseCsv } from '@/lib/csv';
import { CSV_MAX_ROWS, CsvImportError, isKumaCsv, kumaCsvToBackup, kumaToConfig } from '@/server/backup/kuma';
import { toCsv } from '@/server/backup/tabular';

describe('parseCsv', () => {
  it('reads RFC 4180: quotes, doubled quotes, embedded commas and line breaks, CRLF or LF, BOM', () => {
    expect(parseCsv('\ufeffa,b\r\n"x, y","say ""hi"""\n"multi\nline",\n\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['multi\nline', ''],
    ]);
    expect(parseCsv('a,b')).toEqual([['a', 'b']]);
    expect(parseCsv('')).toEqual([]);
    expect(() => parseCsv('"open')).toThrow(/not closed/);
  });
  it("reads back what LabPal's own CSV writer writes, formula guard included", () => {
    const rows = [{ a: '=SUM(1)', b: 'x,"y"', c: -3 }];
    const csv = toCsv(['a', 'b', 'c'].map((key) => ({ key, get: (r: Record<string, unknown>) => r[key] as string | number })), rows);
    expect(parseCsv(csv)).toEqual([['a', 'b', 'c'], ['=SUM(1)', 'x,"y"', '-3']]);
  });
});

describe('Uptime Kuma CSV monitor list', () => {
  const csv = [
    'Friendly Name,Monitor Type,URL,Hostname,Port,Heartbeat Interval,Retries,Timeout,Keyword,Accepted Status Codes,Active,Notes',
    'Plex,http,http://plex.lan:32400/web,,,30,2,5,,200-299;301,1,ignored column',
    'NAS SSH,port,,nas.lan,22,60,0,,,,true,',
    'Router,ping,,192.168.1.1,,,,,,,0,',
    'Wiki,keyword,https://wiki.lan,,,120,,,Welcome,,yes,',
    'Group,group,,,,,,,,,,',
    'Push,push,,,,,,,,,,',
    ',,,,,,,,,,,',
  ].join('\n');

  it('maps headers in any case and spelling to Kuma fields, with numbers and booleans', () => {
    const { monitorList } = kumaCsvToBackup(csv);
    expect(monitorList[0]).toEqual({ name: 'Plex', type: 'http', url: 'http://plex.lan:32400/web', interval: 30, maxretries: 2, timeout: 5, accepted_statuscodes: ['200-299', '301'], active: true });
    expect(monitorList[1]).toMatchObject({ name: 'NAS SSH', type: 'port', hostname: 'nas.lan', port: '22', active: true });
    expect(monitorList[2]).toMatchObject({ active: false });
    expect(monitorList[6]).toEqual({ type: 'unknown' });
  });

  it('goes through the Kuma mapping: supported types imported, the rest skipped with a reason', () => {
    const { config, skipped } = kumaToConfig(kumaCsvToBackup(csv));
    const monitors = config.monitors ?? [];
    expect(monitors.map((m) => [m.name, m.type])).toEqual([['Plex', 'http'], ['NAS SSH', 'tcp'], ['Router', 'ping'], ['Wiki', 'http']]);
    expect(monitors[0]).toMatchObject({ intervalSec: 30, retries: 2, timeoutMs: 5000, enabled: true, isPublic: false, config: { expectedStatus: '200-299,301' } });
    expect(monitors[2]).toMatchObject({ enabled: false });
    expect(monitors[3]).toMatchObject({ config: { keyword: 'Welcome' } });
    expect(config.channels).toEqual([]);
    expect(skipped.map((s) => s.name)).toEqual(['Group', 'Push', 'unknown monitor']);
  });

  it('refuses files without a name and type header, broken quoting, and oversized lists', () => {
    expect(() => kumaCsvToBackup('url\nhttp://x')).toThrow(CsvImportError);
    expect(() => kumaCsvToBackup('name,type\n"Plex,http')).toThrow(/Not a valid CSV file/);
    expect(() => kumaCsvToBackup(`name,type\n${'a,http\n'.repeat(CSV_MAX_ROWS + 1)}`)).toThrow(/at most 5000/);
  });

  it('is recognised only in its envelope', () => {
    expect(isKumaCsv({ format: 'kuma-csv', csv: 'name,type' })).toBe(true);
    expect(isKumaCsv({ format: 'kuma-csv' })).toBe(false);
    expect(isKumaCsv('name,type')).toBe(false);
  });
});
