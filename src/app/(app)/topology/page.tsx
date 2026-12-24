import { TopologyView } from '@/components/topology/TopologyView';
import { getDb } from '@/server/db';
import { topologyData } from '@/server/topology';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Network' };

export default async function TopologyPage() {
  return <TopologyView initial={await topologyData(getDb())} />;
}
