import { redirect } from 'next/navigation';
import { Shell } from '@/components/Shell';
import { isAuthed, isSetupComplete } from '@/server/auth/guard';
import { env } from '@/server/env';
import { AgentPanel } from '@/components/AgentPanel';
import { agentState } from '@/server/agent';
import { getDb } from '@/server/db';
import { inboxSummary } from '@/server/notify/inbox';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const e = env();
  if (e.agent) return <AgentPanel state={agentState()} interval={e.agentInterval} />;
  if (!isSetupComplete()) redirect('/setup');
  if (!(await isAuthed())) redirect('/login');
  return <Shell demo={e.demo} initialInbox={inboxSummary(getDb())}>{children}</Shell>;
}
