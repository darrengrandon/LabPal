'use client';
import { memo, useEffect, useId, useRef, useState } from 'react';
import type { HostView } from '@/lib/types';
import type { PartDef, PartKind, ResolvedProfile } from '@/lib/hardware/registry';
import { archetypeInfo } from '@/lib/types';
import type { StorageReport } from '@/lib/hardware/storage';
import { isDrivePart } from '@/lib/hardware/drives';
import { IconBack, IconClose, IconDownload } from '../icons';
import { specFileName, specJson, specMarkdown } from '@/lib/hardware/specsheet';
import { DrivePanel } from './DrivePanel';
import { connectionRows, type Peripheral } from '@/lib/hardware/peripherals';
import { SENSOR_UNAVAILABLE } from '@/lib/hardware/live';

const KIND_LABEL: Record<PartKind, string> = {
  cpu: 'Processor',
  ram: 'Memory',
  storage: 'Storage',
  nic: 'Network',
  power: 'Power',
  cooling: 'Cooling',
  expansion: 'Expansion',
  gpu: 'Graphics',
  management: 'Management',
  mechanical: 'Mechanical',
  external: 'External',
};

const kindLabel = (k: PartKind) => KIND_LABEL[k];

function matchText(r: ResolvedProfile, host: HostView) {
  if (r.level === 'exact') return `Matched model: ${r.profile.name}`;
  if (r.level === 'series') return `Matched series: ${r.profile.name}`;
  return `Generic ${archetypeInfo(host.archetype).label.toLowerCase()} model`;
}

function Rows({ rows, numeric }: { rows: [string, string][]; numeric?: boolean }) {
  return (
    <dl className="small dl-grid">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="muted">{k}</dt>
          <dd className={v === SENSOR_UNAVAILABLE ? 'muted break' : numeric ? 'num break' : 'break'}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Pinout({ pins, label }: { pins: readonly string[]; label: string }) {
  const rows = Array.from({ length: Math.ceil(pins.length / 2) }, (_, i) => i);
  return (
    <div className="pinout-wrap">
      <table className="pinout">
        <caption className="label">{label} pinout, pin 1 at the corner by the mounting hole</caption>
        <thead>
          <tr>
            <th scope="col">Pin</th>
            <th scope="col">Function</th>
            <th scope="col">Pin</th>
            <th scope="col">Function</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i}>
              <td className="num muted">{i * 2 + 1}</td>
              <td className="mono">{pins[i * 2]}</td>
              <td className="num muted">{i * 2 + 2}</td>
              <td className="mono">{pins[i * 2 + 1]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One part: live readings first (tabular figures), then published specs, then a pinout. */
function PartDetails({ part, live }: { part: PartDef; live?: [string, string][] }) {
  return (
    <section className="stack-sm" aria-labelledby={`part-h-${part.id}`}>
      <div className="stack-sm gap-0">
        <div className="row gap-1">
          <span className="label">{kindLabel(part.kind)}</span>
          {part.sub ? <span className="label mono">· {part.sub}</span> : null}
        </div>
        <h3 id={`part-h-${part.id}`} className="part-title">
          {part.label}
          {part.count && part.count > 1 ? <span className="muted num"> ×{part.count}</span> : null}
        </h3>
      </div>
      {live?.length ? (
        <section className="stack-sm gap-1" aria-label={`${part.label}, live`}>
          <span className="label">Now</span>
          <Rows rows={live} numeric />
        </section>
      ) : null}
      {part.specs.length ? (
        <section className="stack-sm gap-1" aria-label={`${part.label}, specifications`}>
          <span className="label">Specifications</span>
          <Rows rows={part.specs} />
        </section>
      ) : live?.length ? null : (
        <p className="small muted">No published specs for this part on a generic model.</p>
      )}
      {part.pinout ? <Pinout pins={part.pinout} label={part.label} /> : null}
    </section>
  );
}

function PartsList({ parts, selected, onSelect }: { parts: PartDef[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <ul className="list panel" aria-label="All parts">
      {parts.map((p) => (
        <li key={p.id}>
          <button type="button" className="list-row" aria-pressed={selected === p.id} onClick={() => onSelect(p.id)}>
            <span className="stack-sm gap-0 min-0 grow">
              <span className="truncate">{p.label}</span>
              <span className="xsmall muted">
                {kindLabel(p.kind)}
                {p.sub ? <span className="mono"> · {p.sub}</span> : null}
              </span>
            </span>
            {p.count && p.count > 1 ? <span className="xsmall muted num">×{p.count}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Drawer shown while inspecting: what was matched, the selected part, then every part. */
export const PartsDrawer = memo(function PartsDrawer({ host, resolved, parts, storage, peripherals, open, state, selected, onSelect, onClose, onBack, live }: { host: HostView; resolved: ResolvedProfile; parts: PartDef[]; storage?: StorageReport; peripherals?: Peripheral[] | undefined; open: boolean; state: 'auto' | 'open' | 'closed'; selected: string | null; onSelect: (id: string) => void; onClose: () => void; onBack: () => void; live?: (part: PartDef) => [string, string][] }) {
  const part = parts.find((p) => p.id === selected) ?? null;
  const drive = part && isDrivePart(part.id) ? storage?.drives.find((d) => `drive:${d.name}` === part.id) : undefined;
  const enclosure = drive ? peripherals?.find((p) => p.drive === drive.name) : undefined;
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) scrollRef.current?.scrollTo({ top: 0 });
  }, [selected]);
  return (
    <aside id="parts-drawer" className="drawer" data-open={state === 'auto' ? 'auto' : String(open)} aria-label={`${host.name} parts`} aria-hidden={!open} inert={!open}>
      <div className="panel-head" style={{ minHeight: 56 }}>
        {/* Phones: the sheet can cover the stage bar, so it carries its own way back (CSS shows one at a time). */}
        <button type="button" className="btn btn-ghost btn-icon sheet-back" onClick={onBack} aria-label="Back to rack">
          <IconBack />
        </button>
        <div className="stack-sm gap-1 min-0">
          <h2 className="truncate" style={{ fontSize: 'var(--fs-md)' }}>{resolved.profile.name}</h2>
          <span className="xsmall muted truncate">
            {host.name} · {matchText(resolved, host)}
          </span>
        </div>
        <span className="spacer" />
        <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Hide parts list">
          <IconClose />
        </button>
      </div>
      <div ref={scrollRef} className="drawer-scroll" tabIndex={0} aria-label="Parts and details">
        {drive && storage ? <DrivePanel key={drive.name} drive={drive} storage={storage} connection={enclosure ? connectionRows(enclosure) : undefined} /> : part ? <PartDetails part={part} live={live?.(part)} /> : <p className="small muted">Select a part in the model or in the list.</p>}
        <PartsList parts={parts} selected={selected} onSelect={onSelect} />
        <SpecExport host={host} resolved={resolved} parts={parts} storage={storage} />
      </div>
    </aside>
  );
});

function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One-click spec sheet of the detected profile and drive layout; serials masked unless asked. */
function SpecExport({ host, resolved, parts, storage }: { host: HostView; resolved: ResolvedProfile; parts: PartDef[]; storage?: StorageReport }) {
  const [serials, setSerials] = useState(false);
  const id = useId();
  const input = { host, resolved, parts, storage };
  return (
    <section className="spec-export" aria-labelledby={`${id}-h`}>
      {/* A label, not a heading: the drawer's one level-3 heading is the selected part. */}
      <span id={`${id}-h`} className="small w-medium">
        Spec sheet
      </span>
      <label className="check small">
        <input type="checkbox" checked={serials} onChange={(e) => setSerials(e.target.checked)} />
        Include serial numbers
      </label>
      <div className="row-wrap gap-2">
        <button type="button" className="btn" onClick={() => download(specFileName(host, 'md'), 'text/markdown;charset=utf-8', specMarkdown(input, { includeSerials: serials }))}>
          <IconDownload width={16} height={16} />
          Markdown
        </button>
        <button type="button" className="btn" onClick={() => download(specFileName(host, 'json'), 'application/json', `${JSON.stringify(specJson(input, { includeSerials: serials }), null, 2)}\n`)}>
          <IconDownload width={16} height={16} />
          JSON
        </button>
      </div>
    </section>
  );
}

/** Flat equivalent of the 3D Inspector (2D mode or no WebGL): one card per part. */
export const PartsGrid = memo(function PartsGrid({ parts, selected, onSelect }: { parts: PartDef[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <div className="card-grid" role="list" aria-label="Part cards">
      {parts.map((p) => (
        <div role="listitem" key={p.id}>
          <button type="button" className="hw-card w-full" aria-pressed={selected === p.id} onClick={() => onSelect(p.id)}>
            <span className="xsmall muted">
              {kindLabel(p.kind)}
              {p.sub ? <span className="mono"> · {p.sub}</span> : null}
            </span>
            <strong className="truncate">
              {p.label}
              {p.count && p.count > 1 ? <span className="muted num"> ×{p.count}</span> : null}
            </strong>
            <span className="small muted truncate">{p.specs[0] ? `${p.specs[0][0]}: ${p.specs[0][1]}` : ' '}</span>
          </button>
        </div>
      ))}
    </div>
  );
});
