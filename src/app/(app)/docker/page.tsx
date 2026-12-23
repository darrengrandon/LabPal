import { Suspense } from 'react';
import { DockerView } from '@/components/docker/DockerView';
import { Skeleton } from '@/components/ui';

export const metadata = { title: 'Docker' };

export default function DockerPage() {
  return (
    <Suspense fallback={<div className="page"><Skeleton rows={6} /></div>}>
      <DockerView />
    </Suspense>
  );
}
