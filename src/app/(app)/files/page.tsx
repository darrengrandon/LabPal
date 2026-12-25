import { Suspense } from 'react';
import { FilesView } from '@/components/files/FilesView';
import { Skeleton } from '@/components/ui';
import { errorStatus, listDir } from '@/server/files/ops';
import { listDestinations, resolveDestination } from '@/server/files/destinations';
import { cleanRel } from '@/server/files/jail';
import type { FileEntry } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Files' };

export default async function FilesPage({ searchParams }: { searchParams: Promise<{ path?: string; root?: string }> }) {
  const sp = await searchParams;
  const rawPath = sp.path ?? '';
  const rawRoot = sp.root?.trim() || 'default';
  const destinations = listDestinations();
  let initial: { root: string; path: string; entries: FileEntry[]; error: string | null };
  try {
    const { dest, absRoot } = resolveDestination(rawRoot);
    const clean = cleanRel(rawPath);
    initial = { root: dest.id, path: clean, entries: await listDir(absRoot, rawPath), error: null };
  } catch (e) {
    initial = { root: rawRoot, path: rawPath, entries: [], error: errorStatus(e).message };
  }
  return (
    <Suspense fallback={<div className="page"><Skeleton rows={6} /></div>}>
      <FilesView initial={initial} initialDestinations={destinations} />
    </Suspense>
  );
}
