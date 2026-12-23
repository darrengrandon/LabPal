import { Suspense } from 'react';
import { FilesView } from '@/components/files/FilesView';
import { Skeleton } from '@/components/ui';

export const metadata = { title: 'Files' };

export default function FilesPage() {
  return (
    <Suspense fallback={<div className="page"><Skeleton rows={6} /></div>}>
      <FilesView />
    </Suspense>
  );
}
