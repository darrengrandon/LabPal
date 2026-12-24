import { notFound } from 'next/navigation';
import { MonitorDetailView } from '@/components/monitors/MonitorDetail';
import { getDb } from '@/server/db';
import { monitorDetail } from '@/server/queries';
import { monitorFormOptions } from '@/server/options';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const d = Number.isInteger(id) && id > 0 ? monitorDetail(getDb(), id) : null;
  return { title: d?.monitor.name ?? 'Not found' };
}

export default async function MonitorPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const db = getDb();
  const detail = monitorDetail(db, id);
  if (!detail) notFound();
  return <MonitorDetailView id={id} initial={detail} options={await monitorFormOptions(db)} />;
}
