import { z } from 'zod';
import { api } from '@/server/api';
import { getDb } from '@/server/db';
import { EXPORT_KINDS, exportFileName, exportTable, toCsv } from '@/server/backup/tabular';

const params = z.object({ kind: z.enum(EXPORT_KINDS) });
const query = z.object({ format: z.enum(['csv', 'json']).default('csv') });

/** Monitors, incidents or events as CSV (spreadsheet-safe) or JSON. */
export const GET = api(async (req, ctx: { params: Promise<{ kind: string }> }) => {
  const { kind } = params.parse(await ctx.params);
  const { format } = query.parse(Object.fromEntries(new URL(req.url).searchParams));
  const { columns, rows } = exportTable(getDb(), kind);
  const body = format === 'csv' ? toCsv(columns, rows) : `${JSON.stringify(rows, null, 2)}\n`;
  return new Response(body, {
    headers: {
      'content-type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="${exportFileName(kind, format)}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
});
