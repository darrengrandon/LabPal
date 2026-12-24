'use client';
import { useState } from 'react';
import { apiFetch } from '../client';
import { Field, Notice } from '../ui';
import { CURRENCIES } from '@/lib/power';
import type { Settings } from './types';

/** Optional electricity price: turns the Rack page's energy figures into running costs. */
export function PowerSection({ s, refresh }: { s: Settings; refresh: () => Promise<void> }) {
  const [price, setPrice] = useState(s.power.pricePerKwh === null ? '' : String(s.power.pricePerKwh));
  const [currency, setCurrency] = useState(s.power.currency);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | undefined>();
  const save = async (pricePerKwh: number | null) => {
    try {
      await apiFetch('/api/settings', { method: 'PATCH', json: { power: { pricePerKwh, currency } } });
      setMsg({ ok: true, text: pricePerKwh === null ? 'Electricity price cleared. The Rack page shows energy only.' : 'Electricity price saved.' });
      await refresh();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <section className="panel" aria-labelledby="power-h">
      <div className="panel-head">
        <h2 id="power-h">Power cost</h2>
      </div>
      <div className="panel-body stack">
        <p className="small muted">Optional. With a price per kWh, the Rack page shows daily, monthly and yearly cost per device and for the rack, from measured draw where a sensor reports it and an estimate otherwise.</p>
        {msg ? <Notice tone={msg.ok ? 'info' : 'error'}>{msg.text}</Notice> : null}
        <form
          className="row-wrap items-end-row"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const v = price.trim().replace(',', '.');
            if (v === '') return void save(null);
            const n = Number(v);
            if (!Number.isFinite(n) || n < 0 || n > 10) return setError('Enter a price between 0 and 10 per kWh');
            setError(undefined);
            void save(n);
          }}
        >
          <div style={{ flex: '1 1 180px' }}>
            <Field label="Price per kWh" htmlFor="power-price" error={error} hint="Leave empty to show energy only">
              <input id="power-price" className="input num" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0.28" aria-invalid={!!error} aria-describedby={error ? 'power-price-err' : 'power-price-hint'} />
            </Field>
          </div>
          <div style={{ flex: '0 1 140px' }}>
            <Field label="Currency" htmlFor="power-cur">
              <select id="power-cur" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <button type="submit" className="btn">
            Save price
          </button>
        </form>
      </div>
    </section>
  );
}
