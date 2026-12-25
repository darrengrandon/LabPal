import { api, HttpError, json, type IdCtx } from '@/server/api';
import { uploads } from '@/server/runtime';
import { CHUNK_SIZE } from '@/server/files/uploads';

/** GET current received byte offset for resumable uploads. */
export const GET = api(async (_req, ctx: IdCtx) => {
  return json(await uploads().status((await ctx.params).id));
});

/** PUT raw chunk bytes at ?offset=N */
export const PUT = api(async (req, ctx: IdCtx) => {
  const id = (await ctx.params).id;
  const offset = Number(new URL(req.url).searchParams.get('offset'));
  if (!Number.isInteger(offset) || offset < 0) throw new HttpError(400, 'Invalid offset');
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > CHUNK_SIZE) throw new HttpError(413, 'Chunk too large');
  const data = new Uint8Array(await req.arrayBuffer());
  return json(await uploads().write(id, offset, data));
});

export const DELETE = api(async (_req, ctx: IdCtx) => {
  await uploads().cancel((await ctx.params).id);
  return json({ ok: true });
});
