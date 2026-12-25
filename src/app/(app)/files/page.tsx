import { Suspense } from 'react';
import { FilesView } from '@/components/files/FilesView';
import { Skeleton } from '@/components/ui';
import { errorStatus, listDir } from '@/server/files/ops';
import { storageRoot } from '@/server/files/root';
import { cleanRel } from '@/server/files/jail';
import type { FileEntry } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Files' };

export default async function FilesPage({ searchParams }: { searchParams: Promise<{ path?: string }> }) {
  const rawPath = (await searchParams).path ?? '';
  let initial: { path: string; entries: FileEntry[]; error: string | null };
  try {
    const clean = cleanRel(rawPath);
    initial = { path: clean, entries: await listDir(storageRoot(), rawPath), error: null };
  } catch (e) {
    initial = { path: rawPath, entries: [], error: errorStatus(e).message };
  }
  return (
    <Suspense fallback={<div className="page"><Skeleton rows={6} /></div>}>
      <FilesView initial={initial} />
    </Suspense>
  );
}
