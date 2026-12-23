'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ARCHETYPES, type Archetype } from '@/lib/types';
import { bytesStr, pct } from '@/lib/format';
import { apiFetch, ApiError } from '../client';
import { Field, Notice, Skeleton, StatusLabel } from '../ui';
import { BrandMark } from '../icons';

type Discovery = {
  host: { id: string; name: string; archetype: Archetype; model: string; os: string; arch: string; ip: string; cpu: number; memTotal: number; temp: number | null };
  docker: boolean;
  storageRoot: string;
};

const STEPS = ['Discover', 'This machine', 'Admin password'];

export function SetupWizard() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Discovery | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [archetype, setArchetype] = useState<Archetype>('minipc');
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

  async function finish(e: FormEvent) {
    e.preventDefault();
    if (pw !== pw2) {
      setFields({ password2: 'Passwords do not match' });
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await apiFetch('/api/setup', { method: 'POST', json: { password: pw, hostName: name, archetype } });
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
          <span className="spacer" />
          <span className="xsmall muted num">Step {step + 1} of {STEPS.length}</span>
        </div>
        <ol className="row" style={{ listStyle: 'none', margin: 0, padding: 'var(--s-3) var(--s-4) 0', gap: 'var(--s-2)' }} aria-label="Setup steps">
          {STEPS.map((s, i) => (
            <li key={s} className="xsmall" style={{ flex: 1, borderTop: `2px solid ${i <= step ? 'var(--text)' : 'var(--line)'}`, paddingTop: 6, color: i <= step ? 'var(--text)' : 'var(--text-muted)' }} aria-current={i === step ? 'step' : undefined}>
              {s}
            </li>
          ))}
        </ol>
        <div className="panel-body stack">
          {err ? <Notice tone="error">{err}</Notice> : null}
          {step === 0 ? (
            <>
              <p className="small muted">LabPal looked at this machine. Nothing to configure by hand: no YAML, no database server.</p>
              {!d && !err ? (
                <Skeleton rows={4} />
              ) : d ? (
                <ul className="list panel">
                  <li className="list-row">
                    <span style={{ flex: 1 }}>Host <span className="mono">{d.host.name}</span></span>
                    <StatusLabel s="up" label="Found" />
                  </li>
                  <li className="list-row">
                    <span style={{ flex: 1 }}>
                      Hardware <span className="muted small">{d.host.model || 'unknown model'} · {d.host.arch} · {bytesStr(d.host.memTotal)} RAM · CPU {pct(d.host.cpu, 0)}%</span>
                    </span>
                  </li>
                  <li className="list-row">
                    <span style={{ flex: 1 }}>Docker socket</span>
                    {d.docker ? <StatusLabel s="up" label="Connected" /> : <StatusLabel s="unknown" label="Not mounted" />}
                  </li>
                  <li className="list-row">
                    <span style={{ flex: 1, minWidth: 0 }}>
                      File hub root <span className="mono small break">{d.storageRoot}</span>
                    </span>
                    <StatusLabel s="up" label="Ready" />
                  </li>
                </ul>
              ) : null}
              <div className="row">
                <span className="spacer" />
                <button type="button" className="btn btn-primary" disabled={!d} onClick={() => setStep(1)}>
                  Continue
                </button>
              </div>
            </>
          ) : step === 1 ? (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) setStep(2);
              }}
            >
              <p className="small muted">This machine appears in the 3D view. Pick the shape that matches it; you can change it later.</p>
              <Field label="Display name" htmlFor="su-name">
                <input id="su-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
              </Field>
              <Field label="Hardware type" htmlFor="su-arch" hint={d?.host.archetype === archetype ? 'Detected automatically' : undefined}>
                <select id="su-arch" className="select" value={archetype} onChange={(e) => setArchetype(e.target.value as Archetype)}>
                  {ARCHETYPES.map((a) => (
                    <option key={a.id} value={a.id}>{a.label}</option>
                  ))}
                </select>
              </Field>
              <div className="row">
                <button type="button" className="btn" onClick={() => setStep(0)}>Back</button>
                <span className="spacer" />
                <button type="submit" className="btn btn-primary">Continue</button>
              </div>
            </form>
          ) : (
            <form className="stack" onSubmit={finish}>
              <p className="small muted">One admin password protects the dashboard, files and Docker controls. The public status page stays open.</p>
              <Field label="Password" htmlFor="su-pw" error={fields.password} hint="At least 8 characters">
                <input id="su-pw" className="input" type="password" autoComplete="new-password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} required />
              </Field>
              <Field label="Repeat password" htmlFor="su-pw2" error={fields.password2}>
                <input id="su-pw2" className="input" type="password" autoComplete="new-password" minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} required aria-invalid={fields.password2 ? true : undefined} />
              </Field>
              <div className="row">
                <button type="button" className="btn" onClick={() => setStep(1)}>Back</button>
                <span className="spacer" />
                <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Finishing…' : 'Finish setup'}</button>
              </div>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
