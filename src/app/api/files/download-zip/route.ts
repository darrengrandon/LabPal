import { z } from 'zod';
import { api, body } from '@/server/api';
import { resolveDestination } from '@/server/files/destinations';
import { collectZipEntries, streamZip } from '@/server/files/zip';

const zipSchema = z.object({
  root: z.string().max(64).default('default'),
  paths: z.array(z.string().min(1).max(4096)).min(1).max(500),
  name: z.string().trim().max(120).optional(),
});

function cleanZipName(raw: string | undefined, fallback: string): string {
  const base = (raw || fallback).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'labpal-files';
  return base.toLowerCase().endsWith('.zip') ? base : `${base}.zip`;
}

export const POST = api(async (req) => {
  const input = await body(req, zipSchema);
  const { absRoot } = resolveDestination(input.root);
  const entries = await collectZipEntries(absRoot, input.paths);
  const fallback = input.paths.length === 1 ? (input.paths[0]!.split('/').pop() || 'labpal-files') : 'labpal-files';
  const filename = cleanZipName(input.name, fallback);
  const stream = streamZip(absRoot, entries);
  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${filename}"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  });
});
