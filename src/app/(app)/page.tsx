import { RackView } from '@/components/rack/RackView';
import { getDb } from '@/server/db';
import { rackData } from '@/server/queries';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Rack' };

export default function RackPage() {
  return <RackView initial={rackData(getDb())} />;
}
