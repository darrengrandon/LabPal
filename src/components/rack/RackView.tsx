'use client';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { memo, startTransition, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { HostView, RackView as Rack } from '@/lib/types';
import type { CameraPreset, CameraView } from '@/lib/layout';
import { useHydrated, useIsPhone, usePoll, useNow, usePrefersReducedMotion } from '../client';
import { hostStatusInfo } from '@/lib/host-status';
import { useSceneColors } from './colors';
import { CardGrid, hostLine } from './HostBits';
import { HostDrawer } from './Drawer';
import { SceneBoundary, setRackMode, setStudioBackdrop, useRackMode, useStudioBackdrop, useWebglAvailable } from './webgl';
import { PartsDrawer, PartsGrid } from '../inspector/Parts';
import { resolveProfile, type PartDef } from '@/lib/hardware/registry';
import { assemblyKey, buildAssembly, hostBranding } from '@/lib/hardware/assemblies';
import { brandedParts } from '@/lib/hardware/branding';
import { fittedAssembly, inspectorParts } from '@/lib/hardware/drives';
import { ledStates, liveRows, partTints } from '@/lib/hardware/live';
import { cachedExplode, heatBand, thermalReadings, thermalTints } from '@/lib/hardware/views';
import { Empty, Notice, StatusLabel } from '../ui';
import { IconBack, IconCube, IconGrid, IconList, IconNetwork, IconPlus, IconRefresh } from '../icons';
import { AddDeviceDrawer } from './AddDeviceDrawer';
import Link from 'next/link';
import { PowerPanel } from '../power/PowerPanel';
import { POWER_DEFAULT, type PowerSettings } from '@/lib/power';
import { pct } from '@/lib/format';
import { replicaFor } from '@/lib/hardware/replicas';
import { dockedAssembly } from '@/lib/hardware/dock';
import { withPeripherals } from '@/lib/hardware/peripherals';

const StageCanvas = dynamic(() => import('./StageCanvas'), { ssr: false, loading: () => <div className="skel" role="status" style={{ position: 'absolute', inset: 0, borderRadius: 0 }} aria-label="Loading 3D view" /> });

type Data = { hosts: HostView[]; racks: Rack[]; power?: PowerSettings; now: number };

const noop = () => () => {};

const DevicesList = memo(function DevicesList({
  hosts,
  selectedId,
  onSelect,
  serverNow,
}: {
  hosts: HostView[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  serverNow: number;
}) {
  const now = useNow(5000, serverNow);
  const hydrated = useHydrated();
  return (
    <section className="panel" aria-labelledby="devices-h">
      <div className="panel-head">
        <h2 id="devices-h">Devices</h2>
      </div>
      <ul className="list">
        {hosts.map((h) => {
          const st = hostStatusInfo(h, now, { utc: !hydrated });
          return (
            <li key={h.id}>
              <button type="button" className="list-row" aria-pressed={selectedId === h.id} onClick={() => onSelect(h.id)}>
                <span className="stack-sm gap-0 min-0 grow">
                  <span className="truncate w-medium">{h.name}</span>
                  <span className="xsmall muted truncate">{hostLine(h)}</span>
                  {st.shortReason ? <span className="xsmall muted truncate">{st.shortReason}</span> : null}
                </span>
                <span className="stack-sm gap-0 items-end">
                  <StatusLabel s={st.kind} label={st.badge} />
                  {st.kind !== 'unknown' && st.kind !== 'down' ? (
                    <span className="xsmall muted num">{pct(h.telemetry?.cpu ?? null, 0)}% cpu</span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
});

export function RackView({ initial }: { initial: Data }) {
  const { data, error, refresh } = usePoll<Data>('/api/hosts', 5000, initial);
  const hosts = useMemo(() => data?.hosts ?? [], [data]);
  const racks = useMemo(() => data?.racks ?? [], [data]);
  const power = data?.power ?? initial.power ?? POWER_DEFAULT;
  const colors = useSceneColors();
  const reduced = usePrefersReducedMotion();
  const mode = useRackMode();
  const hasGl = useWebglAvailable();
  const studio = useStudioBackdrop();
  const [glFailed, setGlFailed] = useState(false);
  const noGl = !hasGl || glFailed;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [view, setView] = useState<CameraView>({ preset: 'iso', token: 0 });
  const goView = (preset: CameraPreset) => {
    close();
    setView((v) => ({ preset, token: v.token + 1 }));
  };

  // Deep link from the command palette: /?device=<id> selects it and opens the drawer.
  const router = useRouter();
  const params = useSearchParams();
  const deviceParam = params.get('device');
  const inspectParam = params.get('inspect') === '1';
  const [handledParam, setHandledParam] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState<string | null>(null);
  const [part, setPart] = useState<string | null>(null);
  const [hoverPart, setHoverPart] = useState<string | null>(null);
  // null = the viewport's default: open beside the model on desktop, closed on phones.
  const [partsChoice, setPartsOpen] = useState<boolean | null>(null);
  const phone = useIsPhone();
  const partsOpen = partsChoice ?? !phone;
  // Until someone opens or closes the list, CSS decides from the viewport, so the first paint is
  // already right on phones (JS only knows it is a phone after hydration).
  const partsState = partsChoice === null ? 'auto' : partsChoice ? 'open' : 'closed';
  // The first client render cannot know the viewport (server snapshot of the phone query): until
  // it does, the toggle announces no state rather than a guess CSS may contradict.
  const viewportKnown = useSyncExternalStore(noop, () => true, () => false);
  const partsExpanded = partsState === 'auto' && !viewportKnown ? undefined : partsOpen;
  const [inspectFit, setInspectFit] = useState(0);
  const [exploded, setExploded] = useState(false);
  const [thermal, setThermal] = useState(false);
  // X-Ray: enclosed devices show their closed case as a frosted shell; on until turned off.
  const [xray, setXray] = useState(true);
  const startInspect = (id: string) => {
    startTransition(() => {
      setSelectedId(id);
      setDrawerOpen(false);
      setInspecting(id);
      setPart(null);
      setHoverPart(null);
      setPartsOpen(null);
      setExploded(false);
      setThermal(false);
      setXray(true);
    });
  };
  if (!deviceParam && handledParam) setHandledParam(null);
  const paramKey = deviceParam ? `${deviceParam}${inspectParam ? '+inspect' : ''}` : null;
  if (deviceParam && paramKey !== handledParam && hosts.some((h) => h.id === deviceParam)) {
    setHandledParam(paramKey);
    setSelectedId(deviceParam);
    if (inspectParam) {
      setInspecting(deviceParam);
      setPart(null);
      setPartsOpen(null);
    } else setDrawerOpen(true);
  }

  const setModePersist = (m: '3d' | '2d') => startTransition(() => setRackMode(m));
  const select = useCallback((id: string) => {
    setSelectedId(id);
    setDrawerOpen(true);
  }, []);
  const close = useCallback(() => {
    setDrawerOpen(false);
    setSelectedId(null);
    if (deviceParam) router.replace('/', { scroll: false });
  }, [deviceParam, router]);
  const backRef = useRef<HTMLButtonElement>(null);
  const exitInspect = () => {
    startTransition(() => {
      setInspecting(null);
      setExploded(false);
      setThermal(false);
      setPart(null);
      setHoverPart(null);
      setDrawerOpen(true);
    });
    if (inspectParam && deviceParam) router.replace(`/?device=${encodeURIComponent(deviceParam)}`, { scroll: false });
  };
  const onEscape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    // An open native dialog (command palette) handles its own Escape.
    if (document.querySelector('dialog[open]')) return;
    exitInspect();
  });
  useEffect(() => {
    if (!inspecting) return;
    backRef.current?.focus({ preventScroll: true });
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [inspecting]);
  const selectPart = (id: string | null) => {
    setPart(id);
    if (id && !phone) setPartsOpen(true);
  };
  const closeParts = () => setPartsOpen(false);
  const onGlError = useCallback(() => setGlFailed(true), []);

  const selected = useMemo(() => hosts.find((h) => h.id === selectedId) ?? null, [hosts, selectedId]);
  const inspected = useMemo(() => (inspecting ? (hosts.find((h) => h.id === inspecting) ?? null) : null), [hosts, inspecting]);
  const resolved = useMemo(() => (inspected ? resolveProfile(inspected) : null), [inspected]);
  const storage = inspected?.telemetry?.storage;
  // Reported hardware picks the card, cooler and memory style (cached per report, so polls keep identity).
  const reported = inspected?.telemetry?.hw;
  const base = useMemo(() => (resolved ? buildAssembly(resolved.profile, reported) : null), [resolved, reported]);
  // Reported drives go into the model's bays and slots (cached per drive set, likewise).
  const fitted = useMemo(
    () => (resolved && base ? (fittedAssembly(assemblyKey(resolved.profile, reported), base, storage)?.model ?? base) : null),
    [resolved, reported, base, storage],
  );
  // External peripherals stand on a dock beside the case (cached per peripheral set, likewise).
  const peripherals = reported?.peripherals;
  const docked = useMemo(() => (fitted ? dockedAssembly(fitted, peripherals) : null), [fitted, peripherals]);
  const assembly = docked?.model ?? null;
  const parts = useMemo(
    () =>
      resolved
        ? withPeripherals(inspectorParts(brandedParts(resolved.profile.parts, hostBranding(resolved.profile, reported)), storage), peripherals)
        : [],
    [resolved, reported, storage, peripherals],
  );
  const readings = useMemo(() => (inspected && thermal ? thermalReadings(parts, inspected) : []), [inspected, thermal, parts]);
  const offsets = useMemo(() => (assembly && exploded ? cachedExplode(assembly, parts) : undefined), [assembly, exploded, parts]);
  const hasShell = !!assembly?.shell?.length;
  const heat = useMemo(
    () => (inspected && resolved ? (thermal ? thermalTints(readings) : partTints(resolved.profile, inspected)) : undefined),
    [inspected, resolved, thermal, readings],
  );
  const linkedUpCount = useMemo(
    () => (inspected ? hosts.filter((h) => h.id !== inspected.id && h.status !== 'down').length : 0),
    [hosts, inspected],
  );
  const ledState = useMemo(() => (inspected ? ledStates(inspected, linkedUpCount) : undefined), [inspected, linkedUpCount]);
  const liveForPart = useCallback((p: PartDef) => (inspected ? liveRows(p, inspected) : []), [inspected]);
  const toggleExploded = () => {
    startTransition(() => {
      setExploded((v) => !v);
      setInspectFit((t) => t + 1);
    });
  };
  const counts = useMemo(() => {
    const c = { up: 0, degraded: 0, down: 0 };
    for (const h of hosts) c[h.status]++;
    return c;
  }, [hosts]);
  const show3d = mode === '3d' && !noGl;
  const inspectorProps =
    inspected && resolved && assembly && colors
      ? {
          key: inspected.id,
          model: assembly,
          colors,
          selectedPart: part,
          hoveredPart: hoverPart,
          onSelectPart: selectPart,
          onHoverPart: setHoverPart,
          heat,
          mute: thermal,
          offsets,
          xray: hasShell && xray,
          dock: docked?.links.length ? docked : undefined,
          studio,
          replica: replicaFor(resolved.profile.id),
          ledState,
          fitToken: inspectFit,
          reduced,
          onError: onGlError,
        }
      : null;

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
        {!inspected ? (
          <>
            <button type="button" className="btn btn-primary" onClick={() => { close(); setAddOpen(true); }}>
              <IconPlus width={16} height={16} />
              Add device
            </button>
            <Link href="/topology" className="btn" aria-label="Network map" title="Network map">
              <IconNetwork width={16} height={16} />
              <span className="hide-mobile">Network map</span>
            </Link>
          </>
        ) : null}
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
      {noGl ? (
        <Notice tone="warn">
          <span className="row-wrap">
            <span>3D needs WebGL, which this browser did not provide. Showing the flat view.</span>
            {hasGl && glFailed ? (
              <button type="button" className="btn btn-ghost" onClick={() => setGlFailed(false)}>
                Retry 3D
              </button>
            ) : null}
          </span>
        </Notice>
      ) : null}

      {hosts.length === 0 ? (
        <div className="panel">
          <Empty title="No hardware yet">
            This server appears within 15 seconds of starting. Other machines join by running LabPal with <code>AGENT_MODE=true</code>; see Settings for the token.
          </Empty>
        </div>
      ) : (
        <div className="rack-layout" data-inspect={inspected ? 'true' : undefined}>
          <div
            className="stage"
            data-testid="stage"
            data-mode={show3d ? '3d' : '2d'}
            data-inspect={inspected ? (partsState === 'auto' ? 'auto' : partsOpen ? 'parts' : 'model') : undefined}
            data-thermal={inspected && show3d && thermal ? '' : undefined}
         >
            {show3d && colors ? (
              <div
                className="stage-canvas"
                role="img"
                aria-label={
                  inspected && resolved && assembly
                    ? `3D model of ${inspected.name}, ${resolved.profile.name}. Use the parts list to select a part.`
                    : `3D view of ${hosts.length} devices. Use the device list to select one.`
                }
              >
                <SceneBoundary onError={onGlError}>
                  <StageCanvas
                    hosts={hosts}
                    racks={racks}
                    colors={colors}
                    selectedId={selectedId}
                    onSelect={select}
                    reduced={reduced}
                    view={view}
                    onError={onGlError}
                    inspector={inspectorProps}
                  />
                </SceneBoundary>
              </div>
            ) : null}
            {inspected && resolved && assembly ? (
              <>
                {!show3d ? <PartsGrid parts={parts} selected={part} onSelect={selectPart} /> : null}
                <div className="stage-bar">
                  <button ref={backRef} type="button" className="btn bar-back" onClick={exitInspect}>
                    <IconBack width={16} height={16} />
                    Back to rack
                  </button>
                  {show3d ? (
                    <button type="button" className="btn" aria-label="Fit view" title="Fit view" onClick={() => { setPart(null); setInspectFit((t) => t + 1); }}>
                      <IconRefresh width={16} height={16} />
                      <span className="bar-label bar-label-fit">Fit view</span>
                    </button>
                  ) : null}
                  {show3d ? (
                    <div className="seg" role="group" aria-label="Model views">
                      {hasShell ? (
                        <button type="button" aria-pressed={xray} onClick={() => startTransition(() => setXray((v) => !v))}>
                          X-Ray
                        </button>
                      ) : null}
                      <button type="button" aria-pressed={exploded} onClick={toggleExploded}>
                        Exploded
                      </button>
                      <button type="button" aria-pressed={thermal} onClick={() => startTransition(() => setThermal((v) => !v))}>
                        Thermal
                      </button>
                      <button type="button" aria-pressed={studio} onClick={() => setStudioBackdrop(!studio)} title="Neutral dark studio backdrop">
                        Studio
                      </button>
                    </div>
                  ) : null}
                  <button type="button" className="btn" aria-expanded={partsExpanded} aria-controls="parts-drawer" onClick={() => setPartsOpen(!partsOpen)} aria-label="Parts list" title="Parts list">
                    <IconList width={16} height={16} />
                    <span className="bar-label bar-label-parts">Parts list</span>
                  </button>
                </div>
                {show3d && thermal ? (
                  <section className="stage-legend" aria-label="Temperatures">
                    {readings.length ? (
                      <ul className="stack-sm gap-0">
                        {readings.map((r) => (
                          <li key={r.part} className="row gap-2 xsmall">
                            <button type="button" className="legend-row" aria-pressed={part === r.part} onClick={() => selectPart(r.part)}>
                              <span className="truncate grow">{r.label}</span>
                              <span className="num mono">{r.c.toFixed(0)} °C</span>
                              <span className="muted">{heatBand(r.c)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="xsmall muted">Temperature sensors unavailable on this host.</p>
                    )}
                  </section>
                ) : null}
                {show3d ? (
                  <div className="stage-caption muted" aria-hidden="true">
                    {(hoverPart && parts.find((p) => p.id === hoverPart)?.label) || 'Drag to orbit · right-drag or two fingers to pan · tap a part'}
                  </div>
                ) : null}
                <PartsDrawer host={inspected} resolved={resolved} parts={parts} storage={storage} peripherals={peripherals} open={partsOpen} state={partsState} selected={part} onSelect={selectPart} onClose={closeParts} onBack={exitInspect} live={liveForPart} />
              </>
            ) : (
              <>
                {show3d && colors ? (
                  <>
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
                {!show3d ? <CardGrid hosts={hosts} selectedId={selectedId} onSelect={select} serverNow={initial.now} /> : null}
              </>
            )}
            <HostDrawer host={selected} open={drawerOpen && !inspecting} onClose={close} onInspect={startInspect} serverNow={initial.now} power={power} />
          </div>

          <div className="side-col self-start" hidden={!!inspected}>
            <DevicesList hosts={hosts} selectedId={selectedId} onSelect={select} serverNow={initial.now} />
          </div>
        </div>
      )}
      {hosts.length && !inspected ? <PowerPanel hosts={hosts} power={power} /> : null}
      <AddDeviceDrawer
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={(id) => {
          void refresh();
          setAddOpen(false);
          if (id) select(id);
        }}
      />
    </div>
  );
}
