import { Suspense } from 'react';
import { LogsView } from '@/components/logs/LogsView';
import { Skeleton } from '@/components/ui';

export const metadata = { title: 'Logs' };

export default function LogsPage() {
  return (
    <Suspense fallback={<div className="page"><Skeleton rows={6} /></div>}>
      <LogsView />
    </Suspense>
  );
}
