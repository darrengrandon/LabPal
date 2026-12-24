'use client';
import type { HostView, RackView } from '@/lib/types';
import { usePoll } from '../client';
import { Notice, Skeleton } from '../ui';
import { AgentSection } from './AgentSection';
import { BackupSection } from './BackupSection';
import { GeneralSection } from './GeneralSection';
import { HostsSection } from './HostsSection';
import { PasswordSection } from './PasswordSection';
import { PowerSection } from './PowerSection';
import { QuietSection } from './QuietSection';
import { SelfCheckSection } from './SelfCheckSection';
import type { Settings } from './types';

export function SettingsView() {
  const s = usePoll<Settings>('/api/settings', 60_000);
  const h = usePoll<{ hosts: HostView[]; racks: RackView[] }>('/api/hosts', 15_000);
  return (
    <div className="page" style={{ maxWidth: 960 }}>
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      {s.error ? <Notice tone="error">{s.error}</Notice> : null}
      <HostsSection data={h.data} loading={h.loading} refresh={h.refresh} />
      {s.data ? (
        <>
          <GeneralSection s={s.data} refresh={s.refresh} />
          <QuietSection s={s.data} refresh={s.refresh} />
          <PowerSection s={s.data} refresh={s.refresh} />
          <BackupSection demo={s.data.demo} />
          <AgentSection s={s.data} refresh={s.refresh} />
          <SelfCheckSection s={s.data} refresh={s.refresh} />
          {!s.data.demo ? <PasswordSection /> : null}
        </>
      ) : (
        <div className="panel panel-body"><Skeleton rows={6} /></div>
      )}
    </div>
  );
}
