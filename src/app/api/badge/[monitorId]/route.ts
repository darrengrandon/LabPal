import { and, eq } from 'drizzle-orm';
import { getDb } from '@/server/db';
import { monitors } from '@/server/db/schema';
import { countsSince } from '@/server/queries';
import { DAY, uptimePercent } from '@/server/monitor/uptime';
import { badgeSvg, uptimeTone, type BadgeTone } from '@/lib/badge';
import { pct } from '@/lib/format';

/**
 * Public SVG badge for one public monitor: `?style=uptime` (default, 30 days) or `?style=status`.
 * Unknown and private monitors get the same 404, so ids cannot be probed. Embeddable anywhere
 * (no Origin check: it is a read-only image); served with a no-script CSP.
 */

const HEADERS = {
  'content-type': 'image/svg+xml; charset=utf-8',
  'cache-control': 'public, max-age=60',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
};

const STATUS: Record<string, [string, BadgeTone]> = { up: ['up', 'up'], down: ['down', 'down'], pending: ['degraded', 'degraded'], maintenance: ['maintenance', 'maintenance'] };

export async function GET(req: Request, ctx: { params: Promise<{ monitorId: string }> }) {
  const { monitorId } = await ctx.params;
  const id = /^[1-9][0-9]{0,9}$/.test(monitorId) ? Number(monitorId) : null;
  const db = getDb();
  const m = id === null ? undefined : db.select({ id: monitors.id, name: monitors.name, status: monitors.status }).from(monitors).where(and(eq(monitors.id, id), eq(monitors.isPublic, true), eq(monitors.enabled, true))).get();
  if (!m) return new Response(badgeSvg('monitor', 'not found', 'none'), { status: 404, headers: { ...HEADERS, 'cache-control': 'no-store' } });
  const style = new URL(req.url).searchParams.get('style');
  if (style === 'status') {
    const [text, tone] = STATUS[m.status] ?? ['unknown', 'none'];
    return new Response(badgeSvg(m.name, text, tone), { headers: HEADERS });
  }
  const up = uptimePercent(countsSince(db, Date.now() - 30 * DAY, [m.id]).get(m.id) ?? {});
  return new Response(badgeSvg(m.name, up === null ? 'no data' : `${pct(up, 2)}%`, uptimeTone(up)), { headers: HEADERS });
}
