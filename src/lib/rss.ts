import { duration } from './format';

/** RSS 2.0 for the public status page's incidents. Pure; every text node is escaped. */

export type FeedIncident = { id: number; monitorName: string; startedAt: number; resolvedAt: number | null; note: string };

const esc = (s: string) =>
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

export function incidentTitle(i: FeedIncident): string {
  return i.resolvedAt ? `${i.monitorName} was down for ${duration((i.resolvedAt - i.startedAt) / 1000)}` : `${i.monitorName} is down`;
}

export function statusFeed({ title, description, link, incidents, now }: { title: string; description: string; link: string; incidents: FeedIncident[]; now: number }): string {
  const items = incidents.map((i) => {
    const text = [i.resolvedAt ? `Resolved ${new Date(i.resolvedAt).toUTCString()}.` : 'Ongoing.', i.note].filter(Boolean).join(' ');
    return [
      '<item>',
      `<title>${esc(incidentTitle(i))}</title>`,
      `<link>${esc(link)}</link>`,
      // Resolving an incident changes the item, so the guid changes with it.
      `<guid isPermaLink="false">labpal-incident-${i.id}${i.resolvedAt ? '-resolved' : ''}</guid>`,
      `<pubDate>${new Date(i.resolvedAt ?? i.startedAt).toUTCString()}</pubDate>`,
      `<description>${esc(text)}</description>`,
      '</item>',
    ].join('');
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0"><channel>',
    `<title>${esc(title)}</title>`,
    `<link>${esc(link)}</link>`,
    `<description>${esc(description || `Incidents for ${title}`)}</description>`,
    `<lastBuildDate>${new Date(now).toUTCString()}</lastBuildDate>`,
    '<ttl>5</ttl>',
    ...items,
    '</channel></rss>',
  ].join('\n');
}
