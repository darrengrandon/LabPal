'use client';
import { useEffect, useState } from 'react';
import { apiFetch } from '../client';
import { Notice } from '../ui';
import { IconBell } from '../icons';

function base64UrlToBytes(b64u: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64u.length % 4)) % 4);
  const raw = atob((b64u + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const buf = new ArrayBuffer(raw.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function bufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

type PushInfo = { publicKey: string; count: number; demo: boolean };

/** Settings panel for VAPID Web Push browser/phone pings. */
export function PushSection() {
  const [info, setInfo] = useState<PushInfo | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [supported, setSupported] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'warn' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    const ok = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!ok) {
      queueMicrotask(() => {
        if (live) setSupported(false);
      });
    } else {
      navigator.serviceWorker
        .getRegistration('/sw.js')
        .then((reg) => reg?.pushManager.getSubscription())
        .then((sub) => {
          if (live) setEnabled(Boolean(sub));
        })
        .catch(() => undefined);
    }
    apiFetch<PushInfo>('/api/push/subscribe')
      .then((r) => {
        if (live) setInfo(r);
      })
      .catch((e: Error) => {
        if (live) setMsg({ tone: 'error', text: e.message });
      });
    return () => {
      live = false;
    };
  }, []);

  async function toggle(next: boolean) {
    setMsg(null);
    if (!supported) {
      setMsg({ tone: 'warn', text: 'Push notifications require HTTPS (or localhost) and a browser with Service Worker support.' });
      return;
    }
    if (!info?.publicKey) {
      setMsg({ tone: 'error', text: 'VAPID public key is not ready yet.' });
      return;
    }
    setBusy(true);
    try {
      if (next) {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          setMsg({ tone: 'warn', text: 'Notification permission was denied by the browser.' });
          return;
        }
        const reg = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
        const existing = await reg.pushManager.getSubscription();
        const sub =
          existing ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: base64UrlToBytes(info.publicKey),
          }));
        const res = await apiFetch<{ ok: true; count: number }>('/api/push/subscribe', {
          method: 'POST',
          json: {
            endpoint: sub.endpoint,
            keys: {
              p256dh: bufferToBase64Url(sub.getKey('p256dh')),
              auth: bufferToBase64Url(sub.getKey('auth')),
            },
          },
        });
        setEnabled(true);
        setInfo((prev) => (prev ? { ...prev, count: res.count } : prev));
        setMsg({ tone: 'info', text: 'Browser/phone pings enabled for this device.' });
      } else {
        const reg = await navigator.serviceWorker.getRegistration('/sw.js');
        const sub = await reg?.pushManager.getSubscription();
        if (sub) {
          await apiFetch<{ ok: true; count: number }>('/api/push/unsubscribe', {
            method: 'POST',
            json: { endpoint: sub.endpoint },
          }).catch(() => undefined);
          await sub.unsubscribe().catch(() => undefined);
        }
        const refreshed = await apiFetch<PushInfo>('/api/push/subscribe').catch(() => null);
        if (refreshed) setInfo(refreshed);
        setEnabled(false);
        setMsg({ tone: 'info', text: 'Browser/phone pings disabled for this device.' });
      }
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setTesting(true);
    setMsg(null);
    try {
      const r = await apiFetch<{ simulated: boolean; sent: number; failed: number; count: number }>('/api/push/test', { method: 'POST' });
      if (r.simulated) {
        setMsg({ tone: 'info', text: 'Demo mode: test ping added to the notification inbox (external push simulated).' });
      } else if (r.count === 0) {
        setMsg({ tone: 'info', text: 'Test ping added to the inbox. Enable browser/phone pings to receive native notifications.' });
      } else {
        setMsg({ tone: r.failed > 0 ? 'warn' : 'info', text: `Test ping sent to ${r.sent} device${r.sent === 1 ? '' : 's'}${r.failed ? ` (${r.failed} failed)` : ''}.` });
      }
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    } finally {
      setTesting(false);
    }
  }

  return (
    <section className="panel" id="pings" aria-labelledby="pings-h">
      <div className="panel-head">
        <h2 id="pings-h">Browser and phone pings</h2>
        <span className="spacer" />
        {info ? <span className="xsmall muted num">{info.count} subscribed</span> : null}
      </div>
      <div className="panel-body stack">
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        <p className="small muted">
          Receive native push notifications when monitors go down or recover, or when a host stops reporting. Keys are auto-generated and stored locally in SQLite.
        </p>
        {!supported ? (
          <Notice tone="warn">Push API is unavailable in this browser context. Open LabPal over HTTPS or localhost on a supported browser to enable native pings.</Notice>
        ) : null}
        <label className="check">
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy || !supported || !info}
            onChange={(e) => void toggle(e.target.checked)}
          />
          Enable Browser/Phone Pings
        </label>
        <div className="row-wrap">
          <button type="button" className="btn" disabled={testing} onClick={() => void sendTest()}>
            <IconBell width={16} height={16} />
            {testing ? 'Sending…' : 'Send Test Ping'}
          </button>
        </div>
      </div>
    </section>
  );
}
