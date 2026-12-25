import { Suspense } from 'react';
import { LogsView } from '@/components/logs/LogsView';
import { Skeleton } from '@/components/ui';
import { getDb } from '@/server/db';
import { listNotifications } from '@/server/notify/log';
import { listEvents, listIncidents } from '@/server/queries';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Logs' };

export default async function LogsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tab = (await searchParams).tab;
  const db = getDb();
  const initialEvents = tab === 'incidents' || tab === 'notifications' ? undefined : listEvents(db, { limit: 100 });
  const initialIncidents = tab === 'incidents' ? listIncidents(db, { limit: 100 }) : undefined;
  const initialNotifications = tab === 'notifications' ? listNotifications(db, { limit: 50 }) : undefined;
  return (
    <Suspense fallback={<div className="page"><Skeleton rows={6} /></div>}>
      <LogsView
        initialEvents={initialEvents ? { events: initialEvents.items, next: initialEvents.next } : undefined}
        initialIncidents={initialIncidents ? { incidents: initialIncidents.items, next: initialIncidents.next } : undefined}
        initialNotifications={initialNotifications ? { notifications: initialNotifications.items, next: initialNotifications.next } : undefined}
      />
    </Suspense>
  );
}
