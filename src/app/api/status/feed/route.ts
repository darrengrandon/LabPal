import { feedResponse } from '@/server/feed';

export const dynamic = 'force-dynamic';

/** Public incident feed: RSS 2.0 by default, Atom 1.0 with `?format=atom` (`/status/rss.xml` is the RSS alias). */
export async function GET(req: Request) {
  return feedResponse(req, new URL(req.url).searchParams.get('format') === 'atom' ? 'atom' : 'rss');
}
