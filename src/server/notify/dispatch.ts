import 'server-only';
import { assertAllowedHost, type Egress } from '../net/egress';
import { channelConfigs, type ChannelType } from '@/lib/schemas';

export type AlertKind = 'down' | 'up' | 'test';
export type AlertMessage = {
  kind: AlertKind;
  monitorName: string;
  target: string;
  detail: string;
  time: number;
  /** A repeat while the monitor stays down (re-notification interval). */
  reminder?: boolean;
  /** Sent after quiet hours ended; the state changed while alerts were held. */
  held?: boolean;
};

export type ChannelLike = { type: ChannelType; config: unknown; name: string };

export function alertText(m: AlertMessage): { title: string; body: string } {
  const label = m.kind === 'down' ? 'DOWN' : m.kind === 'up' ? 'UP' : 'TEST';
  const still = m.kind === 'down' && m.reminder;
  const title = m.kind === 'test' ? 'LabPal test alert' : `[${still ? 'STILL DOWN' : label}] ${m.monitorName}`;
  const when = new Date(m.time).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const body =
    m.kind === 'test'
      ? `This is a test alert from LabPal. Channel is configured correctly. ${when}`
      : `${m.monitorName} is ${still ? 'still ' : ''}${label}. ${m.target ? `Target: ${m.target}. ` : ''}${m.detail ? `${m.detail}. ` : ''}${m.held ? 'Held during quiet hours. ' : ''}${when}`;
  return { title, body };
}

/** Pure: builds the HTTP request for a channel. Throws if the stored config is invalid. */
export function buildRequest(ch: ChannelLike, m: AlertMessage): { url: string; init: RequestInit } {
  const { title, body } = alertText(m);
  const json = (url: string, payload: unknown, headers: Record<string, string> = {}) => ({
    url,
    init: { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(payload) },
  });
  switch (ch.type) {
    case 'discord': {
      const c = channelConfigs.discord.parse(ch.config);
      return json(c.webhookUrl, { username: 'LabPal', content: `**${title}**\n${body}` });
    }
    case 'slack': {
      const c = channelConfigs.slack.parse(ch.config);
      return json(c.webhookUrl, { text: `*${title}*\n${body}` });
    }
    case 'telegram': {
      const c = channelConfigs.telegram.parse(ch.config);
      return json(`https://api.telegram.org/bot${c.botToken}/sendMessage`, {
        chat_id: c.chatId,
        text: `${title}\n${body}`,
        disable_web_page_preview: true,
      });
    }
    case 'ntfy': {
      const c = channelConfigs.ntfy.parse(ch.config);
      const headers: Record<string, string> = {
        Title: title,
        Priority: m.kind === 'down' ? 'high' : 'default',
        Tags: m.kind === 'down' ? 'red_circle' : m.kind === 'up' ? 'green_circle' : 'test_tube',
      };
      if (c.token) headers.Authorization = `Bearer ${c.token}`;
      return { url: `${c.serverUrl.replace(/\/+$/, '')}/${encodeURIComponent(c.topic)}`, init: { method: 'POST', headers, body } };
    }
    case 'webhook': {
      const c = channelConfigs.webhook.parse(ch.config);
      return json(c.url, {
        event: m.kind,
        monitor: m.monitorName,
        target: m.target,
        detail: m.detail,
        time: new Date(m.time).toISOString(),
        title,
        text: body,
        ...(m.reminder ? { reminder: true } : {}),
        ...(m.held ? { held: true } : {}),
      });
    }
  }
}

export type SendResult = { ok: boolean; status: number | null; error?: string };

export async function sendAlert(ch: ChannelLike, m: AlertMessage, fetchImpl: typeof fetch = fetch, timeoutMs = 10_000, egress: Egress = { allowLinkLocal: false }): Promise<SendResult> {
  try {
    const { url, init } = buildRequest(ch, m);
    await assertAllowedHost(new URL(url).hostname, egress.allowLinkLocal);
    // Alert endpoints do not redirect; following one could lead anywhere.
    const res = await fetchImpl(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { ok: false, status: res.status, error: `HTTP ${res.status}` };
    return { ok: true, status: res.status };
  } catch (e) {
    return { ok: false, status: null, error: (e as Error).message || 'Send failed' };
  }
}

/** Removes secrets before a channel config is sent to the browser. */
export function redactConfig(type: ChannelType, config: Record<string, unknown>): Record<string, unknown> {
  const out = { ...config };
  const mask = (v: unknown) => (typeof v === 'string' && v.length > 8 ? `${v.slice(0, 4)}…${v.slice(-4)}` : '••••');
  if (type === 'telegram' && out.botToken) out.botToken = mask(out.botToken);
  if (type === 'ntfy' && out.token) out.token = mask(out.token);
  if ((type === 'discord' || type === 'slack') && typeof out.webhookUrl === 'string') {
    out.webhookUrl = out.webhookUrl.replace(/(\/[^/]{4})[^/]+$/, '$1…');
  }
  return out;
}
