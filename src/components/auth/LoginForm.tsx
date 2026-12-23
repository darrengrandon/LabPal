'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '../client';
import { Field, Notice } from '../ui';
import { BrandMark } from '../icons';

export function LoginForm() {
  const router = useRouter();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await apiFetch('/api/auth/login', { method: 'POST', json: { password: pw } });
      router.replace('/');
      router.refresh();
    } catch (ex) {
      setErr((ex as Error).message);
      setBusy(false);
    }
  }
  return (
    <main className="auth" id="main">
      <form className="panel auth-card" onSubmit={submit} aria-labelledby="login-h">
        <div className="panel-head">
          <BrandMark />
          <h1 id="login-h" style={{ fontSize: 'var(--fs-md)' }}>Sign in to LabPal</h1>
        </div>
        <div className="panel-body stack">
          {err ? <Notice tone="error">{err}</Notice> : null}
          <Field label="Password" htmlFor="login-pw">
            <input id="login-pw" className="input" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required autoFocus />
          </Field>
          <button type="submit" className="btn btn-primary" disabled={busy || !pw}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <a className="small muted" href="/status">Public status page</a>
        </div>
      </form>
    </main>
  );
}
