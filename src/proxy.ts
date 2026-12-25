import { NextResponse, type NextRequest } from 'next/server';
import { pageCsp } from '@/lib/csp';

/** Gives every page render a fresh CSP nonce; Next applies it to its own inline scripts. */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
  const csp = pageCsp(nonce, process.env.NODE_ENV === 'development');
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('content-security-policy', csp);
  return res;
}

export const config = {
  matcher: [{ source: '/((?!api/|_next/static|_next/image|icon.svg|apple-icon.png|manifest.webmanifest|sw.js|fonts/).*)' }],
};
