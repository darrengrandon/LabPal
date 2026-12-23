import { describe, expect, it, vi } from 'vitest';
import { buildRequest, redactConfig, sendAlert, type AlertMessage } from '@/server/notify/dispatch';

const msg: AlertMessage = { kind: 'down', monitorName: 'Jellyfin', target: 'https://jf.lan', detail: 'HTTP 502', time: Date.UTC(2026, 0, 2, 3, 4, 5) };

describe('webhook dispatch', () => {
  it('discord', () => {
    const r = buildRequest({ type: 'discord', name: 'd', config: { webhookUrl: 'https://discord.com/api/webhooks/1/abc' } }, msg);
    expect(r.url).toBe('https://discord.com/api/webhooks/1/abc');
    const body = JSON.parse(String(r.init.body));
    expect(body.content).toContain('[DOWN] Jellyfin');
    expect(body.content).toContain('HTTP 502');
  });

  it('slack', () => {
    const r = buildRequest({ type: 'slack', name: 's', config: { webhookUrl: 'https://hooks.slack.com/services/T/B/X' } }, msg);
    expect(JSON.parse(String(r.init.body)).text).toMatch(/^\*\[DOWN\] Jellyfin\*/);
  });

  it('telegram', () => {
    const r = buildRequest({ type: 'telegram', name: 't', config: { botToken: '123:ABC', chatId: '-100200' } }, msg);
    expect(r.url).toBe('https://api.telegram.org/bot123:ABC/sendMessage');
    expect(JSON.parse(String(r.init.body))).toMatchObject({ chat_id: '-100200' });
  });

  it('ntfy uses headers and plain body', () => {
    const r = buildRequest({ type: 'ntfy', name: 'n', config: { serverUrl: 'https://ntfy.example/', topic: 'lab', token: 'tk' } }, msg);
    expect(r.url).toBe('https://ntfy.example/lab');
    const h = r.init.headers as Record<string, string>;
    expect(h.Title).toBe('[DOWN] Jellyfin');
    expect(h.Priority).toBe('high');
    expect(h.Authorization).toBe('Bearer tk');
    expect(String(r.init.body)).toContain('Jellyfin is DOWN');
  });

  it('generic webhook sends structured JSON', () => {
    const r = buildRequest({ type: 'webhook', name: 'w', config: { url: 'https://example.com/hook' } }, { ...msg, kind: 'up' });
    expect(JSON.parse(String(r.init.body))).toMatchObject({ event: 'up', monitor: 'Jellyfin', time: '2026-01-02T03:04:05.000Z' });
  });

  it('test alert text', () => {
    const r = buildRequest({ type: 'slack', name: 's', config: { webhookUrl: 'https://hooks.slack.com/x' } }, { ...msg, kind: 'test' });
    expect(String(r.init.body)).toContain('LabPal test alert');
  });

  it('sendAlert posts with the mocked fetch and reports status', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    const r = await sendAlert({ type: 'discord', name: 'd', config: { webhookUrl: 'https://discord.com/api/webhooks/1/a' } }, msg, fetchMock as unknown as typeof fetch);
    expect(r).toEqual({ ok: true, status: 204 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0] as unknown[])[1]).toMatchObject({ method: 'POST' });
  });

  it('sendAlert surfaces HTTP and network failures', async () => {
    const bad = vi.fn(async () => new Response('no', { status: 404 }));
    expect(await sendAlert({ type: 'slack', name: 's', config: { webhookUrl: 'https://hooks.slack.com/x' } }, msg, bad as unknown as typeof fetch)).toMatchObject({ ok: false, status: 404 });
    const boom = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    expect(await sendAlert({ type: 'slack', name: 's', config: { webhookUrl: 'https://hooks.slack.com/x' } }, msg, boom as unknown as typeof fetch)).toMatchObject({ ok: false, error: 'ECONNREFUSED' });
  });

  it('invalid stored config fails safely', async () => {
    const f = vi.fn();
    const r = await sendAlert({ type: 'telegram', name: 't', config: { botToken: 'nope' } }, msg, f as unknown as typeof fetch);
    expect(r.ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it('redacts secrets', () => {
    expect(redactConfig('telegram', { botToken: '123456:ABCDEFGHIJ', chatId: '1' }).botToken).toBe('1234…GHIJ');
    expect(String(redactConfig('discord', { webhookUrl: 'https://discord.com/api/webhooks/1/secretsecret' }).webhookUrl)).not.toContain('secretsecret');
  });
});
