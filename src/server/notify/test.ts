import 'server-only';
import { env } from '../env';
import { sendAlert, type ChannelLike, type SendResult } from './dispatch';
import { getDb } from '../db';
import { getSetting } from '../db/settings';

/** Test Alert. In demo mode nothing leaves the machine. */
export async function testChannel(ch: ChannelLike): Promise<SendResult & { simulated?: boolean }> {
  if (env().demo) return { ok: true, status: null, simulated: true };
  return sendAlert(ch, { kind: 'test', monitorName: 'Test', target: '', detail: '', time: Date.now() }, fetch, undefined, { allowLinkLocal: getSetting(getDb(), 'allowLinkLocal') });
}
