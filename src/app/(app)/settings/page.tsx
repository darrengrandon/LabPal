import { SettingsView } from '@/components/settings/SettingsView';
import { getDb } from '@/server/db';
import { listHosts, listRacks } from '@/server/queries';
import { settingsData } from '@/server/settings-data';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings' };

export default function SettingsPage() {
  const db = getDb();
  return <SettingsView initialSettings={settingsData(db)} initialHosts={{ hosts: listHosts(db), racks: listRacks(db) }} />;
}
