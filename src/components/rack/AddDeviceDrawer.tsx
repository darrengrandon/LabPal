'use client';
import { useEffect, useRef, useState } from 'react';
import { archetypeInfo } from '@/lib/types';
import type { DiscoveredDevice } from '@/server/discovery/scan';
import { apiFetch, useCopy } from '../client';
import { Empty, Notice, Skeleton, StatusLabel } from '../ui';
import { IconBack, IconClose, IconCopy, IconPlus, IconRefresh } from '../icons';

type PairSession = { id: string; token: string; expiresAt: number; label: string };
type PairStatus = {
  id: string;
  status: 'waiting' | 'connected' | 'expired';
  expiresAt: number;
  hostId: string | null;
  host: { id: string; name: string; model: string; archetype: string; ip: string } | null;
};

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
    const poll = () => {
      apiFetch<PairStatus>(`/api/pair?id=${encodeURIComponent(pair.id)}`)
        .then((s) => {
          if (live) setPairStatus(s);
        })
        .catch(() => undefined);
    };
    const t = setInterval(poll, 2000);
    return () => {
      live = false;
      clearInterval(t);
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
      const created = await apiFetch<{ id: string; token: string; expiresAt: number }>('/api/pair', {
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
      const hasHttps = d.ports.includes(443);
      const hasHttp = d.ports.includes(80);
      const name = d.hostname || d.ip;
      const payload =
        hasHttps || hasHttp
          ? {
              name,
              type: 'http',
              config: {
                url: `${hasHttps ? 'https' : 'http'}://${d.ip}`,
                method: 'GET',
                expectedStatus: '200-399',
                ignoreTls: hasHttps,
                sslExpiryDays: hasHttps ? 14 : 0,
              },
            }
          : {
              name,
              type: 'ping',
              config: { host: d.ip },
            };
      await apiFetch('/api/monitors', { method: 'POST', json: payload });
      setMonitored((prev) => ({ ...prev, [d.ip]: true }));
    } catch (e) {
      setScanErr((e as Error).message);
    } finally {
      setMonitorBusy(null);
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://labpal.lan:3000';
  const command = pair
    ? osTab === 'windows'
      ? `irm '${origin}/pair/${pair.token}?os=windows' | iex`
      : `curl -fsSL ${origin}/pair/${pair.token} | sh`
    : '';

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
            <>
              <div className="row-wrap">
                <p className="small muted grow">Active devices on your local network. Computers pair once for exact hardware specs.</p>
                <button type="button" className="btn btn-ghost" onClick={rescan} disabled={devices === null}>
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
                          onClick={() => void startPair(d.hostname || d.ip, d.ip)}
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
                          onClick={() => void addMonitor(d)}
                        >
                          Add as monitor
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <div>
                <button type="button" className="btn" disabled={pairingBusy !== null} onClick={() => void startPair('')}>
                  <IconPlus width={16} height={16} />
                  Pair another machine
                </button>
              </div>
            </>
          ) : (
            <div className="stack">
              <div className="stack-sm gap-1">
                <span className="small w-medium">{pair.label}</span>
                <p className="small muted">Run this one-time command on the target machine. It reads real DMI, CPU, memory, disk and sensor facts and posts them straight to LabPal.</p>
              </div>

              <div className="seg" role="group" aria-label="Target operating system">
                <button type="button" aria-pressed={osTab === 'posix'} onClick={() => setOsTab('posix')}>
                  Linux / macOS
                </button>
                <button type="button" aria-pressed={osTab === 'windows'} onClick={() => setOsTab('windows')}>
                  Windows (PowerShell)
                </button>
              </div>

              <pre className="log-view" style={{ height: 'auto', border: 'var(--hair)', borderRadius: 'var(--r-1)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }} tabIndex={0} aria-label="Pairing command">
                {command}
              </pre>

              <div className="row-wrap">
                <button type="button" className="btn btn-primary" onClick={() => void copy(command, 'Command copied')}>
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
                      <button type="button" className="btn" onClick={() => onAdded?.(pairStatus.host?.id ?? pairStatus.hostId ?? undefined)}>
                        View in rack
                      </button>
                    </div>
                  </>
                ) : pairStatus?.status === 'expired' ? (
                  <>
                    <StatusLabel s="degraded" label="Token expired" />
                    <div>
                      <button type="button" className="btn" onClick={() => void startPair(pair.label)}>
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
          )}
            </>
          ) : null}
        </div>
      </aside>
    </>
  );
}
