'use client';
import { useEffect, useRef } from 'react';
import type { HostView } from '@/lib/types';
import type { PartDef, PartKind, ResolvedProfile } from '@/lib/hardware/registry';
import { archetypeInfo } from '@/lib/types';
import { IconClose } from '../icons';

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
};

export const kindLabel = (k: PartKind) => KIND_LABEL[k];

export function matchText(r: ResolvedProfile, host: HostView) {
  if (r.level === 'exact') return `Matched model: ${r.profile.name}`;
  if (r.level === 'series') return `Matched series: ${r.profile.name}`;
  return `Generic ${archetypeInfo(host.archetype).label.toLowerCase()} model`;
}

/** Published specs of one part, plus any live rows the caller adds (task 39). */
export function PartDetails({ part, live }: { part: PartDef; live?: [string, string][] }) {
  const rows = [...(live ?? []), ...part.specs];
  return (
    <section className="stack-sm" aria-labelledby={`part-h-${part.id}`}>
      <div className="stack-sm gap-0">
        <span className="label">{kindLabel(part.kind)}</span>
        <h3 id={`part-h-${part.id}`} className="part-title">
          {part.label}
          {part.count && part.count > 1 ? <span className="muted num"> ×{part.count}</span> : null}
        </h3>
      </div>
      {rows.length ? (
        <dl className="small dl-grid">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="muted">{k}</dt>
              <dd className="break">{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="small muted">No published specs for this part on a generic model.</p>
      )}
    </section>
  );
}

export function PartsList({ parts, selected, onSelect }: { parts: PartDef[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <ul className="list panel" aria-label="All parts">
      {parts.map((p) => (
        <li key={p.id}>
          <button type="button" className="list-row" aria-pressed={selected === p.id} onClick={() => onSelect(p.id)}>
            <span className="stack-sm gap-0 min-0 grow">
              <span className="truncate">{p.label}</span>
              <span className="xsmall muted">{kindLabel(p.kind)}</span>
            </span>
            {p.count && p.count > 1 ? <span className="xsmall muted num">×{p.count}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Drawer shown while inspecting: what was matched, the selected part, then every part. */
export function PartsDrawer({ host, resolved, open, selected, onSelect, onClose, live }: { host: HostView; resolved: ResolvedProfile; open: boolean; selected: string | null; onSelect: (id: string) => void; onClose: () => void; live?: (part: PartDef) => [string, string][] }) {
  const part = resolved.profile.parts.find((p) => p.id === selected) ?? null;
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) scrollRef.current?.scrollTo({ top: 0 });
  }, [selected]);
  return (
    <aside id="parts-drawer" className="drawer" data-open={open} aria-label={`${host.name} parts`} aria-hidden={!open} inert={!open}>
      <div className="panel-head" style={{ minHeight: 56 }}>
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
        {part ? <PartDetails part={part} live={live?.(part)} /> : <p className="small muted">Select a part in the model or in the list.</p>}
        <PartsList parts={resolved.profile.parts} selected={selected} onSelect={onSelect} />
      </div>
    </aside>
  );
}

/** Flat equivalent of the 3D Inspector (2D mode or no WebGL): one card per part. */
export function PartsGrid({ parts, selected, onSelect }: { parts: PartDef[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <div className="card-grid" role="list" aria-label="Part cards">
      {parts.map((p) => (
        <div role="listitem" key={p.id}>
          <button type="button" className="hw-card w-full" aria-pressed={selected === p.id} onClick={() => onSelect(p.id)}>
            <span className="xsmall muted">{kindLabel(p.kind)}</span>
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
}
