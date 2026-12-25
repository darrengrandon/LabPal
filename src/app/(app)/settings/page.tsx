import { SettingsView } from '@/components/settings/SettingsView';
import { getDb } from '@/server/db';
import { rackData } from '@/server/queries';
import { settingsData } from '@/server/settings-data';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings' };

export default function SettingsPage() {
  const db = getDb();
  return <SettingsView initialSettings={settingsData(db)} initialHosts={rackData(db)} />;
}
