'use client';
import { memo } from 'react';
import type { HostView } from '@/lib/types';
import { archetypeInfo } from '@/lib/types';
import { hostStatusInfo } from '@/lib/host-status';
import { pct, rate } from '@/lib/format';
import { useHydrated, useNow } from '../client';
import { StatusLabel } from '../ui';

export function hostLine(h: HostView) {
  return `${archetypeInfo(h.archetype).label}${h.model ? ` · ${h.model}` : ''}`;
}

function MiniStats({ h }: { h: HostView }) {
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
        <span className="v">
          {t?.temp != null ? <>{Math.round(t.temp)}<span className="muted">°C</span></> : <span className="muted xsmall" title="Unavailable on this host">Unavailable</span>}
        </span>
      </div>
      <div>
        <span className="stat-label">Net</span>
        <span className="v">{rx}<span className="muted"> {rxu}</span></span>
      </div>
    </div>
  );
}

export const CardGrid = memo(function CardGrid({ hosts, selectedId, onSelect, serverNow }: { hosts: HostView[]; selectedId: string | null; onSelect: (id: string) => void; serverNow?: number }) {
  const hydrated = useHydrated();
  const now = useNow(5000, serverNow);
  return (
    <div className="card-grid" role="list" aria-label="Hardware">
      {hosts.map((h) => {
        const st = hostStatusInfo(h, now, { utc: !hydrated });
        return (
          <div role="listitem" key={h.id}>
            <button type="button" className="hw-card w-full" aria-pressed={selectedId === h.id} onClick={() => onSelect(h.id)}>
              <div className="row">
                <strong className="truncate">{h.name}</strong>
                <span className="spacer" />
                <StatusLabel s={st.kind} label={st.badge} />
              </div>
              {st.reason ? <span className="xsmall muted break">{st.reason}</span> : null}
              <span className="small muted truncate">{hostLine(h)}</span>
              <MiniStats h={h} />
            </button>
          </div>
        );
      })}
    </div>
  );
});
