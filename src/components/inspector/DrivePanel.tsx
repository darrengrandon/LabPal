'use client';
import Link from 'next/link';
import { useState } from 'react';
import { capacityStr, driveKindLabel, driveMounts, holdsFilesRoot, maskSerial, powerOn, raidLevel } from '@/lib/hardware/drives';
import type { FolderCategory, MountScan } from '@/lib/hardware/scan';
import { SMART_REASON_TEXT } from '@/lib/hardware/smart';
import type { StorageDrive, StorageReport } from '@/lib/hardware/storage';
import { bytesStr, pct } from '@/lib/format';
import { Meter, StatusLabel } from '../ui';
import { IconFolder } from '../icons';

const CATEGORY: Record<FolderCategory, string> = { docker: 'Docker', media: 'Media', backups: 'Backups', os: 'System', files: 'File hub', home: 'Home', other: 'Other' };
const SKIPPED: Record<NonNullable<MountScan['skipped']>, string> = {
  pseudo: 'System filesystem, not scanned',
  network: 'Network share, not scanned so a slow server cannot stall LabPal',
  denied: 'LabPal cannot read this mount',
  missing: 'Mount not found',
};

function Rows({ rows, numeric }: { rows: [string, string][]; numeric?: boolean }) {
  return (
    <dl className="small dl-grid">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="muted">{k}</dt>
          <dd className={numeric ? 'num break' : 'break'}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Health({ d }: { d: StorageDrive }) {
  const h = d.health;
  if (!h || !h.available)
    return (
      <section className="stack-sm gap-1" aria-label="Drive health">
        <span className="label">Health</span>
        <StatusLabel s="unknown" label="S.M.A.R.T. unavailable" />
        <p className="xsmall muted">{h ? SMART_REASON_TEXT[h.reason] : 'Not reported by this host'}.</p>
        {d.temp !== null ? <Rows rows={[['Temperature', `${d.temp.toFixed(0)} °C`]]} numeric /> : null}
      </section>
    );
  const rows: [string, string][] = [];
  const temp = d.temp ?? h.temp;
  if (temp !== null) rows.push(['Temperature', `${temp.toFixed(0)} °C`]);
  if (h.hours !== null) rows.push(['Powered on', powerOn(h.hours)]);
  if (h.cycles !== null) rows.push(['Power cycles', h.cycles.toLocaleString('en-US')]);
  if (h.wear !== null) rows.push(['Endurance used', `${h.wear} %`]);
  if (h.spare !== null) rows.push(['Spare', `${h.spare} %`]);
  if (h.reallocated !== null) rows.push(['Reallocated sectors', String(h.reallocated)]);
  if (h.pending !== null) rows.push(['Pending sectors', String(h.pending)]);
  if (h.uncorrectable !== null) rows.push(['Uncorrectable', String(h.uncorrectable)]);
  if (h.mediaErrors !== null) rows.push(['Media errors', String(h.mediaErrors)]);
  return (
    <section className="stack-sm gap-1" aria-label="Drive health">
      <span className="label">Health</span>
      {h.passed === false ? <StatusLabel s="down" label="S.M.A.R.T. reports failing" /> : h.passed ? <StatusLabel s="up" label="S.M.A.R.T. passed" /> : <StatusLabel s="unknown" label="No overall S.M.A.R.T. verdict" />}
      {rows.length ? <Rows rows={rows} numeric /> : null}
    </section>
  );
}

function Breakdown({ scan }: { scan: MountScan }) {
  const at = (partial: boolean) => (partial ? 'at least ' : '');
  return (
    <section className="stack-sm gap-1" aria-label={`What fills ${scan.mount}`}>
      <span className="label">
        What fills <span className="mono">{scan.mount}</span>
      </span>
      {scan.skipped ? (
        <p className="xsmall muted">{SKIPPED[scan.skipped]}.</p>
      ) : (
        <ul className="stack-sm gap-0 small" aria-label={`Largest folders on ${scan.mount}`}>
          {scan.folders.map((f) => (
            <li key={f.name} className="row">
              <span className="mono truncate">{f.name}</span>
              <span className="xsmall muted">{CATEGORY[f.category]}</span>
              <span className="spacer" />
              <span className="num">
                {at(f.partial)}
                {f.denied && !f.bytes ? 'no access' : bytesStr(f.bytes)}
              </span>
            </li>
          ))}
          {scan.rest.bytes > 0 ? (
            <li className="row">
              <span className="muted">Everything else</span>
              <span className="spacer" />
              <span className="num">
                {at(scan.rest.partial)}
                {bytesStr(scan.rest.bytes)}
              </span>
            </li>
          ) : null}
        </ul>
      )}
      {scan.partial && !scan.skipped ? <p className="xsmall muted">The scan stopped at its time or size limit; totals are lower bounds.</p> : null}
    </section>
  );
}

/** Storage panel for one physical drive: identity, health, usage, partitions, what fills it. */
/** `connection`: how an external drive is attached (enclosure ids, bus and speed, port). */
export function DrivePanel({ drive: d, storage, connection }: { drive: StorageDrive; storage: StorageReport; connection?: [string, string][] | undefined }) {
  const [reveal, setReveal] = useState(false);
  const { mounts, arrays } = driveMounts(d, storage);
  const scans = (storage.scans ?? []).filter((s) => mounts.some((m) => m.mount === s.mount));
  const files = holdsFilesRoot(mounts, storage);
  const id = `part-h-drive-${d.name}`;
  const ident: [string, string][] = [
    ['Device', d.device],
    ['Brand', d.brand ?? 'Not reported'],
    ['Interface', d.interface],
    ['Capacity', capacityStr(d.size)],
  ];
  if (d.removable) ident.push(['Removable', 'Yes']);
  return (
    <section className="stack-sm" aria-labelledby={id}>
      <div className="stack-sm gap-0">
        <span className="label">Storage · {driveKindLabel(d.kind)}</span>
        <h3 id={id} className="part-title break">
          {d.model || d.name}
        </h3>
      </div>
      <Rows rows={ident} />
      {connection?.length ? (
        <section className="stack-sm gap-1" aria-label="Connection">
          <span className="label">Connection</span>
          <Rows rows={connection} />
        </section>
      ) : null}
      <div className="row small wrap">
        <span className="muted">Serial</span>
        <span className="mono num" aria-live="polite">
          {d.serial ? (reveal ? d.serial : maskSerial(d.serial)) : 'Not reported'}
        </span>
        <span className="spacer" />
        {d.serial ? (
          <button type="button" className="btn btn-ghost" aria-pressed={reveal} onClick={() => setReveal((r) => !r)}>
            {reveal ? 'Hide serial' : 'Show serial'}
          </button>
        ) : null}
      </div>
      <Health d={d} />
      <section className="stack-sm gap-1" aria-label="Space">
        <span className="label">Space</span>
        {mounts.length ? (
          mounts.map((m) => {
            const total = m.used !== null && m.available !== null ? m.used + m.available : null;
            const used = total ? (m.used! / total) * 100 : null;
            return (
              <div key={`${m.via}${m.mount}`} className="stack-sm gap-1">
                <div className="row small wrap">
                  <span className="mono truncate">{m.mount}</span>
                  <span className="xsmall muted">{m.via}</span>
                  <span className="spacer" />
                  {total ? (
                    <span className="num">
                      {bytesStr(m.used)} used · {bytesStr(m.available)} free
                    </span>
                  ) : (
                    <span className="muted">Usage not reported</span>
                  )}
                </div>
                {used !== null ? <Meter value={used} label={`${m.mount}: ${pct(used, 0)} % used`} /> : null}
              </div>
            );
          })
        ) : (
          <p className="xsmall muted">Nothing on this drive is mounted.</p>
        )}
        {arrays.map((a) => (
          <p key={a.name} className="xsmall muted">
            Member of {a.name} ({raidLevel(a.level)}, {a.members.length} members{a.degraded ? ', degraded' : ''})
          </p>
        ))}
      </section>
      {d.partitions.length ? (
        <div className="table-wrap">
          <table className="table small">
            <caption className="label">Partitions</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Filesystem</th>
                <th scope="col">Mount</th>
                <th scope="col" className="num">
                  Size
                </th>
              </tr>
            </thead>
            <tbody>
              {d.partitions.map((p) => (
                <tr key={p.name}>
                  <td className="mono">
                    {p.name}
                    {p.label ? <span className="muted"> {p.label}</span> : null}
                  </td>
                  <td>{p.raid ? `RAID (${p.raid})` : (p.fsType ?? '—')}</td>
                  <td className="mono break">{p.mount ?? '—'}</td>
                  <td className="num">{capacityStr(p.size)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {scans.map((s) => (
        <Breakdown key={s.mount} scan={s} />
      ))}
      {files ? (
        <Link className="btn" href="/files">
          <IconFolder />
          Open in Files
        </Link>
      ) : null}
    </section>
  );
}
