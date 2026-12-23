import type { MonitorStatus } from '@/lib/types';
import { dateTime, ms } from '@/lib/format';

/** Tiny response-time sparkline (SVG, currentColor). Gaps for failed checks. */
export function Sparkline({ values, label, width = 96, height = 24 }: { values: (number | null)[]; label: string; width?: number; height?: number }) {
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
}

/** Heartbeat strip: one bar per check, status in aria-label and title. */
export function Beats({ beats, label }: { beats: { ts: number; status: MonitorStatus; latencyMs: number | null }[]; label: string }) {
  const up = beats.filter((b) => b.status === 'up').length;
  return (
    <div className="beats" role="img" aria-label={`${label}: last ${beats.length} checks, ${up} up`}>
      {beats.map((b) => (
        <span key={b.ts} data-s={b.status} title={`${dateTime(b.ts)} · ${b.status}${b.latencyMs !== null ? ` · ${ms(b.latencyMs)} ms` : ''}`} />
      ))}
    </div>
  );
}

/** Line chart with hairline axes. Values in arbitrary units; nulls break the line. */
export function LineChart({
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
  const pad = { l: 40, r: 8, t: 8, b: 20 };
  const vals = points.map((p) => p.v).filter((v): v is number => v !== null);
  if (vals.length < 2) return <p className="small muted">Not enough data yet.</p>;
  const max = fixedMax ?? Math.max(...vals) * 1.1;
  const t0 = points[0]!.ts;
  const t1 = points[points.length - 1]!.ts;
  const x = (ts: number) => pad.l + ((ts - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / (max || 1)) * (H - pad.t - pad.b);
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
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${label}: average ${ms(avg)} ${unit}, max ${ms(Math.max(...vals))} ${unit}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="var(--text-muted)" fontFamily="var(--font-mono)">
            {ms(t)}
          </text>
        </g>
      ))}
      <text x={pad.l} y={H - 4} fontSize="10" fill="var(--text-muted)" fontFamily="var(--font-mono)">
        {dateTime(t0).slice(11)}
      </text>
      <text x={W - pad.r} y={H - 4} fontSize="10" textAnchor="end" fill="var(--text-muted)" fontFamily="var(--font-mono)">
        {dateTime(t1).slice(11)}
      </text>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
