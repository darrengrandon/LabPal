import { feedResponse } from '@/server/feed';

export const dynamic = 'force-dynamic';

/** RSS feed of the public status page's incidents (same as `/api/status/feed`). */
export async function GET(req: Request) {
  return feedResponse(req, 'rss');
}
