import 'server-only';
/**
 * Same-origin check for state-changing requests (defence in depth on top of SameSite=Lax).
 * Browsers send `Sec-Fetch-Site` on every request and `Origin` on every non-GET fetch; clients
 * that send neither (agents, curl) carry no ambient cookies worth forging and pass.
 */
export function sameOrigin(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD') return true;
  const site = req.headers.get('sec-fetch-site');
  if (site === 'cross-site' || site === 'same-site') return false;
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
