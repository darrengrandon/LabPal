'use client';
import type { HostView } from '@/lib/types';
import { archetypeInfo } from '@/lib/types';
import { bytes, pct, rate } from '@/lib/format';
import { StatusLabel } from '../ui';

export function hostLine(h: HostView) {
  return `${archetypeInfo(h.archetype).label}${h.model ? ` · ${h.model}` : ''}`;
}

export function MiniStats({ h }: { h: HostView }) {
  const t = h.telemetry;
  const mem = t && t.memTotal ? (t.memUsed / t.memTotal) * 100 : null;
  const [rx, rxu] = rate(t ? t.rx + t.tx : null);
  return (
    <div className="mini-stats">
      <div>
        <span className="stat-label">CPU</span>
        <span className="v">{pct(t?.cpu ?? null, 0)}<span className="muted">%</span></span>
      </div>
      <div>
        <span className="stat-label">Mem</span>
        <span className="v">{pct(mem, 0)}<span className="muted">%</span></span>
      </div>
      <div>
        <span className="stat-label">Temp</span>
        <span className="v">{t?.temp != null ? Math.round(t.temp) : '—'}<span className="muted">°C</span></span>
      </div>
      <div>
        <span className="stat-label">Net</span>
        <span className="v">{rx}<span className="muted"> {rxu}</span></span>
      </div>
    </div>
  );
}

export function CardGrid({ hosts, selectedId, onSelect }: { hosts: HostView[]; selectedId: string | null; onSelect: (id: string) => void }) {
  return (
    <div className="card-grid" role="list" aria-label="Hardware">
      {hosts.map((h) => (
        <div role="listitem" key={h.id}>
          <button type="button" className="hw-card" style={{ width: '100%' }} aria-pressed={selectedId === h.id} onClick={() => onSelect(h.id)}>
            <div className="row">
              <strong className="truncate">{h.name}</strong>
              <span className="spacer" />
              <StatusLabel s={h.status} />
            </div>
            <span className="small muted truncate">{hostLine(h)}</span>
            <MiniStats h={h} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function memParts(h: HostView) {
  const t = h.telemetry;
  if (!t) return { used: ['—', ''] as [string, string], total: '—' };
  return { used: bytes(t.memUsed), total: bytes(t.memTotal).join(' ') };
}
