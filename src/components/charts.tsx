import { memo } from 'react';
import type { MonitorStatus } from '@/lib/types';
import { dateTime, dateTimeUTC, ms } from '@/lib/format';
import { useHydrated } from './client';

/** Tiny response-time sparkline (SVG, currentColor). Gaps for failed checks. */
export const Sparkline = memo(function Sparkline({ values, label, width = 96, height = 24 }: { values: (number | null)[]; label: string; width?: number; height?: number }) {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length < 2) return <svg className="spark" width={width} height={height} role="img" aria-label={`${label}: not enough data`} />;
  const max = Math.max(...nums);
  const min = Math.min(...nums);
  const span = max - min || 1;
  const step = width / Math.max(1, values.length - 1);
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (v === null) {
      pen = false;
      return;
    }
    const x = i * step;
    const y = height - 2 - ((v - min) / span) * (height - 4);
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  });
  return (
    <svg className="spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label}: ${ms(min)} to ${ms(max)} ms`}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
    </svg>
  );
});

/** Heartbeat strip: one bar per check, status in aria-label and title. */
export const Beats = memo(function Beats({ beats, label }: { beats: { ts: number; status: MonitorStatus; latencyMs: number | null }[]; label: string }) {
  const up = beats.filter((b) => b.status === 'up').length;
  const hydrated = useHydrated();
  const fmtBeat = (ts: number) => (hydrated ? dateTime(ts) : `${dateTimeUTC(ts)} UTC`);
  return (
    <div className="beats" role="img" aria-label={`${label}: last ${beats.length} checks, ${up} up`}>
      {beats.map((b) => (
        <span key={b.ts} data-s={b.status} title={`${fmtBeat(b.ts)} · ${b.status}${b.latencyMs !== null ? ` · ${ms(b.latencyMs)} ms` : ''}`} />
      ))}
    </div>
  );
});

/** Line chart with hairline axes. Values in arbitrary units; nulls break the line. */
export const LineChart = memo(function LineChart({
  points,
  label,
  unit,
  height = 160,
  max: fixedMax,
}: {
  points: { ts: number; v: number | null }[];
  label: string;
  unit: string;
  height?: number;
  max?: number;
}) {
  const W = 600;
  const H = height;
  const vals = points.map((p) => p.v).filter((v): v is number => v !== null);
  const hydrated = useHydrated();
  if (vals.length < 2) return <p className="small muted">Not enough data yet.</p>;
  const max = fixedMax ?? niceCeil(Math.max(...vals) * 1.05);
  const t0 = points[0]!.ts;
  const t1 = points[points.length - 1]!.ts;
  const x = (ts: number) => ((ts - t0) / Math.max(1, t1 - t0)) * W;
  const y = (v: number) => (1 - v / (max || 1)) * H;
  let d = '';
  let pen = false;
  for (const p of points) {
    if (p.v === null) {
      pen = false;
      continue;
    }
    d += `${pen ? 'L' : 'M'}${x(p.ts).toFixed(1)} ${y(p.v).toFixed(1)}`;
    pen = true;
  }
  const ticks = [0, 0.5, 1].map((f) => f * max);
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  // Long ranges cross midnight: show the date on the left edge so the axis reads left to right.
  const fmt = hydrated ? dateTime : dateTimeUTC;
  const left = t1 - t0> 12 * 3600_000 ? fmt(t0).slice(5) : fmt(t0).slice(11);
  // The SVG stretches to the container (preserveAspectRatio="none"); labels are HTML so text never distorts.
  return (
    <div className="chart-wrap" role="img" aria-label={`${label}: average ${ms(avg)} ${unit}, max ${ms(Math.max(...vals))} ${unit}`}>
      <div className="chart-plot" style={{ height: H }}>
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" style={{ height: H }}>
          {ticks.map((t) => (
            <line key={t} x1={0} x2={W} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          ))}
          <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
        {ticks.map((t) => (
          <span key={t} className="chart-y" style={{ top: `${(y(t) / H) * 100}%` }} aria-hidden="true">
            {tickLabel(t)}
          </span>
        ))}
      </div>
      <div className="chart-x" aria-hidden="true">
        <span>{left}</span>
        <span>{fmt(t1).slice(11)}{hydrated ? '' : ' UTC'}</span>
      </div>
    </div>
  );
});

/** Rounds up to 1, 2, 2.5 or 5 times a power of ten, so axis ticks are round numbers. */
function niceCeil(v: number) {
  if (!(v> 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p>= v) return m * p;
  return 10 * p;
}

function tickLabel(t: number) {
  if (t === 0) return '0';
  return Number.isInteger(t) ? String(t) : t < 10 ? t.toFixed(1) : String(Math.round(t));
}
