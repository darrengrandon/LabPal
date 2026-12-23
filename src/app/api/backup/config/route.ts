import { api } from '@/server/api';
import { getDb } from '@/server/db';
import { exportConfig } from '@/server/backup/config';
import { exportFileName } from '@/server/backup/tabular';

/** Configuration (no history) as a JSON download. Includes alert channel credentials. */
export const GET = api(async () =>
  new Response(`${JSON.stringify(exportConfig(getDb()), null, 2)}\n`, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="${exportFileName('config', 'json')}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  }),
);
