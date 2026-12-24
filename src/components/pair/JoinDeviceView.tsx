'use client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { collectBrowserFacts, describeBrowserDevice, readHighEntropyHints, type BrowserDeviceFacts } from '@/lib/browser-device';
import { formatPairCode, normalizePairCode } from '@/lib/pair-code';
import { archetypeInfo } from '@/lib/types';
import { apiFetch, useHydrated } from '../client';
import { Field, Notice, StatusLabel } from '../ui';
import { BrandMark } from '../icons';
import { ThemeToggle } from '../ThemeToggle';

type LinkedHost = {
  id: string;
  name: string;
  model: string;
  os: string;
  archetype: string;
  ip: string;
};

type Props = {
  initialCode: string;
};

let cachedBaseFacts: BrowserDeviceFacts | null = null;
function getBaseFacts(): BrowserDeviceFacts {
  if (!cachedBaseFacts) cachedBaseFacts = collectBrowserFacts();
  return cachedBaseFacts;
}

export function JoinDeviceView({ initialCode }: Props) {
  const hydrated = useHydrated();
  const normalizedInitial = normalizePairCode(initialCode);
  const [code, setCode] = useState(normalizedInitial ? formatPairCode(normalizedInitial) : initialCode.trim());
  const [displayName, setDisplayName] = useState('');
  const [hints, setHints] = useState<Partial<Pick<BrowserDeviceFacts, 'uaModel' | 'uaPlatform' | 'uaPlatformVersion' | 'uaArch'>>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [linked, setLinked] = useState<LinkedHost | null>(null);

  useEffect(() => {
    let live = true;
    void readHighEntropyHints().then((res) => {
      if (live && Object.keys(res).length > 0) setHints(res);
    });
    return () => {
      live = false;
    };
  }, []);

  const facts: BrowserDeviceFacts | null = hydrated ? { ...getBaseFacts(), ...hints } : null;
  const summary = facts ? describeBrowserDevice(facts) : null;
  const validCode = normalizePairCode(code);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!validCode) {
      setErr('Enter a valid 6-character pairing code.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const currentFacts = { ...collectBrowserFacts(), ...hints };
      const res = await apiFetch<{ ok: true; hostId: string; host: LinkedHost }>('/api/pair/browser', {
        method: 'POST',
        json: {
          code: validCode,
          displayName: displayName.trim(),
          ...currentFacts,
        },
      });
      setLinked(res.host);
    } catch (ex) {
      setErr((ex as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth" id="main">
      <section className="panel auth-card" aria-labelledby="join-h">
        <div className="panel-head">
          <BrandMark />
          <h1 id="join-h" style={{ fontSize: 'var(--fs-md)' }}>Link this device</h1>
          <span className="spacer" />
          <ThemeToggle />
        </div>

        <div className="panel-body stack">
          {linked ? (
            <div className="stack">
              <StatusLabel s="up" label="Device linked" />
              <p className="small muted">
                This device is now registered in LabPal.
              </p>
              <dl className="small dl-grid">
                <dt className="muted">Name</dt>
                <dd className="mono m-0">{linked.name}</dd>
                <dt className="muted">Type</dt>
                <dd className="m-0">{archetypeInfo(linked.archetype).label}</dd>
                {linked.os ? (
                  <>
                    <dt className="muted">OS</dt>
                    <dd className="m-0">{linked.os}</dd>
                  </>
                ) : null}
                {linked.model ? (
                  <>
                    <dt className="muted">Details</dt>
                    <dd className="break m-0">{linked.model}</dd>
                  </>
                ) : null}
              </dl>
              <div className="row-wrap">
                <Link className="btn" href="/">Open Rack</Link>
                <Link className="small muted" href="/status">Public status page</Link>
              </div>
            </div>
          ) : (
            <form className="stack" onSubmit={submit}>
              <p className="small muted">
                Enter the 6-character code shown in LabPal to link this device with no SSH required.
              </p>
              {err ? <Notice tone="error">{err}</Notice> : null}

              <Field label="Pairing code" htmlFor="join-code" hint="Codes expire after 10 minutes and work once.">
                <input
                  id="join-code"
                  className="input mono pair-code-input"
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="one-time-code"
                  spellCheck={false}
                  maxLength={10}
                  placeholder="A7K-9M2"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  required
                />
              </Field>

              <Field label="Display name (optional)" htmlFor="join-name">
                <input
                  id="join-name"
                  className="input"
                  type="text"
                  maxLength={80}
                  placeholder={summary?.defaultName ?? 'My phone or tablet'}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </Field>

              <section className="panel panel-body stack-sm" aria-label="Detected device facts">
                <span className="label">Reported by this browser</span>
                <dl className="small dl-grid">
                  <dt className="muted">OS</dt>
                  <dd className="m-0">{summary?.os ?? 'Detecting…'}</dd>
                  <dt className="muted">Device</dt>
                  <dd className="m-0">{summary ? `${summary.deviceLabel} (${summary.deviceClassLabel})` : 'Detecting…'}</dd>
                  <dt className="muted">Screen</dt>
                  <dd className="mono m-0">{summary ? (summary.screen || 'Unavailable') : 'Detecting…'}</dd>
                  <dt className="muted">Timezone</dt>
                  <dd className="mono m-0">{summary ? (summary.timezone || 'Unavailable') : 'Detecting…'}</dd>
                </dl>
              </section>

              <button type="submit" className="btn btn-primary" disabled={busy || !validCode}>
                {busy ? 'Linking…' : 'Link this device'}
              </button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
