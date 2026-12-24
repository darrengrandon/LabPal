'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ARCHETYPES, archetypeInfo, type Archetype } from '@/lib/types';
import { bytesStr, pct } from '@/lib/format';
import { apiFetch, ApiError } from '../client';
import { Field, Notice, Skeleton, StatusLabel } from '../ui';
import { BrandMark } from '../icons';

type Discovery = {
  host: { id: string; name: string; archetype: Archetype; model: string; os: string; arch: string; ip: string; cpu: number; memTotal: number; temp: number | null };
  docker: boolean;
  storageRoot: string;
};

export function SetupWizard() {
  const router = useRouter();
  const [d, setD] = useState<Discovery | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [archetype, setArchetype] = useState<Archetype>('minipc');
  const [editing, setEditing] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<Discovery>('/api/setup')
      .then((r) => {
        setD(r);
        setName(r.host.name);
        setArchetype(r.host.archetype);
      })
      .catch((e: Error) => setErr(e.message));
  }, []);

  function clearField(key: string) {
    setFields((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function finish(e: FormEvent) {
    e.preventDefault();
    if (!d) return;
    if (!name.trim()) {
      setEditing(true);
      setFields((prev) => ({ ...prev, hostName: 'Name is required' }));
      return;
    }
    if (pw !== pw2) {
      setFields((prev) => ({ ...prev, password2: 'Passwords do not match' }));
      return;
    }
    setBusy(true);
    setErr(null);
    setFields({});
    try {
      await apiFetch('/api/setup', { method: 'POST', json: { password: pw, hostName: name.trim(), archetype } });
      router.replace('/');
      router.refresh();
    } catch (ex) {
      setErr((ex as Error).message);
      if (ex instanceof ApiError && ex.fields) setFields(ex.fields);
      setBusy(false);
    }
  }

  return (
    <main className="auth" id="main">
      <section className="panel auth-card" aria-labelledby="setup-h" style={{ width: 'min(520px, 100%)' }}>
        <div className="panel-head">
          <BrandMark />
          <h1 id="setup-h" style={{ fontSize: 'var(--fs-md)' }}>Set up LabPal</h1>
        </div>
        <form className="panel-body stack" onSubmit={finish}>
          {err ? <Notice tone="error">{err}</Notice> : null}
          {!d && !err ? (
            <Skeleton rows={4} />
          ) : d ? (
            <ul className="list panel" aria-label="Detected environment">
              <li className="list-row">
                <div className="stack-sm gap-0 min-0 grow">
                  <span className="truncate">
                    <strong>Detected:</strong> {d.host.model || name} · {archetypeInfo(archetype).label}
                  </span>
                  <span className="xsmall muted truncate">
                    <span className="mono">{name || d.host.name}</span> · {d.host.arch} · {bytesStr(d.host.memTotal)} RAM · CPU {pct(d.host.cpu, 0)}%
                  </span>
                </div>
                <button type="button" className="btn btn-ghost" aria-expanded={editing} aria-controls="setup-host-edit" onClick={() => setEditing((v) => !v)}>
                  {editing ? 'Done' : 'Edit'}
                </button>
              </li>
              {editing ? (
                <li id="setup-host-edit" className="panel-body stack-sm" style={{ borderBottom: 'var(--hair)' }}>
                  <Field label="Display name" htmlFor="su-name" error={fields.hostName}>
                    <input
                      id="su-name"
                      className="input"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        clearField('hostName');
                      }}
                      required
                      maxLength={80}
                      aria-invalid={fields.hostName ? true : undefined}
                    />
                  </Field>
                  <Field label="Hardware type" htmlFor="su-arch" hint={d.host.archetype === archetype ? 'Detected automatically' : undefined}>
                    <select id="su-arch" className="select" value={archetype} onChange={(e) => setArchetype(e.target.value as Archetype)}>
                      {ARCHETYPES.map((a) => (
                        <option key={a.id} value={a.id}>{a.label}</option>
                      ))}
                    </select>
                  </Field>
                </li>
              ) : null}
              <li className="list-row">
                <span className="grow">Docker socket</span>
                {d.docker ? <StatusLabel s="up" label="Connected" /> : <StatusLabel s="unknown" label="Not mounted" />}
              </li>
              <li className="list-row">
                <span className="grow min-0">
                  File hub root <span className="mono small break">{d.storageRoot}</span>
                </span>
                <StatusLabel s="up" label="Ready" />
              </li>
            </ul>
          ) : null}
          <div className="stack-sm">
            <p className="small muted">Set one admin password for the dashboard, files and Docker controls. The public status page stays open.</p>
            <Field label="Password" htmlFor="su-pw" error={fields.password} hint="At least 8 characters">
              <input
                id="su-pw"
                className="input"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={pw}
                onChange={(e) => {
                  setPw(e.target.value);
                  clearField('password');
                }}
                required
                aria-invalid={fields.password ? true : undefined}
              />
            </Field>
            <Field label="Repeat password" htmlFor="su-pw2" error={fields.password2}>
              <input
                id="su-pw2"
                className="input"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={pw2}
                onChange={(e) => {
                  setPw2(e.target.value);
                  clearField('password2');
                }}
                required
                aria-invalid={fields.password2 ? true : undefined}
              />
            </Field>
          </div>
          <div className="row">
            <span className="spacer" />
            <button type="submit" className="btn btn-primary" disabled={!d || busy}>{busy ? 'Finishing…' : 'Finish setup'}</button>
          </div>
        </form>
      </section>
    </main>
  );
}
