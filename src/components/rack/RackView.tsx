'use client';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { Component, useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { HostView, RackView as Rack } from '@/lib/types';
import type { CameraPreset, CameraView } from '@/lib/layout';
import { usePoll, useNow, usePrefersReducedMotion } from '../client';
import { useSceneColors } from './colors';
import { CardGrid, hostLine } from './HostBits';
import { HostDrawer } from './Drawer';
import { Empty, Notice, StatusLabel } from '../ui';
import { IconCube, IconGrid, IconRefresh } from '../icons';
import { pct } from '@/lib/format';

const Scene = dynamic(() => import('./Scene'), { ssr: false, loading: () => <div className="skel" role="status" style={{ position: 'absolute', inset: 0, borderRadius: 0 }} aria-label="Loading 3D view" /> });

type Data = { hosts: HostView[]; racks: Rack[]; now: number };

class SceneBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

let glCache: boolean | null = null;
function webglAvailable() {
  if (glCache === null) {
    try {
      const c = document.createElement('canvas');
      glCache = !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      glCache = false;
    }
  }
  return glCache;
}
const noop = () => () => {};
const MODE_KEY = 'labpal-rack-mode';
function subscribeMode(cb: () => void) {
  window.addEventListener('storage', cb);
  window.addEventListener(MODE_KEY, cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(MODE_KEY, cb);
  };
}
function savedMode(): '3d' | '2d' {
  try {
    return localStorage.getItem(MODE_KEY) === '2d' ? '2d' : '3d';
  } catch {
    return '3d';
  }
}

export function RackView({ initial }: { initial: Data }) {
  const { data, error } = usePoll<Data>('/api/hosts', 5000, initial);
  const hosts = useMemo(() => data?.hosts ?? [], [data]);
  const racks = data?.racks ?? [];
  const colors = useSceneColors();
  const reduced = usePrefersReducedMotion();
  const now = useNow(5000, initial.now);
  const mode = useSyncExternalStore(subscribeMode, savedMode, () => '3d' as const);
  const hasGl = useSyncExternalStore(noop, webglAvailable, () => true);
  const [glFailed, setGlFailed] = useState(false);
  const noGl = !hasGl || glFailed;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [view, setView] = useState<CameraView>({ preset: 'iso', token: 0 });
  const goView = (preset: CameraPreset) => {
    close();
    setView((v) => ({ preset, token: v.token + 1 }));
  };

  // Deep link from the command palette: /?device=<id> selects it and opens the drawer.
  const router = useRouter();
  const deviceParam = useSearchParams().get('device');
  const [handledParam, setHandledParam] = useState<string | null>(null);
  if (!deviceParam && handledParam) setHandledParam(null);
  if (deviceParam && deviceParam !== handledParam && hosts.some((h) => h.id === deviceParam)) {
    setHandledParam(deviceParam);
    setSelectedId(deviceParam);
    setDrawerOpen(true);
  }

  const setModePersist = (m: '3d' | '2d') => {
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {}
    window.dispatchEvent(new Event(MODE_KEY));
  };
  const select = useCallback((id: string) => {
    setSelectedId(id);
    setDrawerOpen(true);
  }, []);
  const close = useCallback(() => {
    setDrawerOpen(false);
    setSelectedId(null);
    if (deviceParam) router.replace('/', { scroll: false });
  }, [deviceParam, router]);
  const onGlError = useCallback(() => setGlFailed(true), []);

  const selected = hosts.find((h) => h.id === selectedId) ?? null;
  const counts = { up: 0, degraded: 0, down: 0 };
  for (const h of hosts) counts[h.status]++;
  const show3d = mode === '3d' && !noGl;

  return (
    <div className="page">
      <div className="page-head">
        <div className="stack-sm gap-1">
          <h1>Rack</h1>
          <p className="sub">
            {hosts.length} {hosts.length === 1 ? 'device' : 'devices'}
            {racks.length ? ` · ${racks.length} ${racks.length === 1 ? 'rack' : 'racks'}` : ''}
          </p>
        </div>
        <div className="row-wrap" aria-label="Device status summary">
          <StatusLabel s="up" label={`${counts.up} up`} />
          {counts.degraded ? <StatusLabel s="degraded" label={`${counts.degraded} degraded`} /> : null}
          {counts.down ? <StatusLabel s="down" label={`${counts.down} down`} /> : null}
        </div>
        <span className="spacer" />
        <div className="seg" role="group" aria-label="View mode">
          <button type="button" aria-pressed={show3d} onClick={() => setModePersist('3d')} disabled={noGl} title={noGl ? 'WebGL is not available in this browser' : undefined}>
            <IconCube width={16} height={16} />
            3D
          </button>
          <button type="button" aria-pressed={!show3d} onClick={() => setModePersist('2d')}>
            <IconGrid width={16} height={16} />
            2D
          </button>
        </div>
      </div>

      {error ? <Notice tone="error">Live updates paused: {error}</Notice> : null}
      {noGl ? <Notice tone="warn">3D needs WebGL, which this browser did not provide. Showing the flat view.</Notice> : null}

      {hosts.length === 0 ? (
        <div className="panel">
          <Empty title="No hardware yet">
            This server appears within 15 seconds of starting. Other machines join by running LabPal with <code>AGENT_MODE=true</code>; see Settings for the token.
          </Empty>
        </div>
      ) : (
        <div className="rack-layout">
          <div
            className="stage"
            data-testid="stage"
            data-mode={show3d ? '3d' : '2d'}
         >
            {show3d && colors ? (
              <>
                <div className="stage-canvas" role="img" aria-label={`3D view of ${hosts.length} devices. Use the device list to select one.`}>
                  <SceneBoundary onError={onGlError}>
                    <Scene hosts={hosts} racks={racks} colors={colors} selectedId={selectedId} onSelect={select} reduced={reduced} view={view} onError={onGlError} />
                  </SceneBoundary>
                </div>
                <div className="stage-bar">
                  <button type="button" className="btn" onClick={() => goView(view.preset)}>
                    <IconRefresh width={16} height={16} />
                    Fit view
                  </button>
                  <div className="seg" role="group" aria-label="Camera">
                    {(['front', 'rear', 'iso'] as const).map((p) => (
                      <button key={p} type="button" aria-pressed={view.preset === p} onClick={() => goView(p)}>
                        {p === 'front' ? 'Front' : p === 'rear' ? 'Rear' : 'Iso'}
                      </button>
                    ))}
                  </div>
                </div>
                {selected ? (
                  <div className="stage-caption" aria-hidden="true">
                    <span className="mono">{selected.name}</span>
                  </div>
                ) : (
                  <div className="stage-caption muted" aria-hidden="true">
                    Drag to orbit · pinch or scroll to zoom · tap a device
                  </div>
                )}
              </>
            ) : null}
            {!show3d ? <CardGrid hosts={hosts} selectedId={selectedId} onSelect={select} /> : null}
            <HostDrawer host={selected} open={drawerOpen} onClose={close} now={now} />
          </div>

          <section className="panel self-start" aria-labelledby="devices-h">
            <div className="panel-head">
              <h2 id="devices-h">Devices</h2>
            </div>
            <ul className="list">
              {hosts.map((h) => (
                <li key={h.id}>
                  <button type="button" className="list-row" aria-pressed={selectedId === h.id} onClick={() => select(h.id)}>
                    <span className="stack-sm gap-0 min-0 grow">
                      <span className="truncate w-medium">{h.name}</span>
                      <span className="xsmall muted truncate">{hostLine(h)}</span>
                    </span>
                    <span className="stack-sm gap-0 items-end">
                      <StatusLabel s={h.status} />
                      <span className="xsmall muted num">{pct(h.telemetry?.cpu ?? null, 0)}% cpu</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
