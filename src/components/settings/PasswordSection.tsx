'use client';
import { useState } from 'react';
import { apiFetch, ApiError, signOut } from '../client';
import { Field, Notice } from '../ui';
import { IconLogout } from '../icons';


export function PasswordSection() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  return (
    <section className="panel" aria-labelledby="pw-h">
      <div className="panel-head">
        <h2 id="pw-h">Account</h2>
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-ghost"
          onClick={signOut}
       >
          <IconLogout />
          Sign out
        </button>
      </div>
      <form
        className="panel-body stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg(null);
          setFields({});
          try {
            await apiFetch('/api/auth/password', { method: 'POST', json: { current, next } });
            setMsg({ ok: true, text: 'Password changed. Other sessions are signed out.' });
            setCurrent('');
            setNext('');
          } catch (ex) {
            setMsg({ ok: false, text: (ex as Error).message });
            if (ex instanceof ApiError && ex.fields) setFields(ex.fields);
          }
        }}
     >
        {msg ? <Notice tone={msg.ok ? 'info' : 'error'}>{msg.text}</Notice> : null}
        <div className="grid-2">
          <Field label="Current password" htmlFor="pw-cur" error={fields.current}>
            <input id="pw-cur" className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          </Field>
          <Field label="New password" htmlFor="pw-new" error={fields.next} hint="At least 8 characters">
            <input id="pw-new" className="input" type="password" autoComplete="new-password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} required />
          </Field>
        </div>
        <div>
          <button type="submit" className="btn btn-primary">Change password</button>
        </div>
      </form>
    </section>
  );
}
