import { getDb } from '@/server/db';
import { getSetting } from '@/server/db/settings';
import { statusPageData } from '@/server/queries';
import { statusFeed } from '@/lib/rss';

export const dynamic = 'force-dynamic';

/** RSS feed of the public status page's incidents: the same monitors and window as the page. */
export async function GET(req: Request) {
  const db = getDb();
  const now = Date.now();
  const { incidents } = statusPageData(db, now);
  const link = new URL('/status', req.url).toString();
  const xml = statusFeed({ title: getSetting(db, 'statusTitle'), description: getSetting(db, 'statusDescription'), link, incidents, now });
  return new Response(xml, { headers: { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=60', 'x-content-type-options': 'nosniff' } });
}
