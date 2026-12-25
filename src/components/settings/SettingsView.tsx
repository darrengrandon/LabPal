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
import { PushSection } from './PushSection';
import { QuietSection } from './QuietSection';
import { SelfCheckSection } from './SelfCheckSection';
import type { Settings } from './types';

export function SettingsView({
  initialSettings,
  initialHosts,
}: {
  initialSettings?: Settings;
  initialHosts?: { hosts: HostView[]; racks: RackView[]; now?: number };
} = {}) {
  const s = usePoll<Settings>('/api/settings', 60_000, initialSettings);
  const h = usePoll<{ hosts: HostView[]; racks: RackView[]; now?: number }>('/api/hosts', 15_000, initialHosts);
  return (
    <div className="page">
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      {s.error ? <Notice tone="error">{s.error}</Notice> : null}
      {/* Two columns on wide screens: devices and their data on the left, the install on the right. */}
      <div className="settings-cols">
        <div className="settings-col">
          <HostsSection data={h.data} loading={h.loading} refresh={h.refresh} serverNow={initialHosts?.now} />
          {s.data ? (
            <>
              <PowerSection s={s.data} refresh={s.refresh} />
              <BackupSection demo={s.data.demo} />
            </>
          ) : null}
        </div>
        <div className="settings-col">
          {s.data ? (
            <>
              <GeneralSection s={s.data} refresh={s.refresh} />
              <PushSection />
              <QuietSection s={s.data} refresh={s.refresh} serverNow={initialHosts?.now} />
              <AgentSection s={s.data} refresh={s.refresh} />
              <SelfCheckSection s={s.data} refresh={s.refresh} />
              {!s.data.demo ? <PasswordSection /> : null}
            </>
          ) : (
            <div className="panel panel-body"><Skeleton rows={6} /></div>
          )}
        </div>
      </div>
    </div>
  );
}
