import { Suspense } from 'react';
import { MonitorsView } from '@/components/monitors/MonitorsView';
import { getDb } from '@/server/db';
import { listMonitors } from '@/server/queries';
import { monitorFormOptions } from '@/server/options';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Monitors' };

export default async function MonitorsPage() {
  const db = getDb();
  const opts = await monitorFormOptions(db);
  return (
    <Suspense>
      <MonitorsView initial={{ monitors: listMonitors(db), ...opts }} />
    </Suspense>
  );
}
