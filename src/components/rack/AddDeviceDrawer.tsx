'use client';
import { useEffect, useRef, useState } from 'react';
import { formatPairCode } from '@/lib/pair-code';
import { archetypeInfo } from '@/lib/types';
import type { DiscoveredDevice } from '@/server/discovery/scan';
import { apiFetch, useCopy, useNow } from '../client';
import { QrCode } from '../pair/QrCode';
import { Empty, Notice, Skeleton, StatusLabel } from '../ui';
import { IconBack, IconClose, IconCopy, IconPlus, IconRefresh } from '../icons';

type PairSession = { id: string; token: string; code: string; expiresAt: number; label: string; serverUrl?: string };
type PairStatus = {
  id: string;
  status: 'waiting' | 'connected' | 'expired';
  expiresAt: number;
  hostId: string | null;
  host: { id: string; name: string; model: string; archetype: string; ip: string } | null;
};

function PairCountdown({ expiresAt }: { expiresAt: number }) {
  const now = useNow(1000, expiresAt - 600_000);
  const remSec = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const mm = Math.floor(remSec / 60);
  const ss = String(remSec % 60).padStart(2, '0');
  return <span className="xsmall muted num">{remSec > 0 ? `Expires in ${mm}:${ss}` : 'Expired'}</span>;
}

function buildMonitorPayload(d: DiscoveredDevice) {
  const hasHttps = d.ports.includes(443);
  const hasHttp = d.ports.includes(80);
  const name = d.hostname || d.ip;
  if (hasHttps || hasHttp) {
    return {
      name,
      type: 'http',
      config: {
        url: `${hasHttps ? 'https' : 'http'}://${d.ip}`,
        method: 'GET',
        expectedStatus: '200-399',
        ignoreTls: hasHttps,
        sslExpiryDays: hasHttps ? 14 : 0,
      },
    };
  }
  return { name, type: 'ping', config: { host: d.ip } };
}

function isLocalhostOrigin(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '::1';
  } catch {
    return false;
  }
}

function DiscoveredList({
  devices,
  scanErr,
  pairingBusy,
  monitored,
  monitorBusy,
  onRescan,
  onPair,
  onAddMonitor,
}: {
  devices: DiscoveredDevice[] | null;
  scanErr: string | null;
  pairingBusy: string | null;
  monitored: Record<string, boolean>;
  monitorBusy: string | null;
  onRescan: () => void;
  onPair: (label: string, targetIp?: string) => void;
  onAddMonitor: (d: DiscoveredDevice) => void;
}) {
  return (
    <>
      <div className="row-wrap">
        <p className="small muted grow">Active devices on your local network. Computers pair once for exact hardware specs.</p>
        <button type="button" className="btn btn-ghost" onClick={onRescan} disabled={devices === null}>
          <IconRefresh width={16} height={16} />
          Refresh
        </button>
      </div>
      {scanErr ? <Notice tone="error">{scanErr}</Notice> : null}
      {devices === null ? (
        <Skeleton rows={3} />
      ) : devices.length === 0 ? (
        <Empty title="No new devices found">
          Make sure the device has responded on your LAN recently, or pair any machine directly below.
        </Empty>
      ) : (
        <ul className="list panel" aria-label="Discovered devices">
          {devices.map((d) => (
            <li key={d.ip} className="list-row" style={{ cursor: 'default' }}>
              <div className="stack-sm gap-0 min-0 grow">
                <span className="truncate w-medium">{d.hostname || d.ip}</span>
                <span className="xsmall muted mono truncate">
                  {d.ip} · {d.mac} · {d.hint}
                </span>
              </div>
              {d.kind === 'computer' ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={pairingBusy !== null}
                  onClick={() => onPair(d.hostname || d.ip, d.ip)}
                >
                  Add
                </button>
              ) : monitored[d.ip] ? (
                <StatusLabel s="up" label="Monitor added" />
              ) : (
                <button
                  type="button"
                  className="btn"
                  disabled={monitorBusy === d.ip}
                  onClick={() => onAddMonitor(d)}
                >
                  Add as monitor
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div>
        <button type="button" className="btn" disabled={pairingBusy !== null} onClick={() => onPair('')}>
          <IconPlus width={16} height={16} />
          Pair another machine
        </button>
      </div>
    </>
  );
}

function PairPanel({
  pair,
  pairStatus,
  osTab,
  copied,
  onOsTab,
  onCopy,
  onRestart,
  onViewHost,
}: {
  pair: PairSession;
  pairStatus: PairStatus | null;
  osTab: 'posix' | 'windows';
  copied: string | null;
  onOsTab: (tab: 'posix' | 'windows') => void;
  onCopy: (text: string) => void;
  onRestart: () => void;
  onViewHost: (id?: string) => void;
}) {
  const fallbackOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://labpal.lan:3000';
  const origin = pair.serverUrl || fallbackOrigin;
  const joinUrl = `${origin}/join/${pair.code}`;
  const command =
    osTab === 'windows'
      ? `irm '${origin}/p/${pair.code}?os=windows' | iex`
      : `curl -sL ${origin}/p/${pair.code} | sh`;

  return (
    <div className="stack">
      <div className="stack-sm gap-1">
        <span className="small w-medium">{pair.label}</span>
        <p className="small muted">Scan the QR code to link a phone or tablet with zero SSH, or run the short command on a computer.</p>
      </div>

      <section className="panel panel-body pair-qr-row" aria-label="QR pairing code">
        <QrCode value={joinUrl} label={`QR code to link ${pair.label}`} size={132} />
        <div className="stack-sm gap-1 min-0 grow">
          <span className="label">Temporary code</span>
          <span className="pair-code" aria-label="Pairing code">{formatPairCode(pair.code)}</span>
          <PairCountdown expiresAt={pair.expiresAt} />
          <p className="xsmall muted">Scan to link a phone or tablet, or open /join</p>
          {isLocalhostOrigin(origin) ? (
            <p className="xsmall muted">Opened on localhost — open LabPal via your LAN or Tailscale URL so other devices can reach it.</p>
          ) : null}
        </div>
      </section>

      <div className="seg" role="group" aria-label="Target operating system">
        <button type="button" aria-pressed={osTab === 'posix'} onClick={() => onOsTab('posix')}>
          Linux / macOS
        </button>
        <button type="button" aria-pressed={osTab === 'windows'} onClick={() => onOsTab('windows')}>
          Windows (PowerShell)
        </button>
      </div>

      <pre className="log-view" style={{ height: 'auto', border: 'var(--hair)', borderRadius: 'var(--r-1)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }} tabIndex={0} aria-label="Pairing command">
        {command}
      </pre>

      <div className="row-wrap">
        <button type="button" className="btn btn-primary" onClick={() => onCopy(command)}>
          <IconCopy width={16} height={16} />
          Copy command
        </button>
        {copied ? <span className="small" role="status">{copied}</span> : null}
      </div>

      <section className="panel panel-body stack-sm" aria-label="Pairing status" aria-live="polite">
        {pairStatus?.status === 'connected' ? (
          <>
            <StatusLabel s="up" label="Connected · Exact hardware loaded" />
            {pairStatus.host ? (
              <p className="small muted">
                <strong className="mono">{pairStatus.host.name}</strong> · {pairStatus.host.model || 'Unknown model'} · {archetypeInfo(pairStatus.host.archetype).label}
              </p>
            ) : null}
            <div>
              <button type="button" className="btn" onClick={() => onViewHost(pairStatus.host?.id ?? pairStatus.hostId ?? undefined)}>
                View in rack
              </button>
            </div>
          </>
        ) : pairStatus?.status === 'expired' ? (
          <>
            <StatusLabel s="degraded" label="Token expired" />
            <div>
              <button type="button" className="btn" onClick={onRestart}>
                New pairing link
              </button>
            </div>
          </>
        ) : (
          <>
            <StatusLabel s="pending" label="Waiting for device…" />
            <p className="xsmall muted">Expires in 10 min · single-use token</p>
          </>
        )}
      </section>
    </div>
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  onAdded?: (hostId?: string) => void;
};

export function AddDeviceDrawer({ open, onClose, onAdded }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const { copied, copy } = useCopy();
  const [devices, setDevices] = useState<DiscoveredDevice[] | null>(null);
  const [scanErr, setScanErr] = useState<string | null>(null);
  const [scanSeq, setScanSeq] = useState(0);
  const [pair, setPair] = useState<PairSession | null>(null);
  const [pairStatus, setPairStatus] = useState<PairStatus | null>(null);
  const [pairErr, setPairErr] = useState<string | null>(null);
  const [osTab, setOsTab] = useState<'posix' | 'windows'>('posix');
  const [pairingBusy, setPairingBusy] = useState<string | null>(null);
  const [monitored, setMonitored] = useState<Record<string, boolean>>({});
  const [monitorBusy, setMonitorBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || pair) return;
    let live = true;
    apiFetch<{ devices: DiscoveredDevice[] }>('/api/discovery/scan')
      .then((r) => {
        if (!live) return;
        setDevices(r.devices);
        setScanErr(null);
      })
      .catch((e: Error) => {
        if (!live) return;
        setScanErr(e.message);
        setDevices([]);
      });
    return () => {
      live = false;
    };
  }, [open, pair, scanSeq]);

  useEffect(() => {
    if (!open || !pair) return;
    if (pairStatus?.status === 'connected' || pairStatus?.status === 'expired') return;
    let live = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    const poll = () => {
      if (document.visibilityState !== 'visible') return;
      apiFetch<PairStatus>(`/api/pair?id=${encodeURIComponent(pair.id)}`)
        .then((s) => {
          if (live) setPairStatus(s);
        })
        .catch(() => undefined);
    };
    const start = () => {
      if (timer !== null || document.visibilityState !== 'visible') return;
      timer = setInterval(poll, 2000);
    };
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        poll();
        start();
      } else {
        stop();
      }
    };
    start();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      live = false;
      stop();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [open, pair, pairStatus?.status]);

  function rescan() {
    setDevices(null);
    setScanErr(null);
    setScanSeq((n) => n + 1);
  }

  async function startPair(label: string, targetIp = '') {
    setPairErr(null);
    setPairingBusy(targetIp || label || 'manual');
    try {
      const created = await apiFetch<{ id: string; token: string; code: string; expiresAt: number; serverUrl?: string }>('/api/pair', {
        method: 'POST',
        json: { label, targetIp },
      });
      setPair({ ...created, label: label || targetIp || 'New device' });
      setPairStatus({ id: created.id, status: 'waiting', expiresAt: created.expiresAt, hostId: null, host: null });
      setOsTab('posix');
    } catch (e) {
      setPairErr((e as Error).message);
    } finally {
      setPairingBusy(null);
    }
  }

  async function addMonitor(d: DiscoveredDevice) {
    setScanErr(null);
    setMonitorBusy(d.ip);
    try {
      await apiFetch('/api/monitors', { method: 'POST', json: buildMonitorPayload(d) });
      setMonitored((prev) => ({ ...prev, [d.ip]: true }));
    } catch (e) {
      setScanErr((e as Error).message);
    } finally {
      setMonitorBusy(null);
    }
  }

  return (
    <>
      {open ? <div className="drawer-backdrop" aria-hidden="true" onClick={onClose} /> : null}
      <aside
        className="drawer drawer-global"
        data-open={open}
        aria-label="Add device"
        aria-hidden={!open}
        inert={!open}
      >
        <div className="panel-head" style={{ minHeight: 56 }}>
          {pair ? (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Back to discovered devices"
              onClick={() => {
                setPair(null);
                setPairStatus(null);
                setPairErr(null);
              }}
            >
              <IconBack />
            </button>
          ) : null}
          <h2 className="truncate" style={{ fontSize: 'var(--fs-md)' }}>
            {pair ? 'Pair & read hardware' : 'Found on your network'}
          </h2>
          <span className="spacer" />
          <button ref={closeRef} type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close add device">
            <IconClose />
          </button>
        </div>

        <div className="drawer-scroll" tabIndex={0}>
          {open ? (
            <>
              {pairErr ? <Notice tone="error">{pairErr}</Notice> : null}
              {!pair ? (
                <DiscoveredList
                  devices={devices}
                  scanErr={scanErr}
                  pairingBusy={pairingBusy}
                  monitored={monitored}
                  monitorBusy={monitorBusy}
                  onRescan={rescan}
                  onPair={(label, ip) => void startPair(label, ip)}
                  onAddMonitor={(d) => void addMonitor(d)}
                />
              ) : (
                <PairPanel
                  pair={pair}
                  pairStatus={pairStatus}
                  osTab={osTab}
                  copied={copied}
                  onOsTab={setOsTab}
                  onCopy={(cmd) => void copy(cmd, 'Command')}
                  onRestart={() => void startPair(pair.label)}
                  onViewHost={(id) => onAdded?.(id)}
                />
              )}
            </>
          ) : null}
        </div>
      </aside>
    </>
  );
}
