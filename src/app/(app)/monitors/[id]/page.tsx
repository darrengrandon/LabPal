import { notFound } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { MonitorDetailView } from '@/components/monitors/MonitorDetail';
import { getDb } from '@/server/db';
import { monitors } from '@/server/db/schema';
import { monitorDetail } from '@/server/queries';
import { monitorFormOptions } from '@/server/options';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const row = Number.isInteger(id) && id > 0 ? getDb().select({ name: monitors.name }).from(monitors).where(eq(monitors.id, id)).get() : undefined;
  return { title: row?.name ?? 'Not found' };
}

export default async function MonitorPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const db = getDb();
  const detail = monitorDetail(db, id);
  if (!detail) notFound();
  return <MonitorDetailView id={id} initial={detail} options={await monitorFormOptions(db)} />;
}
