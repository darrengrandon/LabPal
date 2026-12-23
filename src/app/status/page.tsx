import { getDb } from '@/server/db';
import { getSetting } from '@/server/db/settings';
import { statusPageData } from '@/server/queries';
import { dateUTC, duration, ms, pct } from '@/lib/format';
import { LocalTime } from '@/components/LocalTime';
import { BrandMark, IconDown, IconUp, IconWarn, IconWrench, IconClock } from '@/components/icons';
import { ThemeToggle } from '@/components/ThemeToggle';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Status',
  alternates: { types: { 'application/rss+xml': [{ url: '/status/rss.xml', title: 'Incidents feed' }], 'application/atom+xml': [{ url: '/api/status/feed?format=atom', title: 'Incidents feed (Atom)' }] } },
};

const LABEL = { up: 'Operational', down: 'Down', pending: 'Degraded', maintenance: 'Maintenance' } as const;
const ICON = { up: IconUp, down: IconDown, pending: IconWarn, maintenance: IconWrench } as const;
const S = { up: 'up', down: 'down', pending: 'degraded', maintenance: 'maintenance' } as const;

export default function StatusPage() {
  const db = getDb();
  const title = getSetting(db, 'statusTitle');
  const description = getSetting(db, 'statusDescription');
  const notes = getSetting(db, 'statusNotes');
  const { monitors, incidents } = statusPageData(db);
  const anyDown = monitors.some((m) => m.status === 'down');
  const anyDegraded = monitors.some((m) => m.status === 'pending');
  const overall = monitors.length === 0 ? null : anyDown ? 'down' : anyDegraded ? 'degraded' : 'up';
  const OverallIcon = overall === 'down' ? IconDown : overall === 'degraded' ? IconWarn : IconUp;
  return (
    <main className="status-page" id="main">
      <header className="row">
        <BrandMark />
        <h1 style={{ fontSize: 'var(--fs-lg)' }}>{title}</h1>
        <span className="spacer" />
        <ThemeToggle />
      </header>
      {description ? <p className="muted pre-line">{description}</p> : null}
      {notes ? (
        <section className="panel panel-body stack-sm" aria-labelledby="notice-h">
          <h2 id="notice-h" className="small">Notice</h2>
          <p className="pre-line m-0">{notes}</p>
        </section>
      ) : null}

      {overall ? (
        <section className="panel panel-body row" aria-label="Overall status">
          <span className="status" data-s={overall} style={{ fontSize: 'var(--fs-md)' }}>
            <OverallIcon />
            {overall === 'up' ? 'All systems operational' : overall === 'down' ? 'Some systems are down' : 'Some systems are degraded'}
          </span>
        </section>
      ) : (
        <section className="panel">
          <div className="empty">
            <strong>No public monitors</strong>
            <p>Mark a monitor as public to list it here.</p>
          </div>
        </section>
      )}

      {monitors.length ? (
        <section className="panel" aria-labelledby="svc-h">
          <div className="panel-head">
            <h2 id="svc-h">Services</h2>
            <span className="spacer" />
            <span className="xsmall muted">last 30 days</span>
          </div>
          <ul className="list">
            {monitors.map((m) => {
              const Icon = ICON[m.status];
              return (
                <li key={m.id} className="panel-body stack-sm">
                  <div className="row-wrap">
                    <strong className="truncate">{m.name}</strong>
                    <span className="status" data-s={S[m.status]}>
                      <Icon />
                      {LABEL[m.status]}
                    </span>
                    <span className="spacer" />
                    <span className="num small muted">{m.latencyMs !== null ? `${ms(m.latencyMs)} ms · ` : ''}{m.uptime30 === null ? '—' : `${pct(m.uptime30, 2)}%`} uptime</span>
                  </div>
                  <div className="days" role="img" aria-label={`${m.name} daily uptime, last 30 days: ${m.days.filter((d) => d.status === 'down').length} days with outages`}>
                    {m.days.map((d) => (
                      <span key={d.day} data-s={d.status} title={`${dateUTC(d.day)} (UTC) · ${d.uptime === null ? 'no data' : `${pct(d.uptime, 2)}%`}`} />
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section className="panel" aria-labelledby="inc-h">
        <div className="panel-head">
          <h2 id="inc-h">Incidents, last 14 days</h2>
        </div>
        {incidents.length === 0 ? (
          <div className="empty">
            <strong>No incidents</strong>
          </div>
        ) : (
          <ul className="list">
            {incidents.map((i) => (
              <li key={i.id} className="list-row wrap">
                <span style={{ flex: '1 1 200px' }}>{i.monitorName}</span>
                <LocalTime ts={i.startedAt} className="num small muted" />
                {i.resolvedAt ? (
                  <span className="status" data-s="up"><IconUp />Resolved after {duration((i.resolvedAt - i.startedAt) / 1000)}</span>
                ) : (
                  <span className="status" data-s="down"><IconClock />Ongoing</span>
                )}
                {i.note ? <p className="small pre-line w-full">{i.note}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <footer className="row xsmall muted">
        <span>Powered by LabPal</span>
        <span className="spacer" />
        <a href="/status/rss.xml">Incidents feed (RSS)</a>
        <a href="/api/status/feed?format=atom">Atom</a>
      </footer>
    </main>
  );
}
