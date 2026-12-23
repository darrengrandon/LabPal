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
