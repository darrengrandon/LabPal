import { ZodError, type ZodType } from 'zod';
import { fieldErrors } from '@/lib/schemas';
import { guardApi, json, readJson, sameOrigin } from './auth/guard';
import { errorStatus } from './files/ops';

export { json };

export class HttpError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) {
    super(message);
  }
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
      if (e instanceof HttpError) return json({ error: e.message, fields: e.fields }, e.status);
      if (e instanceof ZodError) return json({ error: 'Invalid input', fields: fieldErrors(e) }, 400);
      const { status, message } = errorStatus(e);
      if (status === 500) console.error('[labpal api]', e);
      return json({ error: status === 500 ? 'Internal error' : message }, status);
    }
  };
}

export async function body<T>(req: Request, schema: ZodType<T>): Promise<T> {
  const raw = await readJson(req);
  if (raw === undefined) throw new HttpError(400, 'Expected a JSON body');
  return schema.parse(raw);
}

export function intParam(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Invalid id');
  return n;
}

export type IdCtx = { params: Promise<{ id: string }> };

export async function readJsonOptional(req: Request): Promise<unknown> {
  const text = await req.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}
