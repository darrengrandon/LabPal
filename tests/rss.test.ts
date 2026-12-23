import { describe, expect, it } from 'vitest';
import { incidentTitle, statusFeed } from '@/lib/rss';

const now = Date.UTC(2026, 11, 23, 12);
const inc = (o: Partial<Parameters<typeof incidentTitle>[0]> = {}) => ({ id: 7, monitorName: 'Plex', startedAt: now - 3600_000, resolvedAt: now - 3000_000, note: '', ...o });

describe('statusFeed', () => {
  it('is RSS 2.0 with one item per incident', () => {
    const xml = statusFeed({ title: 'Lab status', description: '', link: 'https://lab.example/status', incidents: [inc(), inc({ id: 8, resolvedAt: null })], now });
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml.match(/<item>/g)).toHaveLength(2);
    expect(xml).toContain('<title>Plex was down for 10m</title>');
    expect(xml).toContain('<title>Plex is down</title>');
    expect(xml).toContain('<guid isPermaLink="false">labpal-incident-7-resolved</guid>');
    expect(xml).toContain('<guid isPermaLink="false">labpal-incident-8</guid>');
    expect(xml).toContain('<description>Incidents for Lab status</description>');
  });
  it('escapes names and notes; drops control characters XML forbids', () => {
    const xml = statusFeed({ title: 'A & B <lab>', description: 'x', link: 'https://h/status?a=1&b=2', incidents: [inc({ monitorName: '<b>x</b>', note: 'ISP fault ]]> & "fixed"\u0001' })], now });
    expect(xml).not.toContain('<b>');
    expect(xml).toContain('A &amp; B &lt;lab&gt;');
    expect(xml).toContain('https://h/status?a=1&amp;b=2');
    expect(xml).toContain('ISP fault ]]&gt; &amp; &quot;fixed&quot;</description>');
    expect(xml).not.toContain('\u0001');
  });
});

describe('statusAtom', () => {
  it('is Atom 1.0: feed id, self link, one entry per incident with a tag id per state', async () => {
    const { statusAtom } = await import('@/lib/rss');
    const xml = statusAtom({ title: 'Lab status', description: '', link: 'https://lab.example/status', self: 'https://lab.example/api/status/feed?format=atom', incidents: [inc(), inc({ id: 8, resolvedAt: null })], now });
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom">')).toBe(true);
    expect(xml.match(/<entry>/g)).toHaveLength(2);
    expect(xml).toContain('<link rel="self" type="application/atom+xml" href="https://lab.example/api/status/feed?format=atom"/>');
    expect(xml).toContain('<id>tag:lab.example,2024:labpal-status</id>');
    expect(xml).toContain('<id>tag:lab.example,2024:labpal-incident-7-resolved</id>');
    expect(xml).toContain('<id>tag:lab.example,2024:labpal-incident-8</id>');
    // The feed's updated time is its newest entry's, so it does not change on every request.
    expect(xml).toContain(`<updated>${new Date(now - 3000_000).toISOString()}</updated>\n<author>`);
    expect(xml).toContain('<title>Plex was down for 10m</title>');
    expect(xml).toContain('<subtitle>Incidents for Lab status</subtitle>');
  });
  it('escapes everything, including attribute values', async () => {
    const { statusAtom } = await import('@/lib/rss');
    const xml = statusAtom({ title: 'A & B', description: '"x"', link: 'https://h/status?a=1&b="2"', self: 'https://h/f', incidents: [inc({ monitorName: '<script>', note: 'a\u0002b' })], now });
    expect(xml).not.toContain('<script>');
    expect(xml).toContain('href="https://h/status?a=1&amp;b=&quot;2&quot;"');
    expect(xml).toContain('<subtitle>&quot;x&quot;</subtitle>');
    expect(xml).not.toContain('\u0002');
    const empty = statusAtom({ title: 'T', description: '', link: 'not a url', self: 's', incidents: [], now });
    expect(empty).toContain(`<updated>${new Date(now).toISOString()}</updated>`);
    expect(empty).toContain('<id>tag:labpal,2024:labpal-status</id>');
  });
});
