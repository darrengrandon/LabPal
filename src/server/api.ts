import 'server-only';
import { ZodError, type ZodType } from 'zod';
import { fieldErrors } from '@/lib/schemas';
import { guardApi, json, sameOrigin } from './auth/guard';
import { errorStatus } from './files/ops';

export { json };

export class HttpError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>, public headers?: Record<string, string>) {
    super(message);
  }
}

/** 429 with Retry-After for a client the limiter has locked out. */
export function tooMany(waitMs: number, what = 'attempts'): HttpError {
  const secs = Math.max(1, Math.ceil(waitMs / 1000));
  const when = secs < 90 ? `${secs} s` : `${Math.ceil(secs / 60)} min`;
  return new HttpError(429, `Too many ${what}. Try again in ${when}.`, undefined, { 'retry-after': String(secs) });
}

/** Wraps a route handler with the session guard (unless public) and uniform error JSON. */
export function api<C = unknown>(fn: (req: Request, ctx: C) => Promise<Response>, opts: { public?: boolean } = {}) {
  return async (req: Request, ctx: C): Promise<Response> => {
    if (opts.public) {
      if (!sameOrigin(req)) return json({ error: 'Cross-origin request refused' }, 403);
    } else {
      const denied = await guardApi(req);
      if (denied) return denied;
    }
    try {
      return await fn(req, ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, fields: e.fields }, e.status, e.headers);
      if (e instanceof ZodError) return json({ error: 'Invalid input', fields: fieldErrors(e) }, 400);
      const { status, message } = errorStatus(e);
      if (status === 500) console.error('[labpal api]', e);
      return json({ error: status === 500 ? 'Internal error' : message }, status);
    }
  };
}

/** Ceiling for ordinary JSON bodies; routes that take files pass their own. */
export const JSON_MAX_BYTES = 256 * 1024;

export function body<T>(req: Request, schema: ZodType<T>): Promise<T> {
  return bodyCapped(req, schema, JSON_MAX_BYTES);
}

/** A row id: a plain positive safe integer ("12"), nothing Number() would also accept ("1e3", "0x10", " 5"). */
export function intParam(v: string): number {
  const n = /^[1-9][0-9]{0,15}$/.test(v) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n)) throw new HttpError(400, 'Invalid id');
  return n;
}

export type IdCtx = { params: Promise<{ id: string }> };

export async function readJsonOptional(req: Request): Promise<unknown> {
  const text = await readTextCapped(req, JSON_MAX_BYTES);
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

/** Reads the body as text, refusing more than `max` bytes (checked while streaming). */
export async function readTextCapped(req: Request, max: number): Promise<string> {
  const declared = Number(req.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > max) throw new HttpError(413, 'Request body too large');
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new HttpError(413, 'Request body too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** JSON body with a size cap, validated by `schema`. */
export async function bodyCapped<T>(req: Request, schema: ZodType<T>, max: number): Promise<T> {
  const text = await readTextCapped(req, max);
  if (!text) throw new HttpError(400, 'Expected a JSON body');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
  return schema.parse(raw);
}
