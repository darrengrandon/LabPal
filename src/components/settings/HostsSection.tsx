'use client';
import { useState, type FormEvent } from 'react';
import { ARCHETYPES, type HostView, type RackView } from '@/lib/types';
import { SWITCH_MODEL_OPTIONS } from '@/lib/hardware/catalog/network';
import { ago } from '@/lib/format';

const HAS_BAYS = new Set(['rack1u', 'rack2u', 'rack4u', 'nas', 'tower']);
import { apiFetch, useNow } from '../client';
import { ConfirmDialog, Empty, Field, Notice, Skeleton, StatusLabel } from '../ui';
import { RackSlots } from './RackEditor';
import { IconPlus, IconRack, IconTrash } from '../icons';
import { AddDeviceDrawer } from '../rack/AddDeviceDrawer';


export function HostsSection({ data, loading, refresh, serverNow }: { data?: { hosts: HostView[]; racks: RackView[] }; loading: boolean; refresh: () => Promise<void>; serverNow?: number }) {
  const now = useNow(15_000, serverNow);
  const [msg, setMsg] = useState<string | null>(null);
  const [removing, setRemoving] = useState<HostView | null>(null);
  const [rackOpen, setRackOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (url: string, body: Record<string, unknown>) => {
    setMsg(null);
    setBusy(true);
    try {
      await apiFetch(url, { method: 'PATCH', json: body });
      await refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const patch = (id: string, body: Record<string, unknown>) => send(`/api/hosts/${encodeURIComponent(id)}`, body);
  const patchRack = (id: string, body: Record<string, unknown>) => send(`/api/racks/${encodeURIComponent(id)}`, body);
  return (
    <section className="panel" aria-labelledby="hosts-h">
      <div className="panel-head">
        <h2 id="hosts-h">Hardware</h2>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => setAddOpen(true)}>
          <IconPlus />
          Add device
        </button>
        <button type="button" className="btn" onClick={() => setRackOpen((v) => !v)} aria-expanded={rackOpen}>
          <IconPlus />
          Add rack
        </button>
      </div>
      {msg ? <div className="panel-body"><Notice tone="error">{msg}</Notice></div> : null}
      {rackOpen ? <RackForm onDone={() => { setRackOpen(false); void refresh(); }} /> : null}
      {loading || !data ? (
        <div className="panel-body"><Skeleton rows={4} /></div>
      ) : data.hosts.length === 0 && data.racks.length === 0 ? (
        <Empty title="No hardware yet">This server appears within 15 seconds of starting. Add a rack here to place rack-mount servers.</Empty>
      ) : (
        <ul className="list">
          {data.racks.map((r) => (
            <li key={r.id} className="panel-body stack-sm" style={{ borderBottom: 'var(--hair)' }}>
              <div className="row-wrap">
                <span className="grow rack-title">
                  <strong>{r.name}</strong> <span className="muted small num">{r.width}″ · {r.units}U</span>
                </span>
                <div className="seg" role="group" aria-label={`${r.name} frame`}>
                  {(['19', '10'] as const).map((w) => (
                    <button key={w} type="button" aria-pressed={r.width === w} disabled={busy} onClick={() => r.width !== w && patchRack(r.id, { width: w })}>
                      {w}″
                    </button>
                  ))}
                </div>
                <button type="button" className="btn btn-ghost" aria-expanded={editing === r.id} aria-controls={`slots-${r.id}`} onClick={() => setEditing(editing === r.id ? null : r.id)}>
                  <IconRack />
                  Slots
                </button>
                <button type="button" className="btn btn-ghost" onClick={async () => { await apiFetch(`/api/racks/${r.id}`, { method: 'DELETE' }).catch(() => {}); void refresh(); }}>
                  <IconTrash />
                  Remove rack
                </button>
              </div>
              {editing === r.id ? <RackSlots rack={r} racks={data.racks} hosts={data.hosts} patch={patch} busy={busy} /> : null}
            </li>
          ))}
          {data.hosts.map((host) => {
            const rackable = ARCHETYPES.find((a) => a.id === host.archetype)?.rack;
            return (
              <li key={host.id} className="panel-body stack-sm" style={{ borderBottom: 'var(--hair)' }}>
                <div className="row-wrap">
                  <strong className="truncate">{host.name}</strong>
                  <StatusLabel s={host.status} />
                  <span className="xsmall muted">{host.source === 'local' ? 'this server' : host.source} · seen {ago(host.lastSeen, now)}</span>
                  <span className="spacer" />
                  {host.source === 'agent' ? (
                    <button type="button" className="btn btn-ghost" onClick={() => setRemoving(host)}>
                      <IconTrash />
                      Remove
                    </button>
                  ) : null}
                </div>
                <div className="grid-2">
                  <Field label="Name" htmlFor={`hn-${host.id}`}>
                    <input id={`hn-${host.id}`} className="input" defaultValue={host.name} maxLength={80} onBlur={(e) => e.target.value.trim() && e.target.value !== host.name && patch(host.id, { name: e.target.value.trim() })} />
                  </Field>
                  <Field label="3D model" htmlFor={`ha-${host.id}`}>
                    <select id={`ha-${host.id}`} className="select" value={host.archetype} onChange={(e) => patch(host.id, { archetype: e.target.value })}>
                      {ARCHETYPES.map((a) => (
                        <option key={a.id} value={a.id}>{a.label}</option>
                      ))}
                    </select>
                  </Field>
                  {HAS_BAYS.has(host.archetype) ? (
                    <Field label="Bay layout" htmlFor={`hb-${host.id}`}>
                      <select id={`hb-${host.id}`} className="select" value={host.bayLayout ?? ''} onChange={(e) => patch(host.id, { bayLayout: e.target.value || null })}>
                        <option value="">Auto</option>
                        <option value="35">3.5″</option>
                        <option value="25">2.5″</option>
                      </select>
                    </Field>
                  ) : null}
                  {host.archetype === 'switch' ? (
                    <Field label="Switch model" htmlFor={`hs-${host.id}`}>
                      <select id={`hs-${host.id}`} className="select" value={host.switchModel ?? ''} onChange={(e) => patch(host.id, { switchModel: e.target.value || null })}>
                        <option value="">Auto (detected)</option>
                        {SWITCH_MODEL_OPTIONS.map((o) => (
                          <option key={o.id} value={o.id}>{o.name}</option>
                        ))}
                      </select>
                    </Field>
                  ) : null}
                  {rackable ? (
                    <>
                      <Field label="Rack" htmlFor={`hr-${host.id}`}>
                        <select id={`hr-${host.id}`} className="select" value={host.rackId ?? ''} onChange={(e) => patch(host.id, { rackId: e.target.value || null })}>
                          <option value="">Automatic</option>
                          {data.racks.map((r) => (
                            <option key={r.id} value={r.id}>{r.name}</option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Slot (U, from bottom)" htmlFor={`hu-${host.id}`} hint={host.rackId ? undefined : 'Choose a rack first'}>
                        <input
                          key={`${host.rackId}-${host.rackU}`}
                          id={`hu-${host.id}`}
                          className="input mono"
                          type="number"
                          min={1}
                          max={52}
                          defaultValue={host.rackU ?? ''}
                          placeholder="auto"
                          disabled={!host.rackId}
                          aria-describedby={host.rackId ? undefined : `hu-${host.id}-hint`}
                          onBlur={(e) => {
                            const next = e.target.value ? Number(e.target.value) : null;
                            if (next !== host.rackU) void patch(host.id, { rackU: next });
                          }}
                        />
                      </Field>
                    </>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={!!removing}
        title="Remove host"
        body={<>Remove <strong>{removing?.name}</strong>? It reappears if its agent keeps pushing.</>}
        confirmLabel="Remove"
        danger
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (removing) await apiFetch(`/api/hosts/${encodeURIComponent(removing.id)}`, { method: 'DELETE' }).catch(() => {});
          setRemoving(null);
          void refresh();
        }}
      />
      <AddDeviceDrawer
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={() => {
          void refresh();
        }}
      />
    </section>
  );
}
function RackForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('Rack');
  const [width, setWidth] = useState<'19' | '10'>('19');
  const [units, setUnits] = useState(12);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      className="panel-body stack"
      style={{ borderBottom: 'var(--hair)' }}
      onSubmit={async (e: FormEvent) => {
        e.preventDefault();
        try {
          await apiFetch('/api/racks', { method: 'POST', json: { name, width, units } });
          onDone();
        } catch (ex) {
          setErr((ex as Error).message);
        }
      }}
   >
      {err ? <Notice tone="error">{err}</Notice> : null}
      <div className="grid-2">
        <Field label="Rack name" htmlFor="rk-name">
          <input id="rk-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
        </Field>
        <Field label="Width" htmlFor="rk-width">
          <select id="rk-width" className="select" value={width} onChange={(e) => setWidth(e.target.value as '19' | '10')}>
            <option value="19">19 inch</option>
            <option value="10">10 inch</option>
          </select>
        </Field>
        <Field label="Height (U)" htmlFor="rk-units">
          <input id="rk-units" className="input mono" type="number" min={4} max={52} value={units} onChange={(e) => setUnits(Number(e.target.value))} />
        </Field>
      </div>
      <div>
        <button type="submit" className="btn btn-primary">Create rack</button>
      </div>
    </form>
  );
}
