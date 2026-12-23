import { z } from 'zod';
import { api, type IdCtx } from '@/server/api';
import { getDocker } from '@/server/docker';

/** Live container logs as Server-Sent Events. */
export const GET = api(async (req, ctx: IdCtx) => {
  const id = z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/).parse((await ctx.params).id);
  const tail = z.coerce.number().int().min(0).max(2000).catch(200).parse(new URL(req.url).searchParams.get('tail') ?? 200);
  const enc = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener('abort', () => abort.abort(), { once: true });
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        if (abort.signal.aborted) return;
        try {
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          abort.abort();
        }
      };
      const ping = setInterval(() => send('ping', Date.now()), 15_000);
      getDocker()
        .logs(id, tail, (line, s) => send('line', { line, s }), abort.signal)
        .then(() => send('end', null))
        .catch((e) => send('error', (e as Error).message))
        .finally(() => {
          clearInterval(ping);
          try {
            controller.close();
          } catch {}
        });
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' } });
});
