import 'server-only';
import { getDb } from './db';
import { getSetting } from './db/settings';
import { statusPageData } from './queries';
import { statusAtom, statusFeed } from '@/lib/rss';

/** The status page's incident feed (public monitors only, same window as /status). */
export function feedResponse(req: Request, format: 'rss' | 'atom'): Response {
  const db = getDb();
  const now = Date.now();
  const { incidents } = statusPageData(db, now);
  const link = new URL('/status', req.url).toString();
  const title = getSetting(db, 'statusTitle');
  const description = getSetting(db, 'statusDescription');
  const atom = format === 'atom';
  const xml = atom ? statusAtom({ title, description, link, self: new URL('/api/status/feed?format=atom', req.url).toString(), incidents, now }) : statusFeed({ title, description, link, incidents, now });
  return new Response(xml, {
    headers: { 'content-type': `${atom ? 'application/atom+xml' : 'application/rss+xml'}; charset=utf-8`, 'cache-control': 'public, max-age=60', 'x-content-type-options': 'nosniff' },
  });
}
