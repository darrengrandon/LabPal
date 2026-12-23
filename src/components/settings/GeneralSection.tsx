'use client';
import { useState } from 'react';
import { apiFetch } from '../client';
import { Field, Notice } from '../ui';
import type { Settings } from './types';

export function GeneralSection({ s, refresh }: { s: Settings; refresh: () => Promise<void> }) {
  const [title, setTitle] = useState(s.statusTitle);
  const [description, setDescription] = useState(s.statusDescription);
  const [notes, setNotes] = useState(s.statusNotes);
  const [saved, setSaved] = useState<{ ok: boolean; text: string } | null>(null);
  // Optimistic checkbox state while the PATCH is in flight.
  const [actions, setActions] = useState<boolean | null>(null);
  const [linkLocal, setLinkLocal] = useState<boolean | null>(null);
  const save = async (body: Partial<Settings>, text: string) => {
    try {
      await apiFetch('/api/settings', { method: 'PATCH', json: body });
      setSaved({ ok: true, text });
      await refresh();
    } catch (e) {
      setSaved({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <section className="panel" aria-labelledby="gen-h">
      <div className="panel-head">
        <h2 id="gen-h">General</h2>
      </div>
      <div className="panel-body stack">
        {saved ? <Notice tone={saved.ok ? 'info' : 'error'}>{saved.text}</Notice> : null}
        <label className="check items-start">
          <input
            type="checkbox"
            checked={actions ?? s.dockerActions}
            onChange={async (e) => {
              const on = e.target.checked;
              setActions(on);
              await save({ dockerActions: on }, on ? 'Container actions enabled.' : 'Container actions disabled.');
              setActions(null);
            }}
            className="check-top"
          />
          <span>
            Allow container start, stop, restart and prune
            <span className="hint block">Off by default. Anyone signed in to LabPal can then control containers on this host.</span>
          </span>
        </label>
        <label className="check items-start">
          <input
            type="checkbox"
            checked={linkLocal ?? s.allowLinkLocal}
            onChange={async (e) => {
              const on = e.target.checked;
              setLinkLocal(on);
              await save({ allowLinkLocal: on }, on ? 'Link-local targets allowed.' : 'Link-local targets blocked.');
              setLinkLocal(null);
            }}
            className="check-top"
          />
          <span>
            Allow checks and alerts to reach link-local addresses
            <span className="hint block">Off by default. 169.254.x.x and fe80:: include cloud metadata services, which hand out credentials on cloud hosts. LAN, loopback and Tailscale addresses are always allowed.</span>
          </span>
        </label>
        <form
 className="row-wrap items-end-row"
 
 onSubmit={(e) => {
            e.preventDefault();
            void save({ statusTitle: title }, 'Status page title saved.');
          }}
       >
          <div style={{ flex: '1 1 240px' }}>
            <Field label="Public status page title" htmlFor="st-title">
              <input id="st-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required />
            </Field>
          </div>
          <button type="submit" className="btn">Save title</button>
          <a className="btn btn-ghost" href="/status" target="_blank" rel="noopener">Open /status</a>
        </form>
        <form
          className="row-wrap items-end-row"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ statusDescription: description }, description.trim() ? 'Status page description saved.' : 'Status page description removed.');
          }}
        >
          <div style={{ flex: '1 1 240px' }}>
            <Field label="Status page description" htmlFor="st-desc" hint="Shown under the title, e.g. what is monitored and where to report a problem. Up to 280 characters; leave empty for none.">
              <textarea id="st-desc" className="input" aria-describedby="st-desc-hint" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={280} />
            </Field>
          </div>
          <button type="submit" className="btn">Save description</button>
        </form>
        <form
          className="row-wrap items-end-row"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ statusNotes: notes }, notes.trim() ? 'Status page notice saved.' : 'Status page notice removed.');
          }}
        >
          <div style={{ flex: '1 1 240px' }}>
            <Field label="Status page notice" htmlFor="st-notes" hint="Shown at the top of the status page, e.g. planned work or a known problem. Up to 1000 characters; leave empty for none.">
              <textarea id="st-notes" className="input" aria-describedby="st-notes-hint" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
            </Field>
          </div>
          <button type="submit" className="btn">Save notice</button>
        </form>
        <dl className="small dl-grid">
          <dt className="muted">Storage root</dt>
          <dd className="mono break m-0">{s.storageRoot}</dd>
          <dt className="muted">Data directory</dt>
          <dd className="mono break m-0">{s.dataDir}</dd>
        </dl>
      </div>
    </section>
  );
}
