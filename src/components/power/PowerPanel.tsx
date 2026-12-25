'use client';
import Link from 'next/link';
import { memo, useMemo } from 'react';
import type { HostView } from '@/lib/types';
import { kwh, money, rackPower, type PowerSettings } from '@/lib/power';
import { TableWrap } from '../ui';

/** Draw and running cost per device and for the whole rack: a table, the accessible form. */
export const PowerPanel = memo(function PowerPanel({ hosts, power }: { hosts: HostView[]; power: PowerSettings }) {
  const { rows, total } = useMemo(() => rackPower(hosts, power), [hosts, power]);
  const priced = power.pricePerKwh !== null;
  const c = (n: number | null) => (n === null ? '—' : money(n, power.currency));
  return (
    <section className="panel" aria-labelledby="power-h">
      <div className="panel-head">
        <h2 id="power-h">Power</h2>
        <span className="spacer" />
        <span className="xsmall muted num">{priced ? `${money(power.pricePerKwh!, power.currency)} / kWh` : 'No price set'}</span>
      </div>
      <TableWrap label="Cost per device, scrollable">
        <table className="table power-table">
          <caption className="sr-only">Power draw and running cost per device{priced ? '' : ' (energy only, no price set)'}</caption>
          <thead>
            <tr>
              <th scope="col">Device</th>
              <th scope="col" className="num">Draw</th>
              <th scope="col" className="num">{priced ? 'Day' : 'Per day'}</th>
              <th scope="col" className="num">{priced ? 'Month' : 'Per month'}</th>
              <th scope="col" className="num">{priced ? 'Year' : 'Per year'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row" className="truncate">{r.name}</th>
                <td className="num">
                  {r.power ? (
                    <>
                      {Math.round(r.power.watts)} W{r.power.source === 'estimated' ? <span className="muted"> est.</span> : null}
                    </>
                  ) : (
                    <span className="muted">Off</span>
                  )}
                </td>
                <td className="num">{r.cost ? (priced ? c(r.cost.day) : kwh(r.cost.kwhDay)) : '—'}</td>
                <td className="num">{r.cost ? (priced ? c(r.cost.month) : kwh(r.cost.kwhMonth)) : '—'}</td>
                <td className="num">{r.cost ? (priced ? c(r.cost.year) : kwh(r.cost.kwhYear)) : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Rack</th>
              <td className="num">{Math.round(total.watts)} W</td>
              <td className="num">{priced ? c(total.cost.day) : kwh(total.cost.kwhDay)}</td>
              <td className="num">{priced ? c(total.cost.month) : kwh(total.cost.kwhMonth)}</td>
              <td className="num">{priced ? c(total.cost.year) : kwh(total.cost.kwhYear)}</td>
            </tr>
          </tfoot>
        </table>
      </TableWrap>
      <p className="xsmall muted panel-body">
        {total.estimated ? `${total.estimated} of ${rows.length} ${rows.length === 1 ? 'device is' : 'devices are'} estimated from class, load and drives; ` : ''}
        {total.measured ? `${total.measured} measured by a power sensor. ` : ''}
        {priced ? (
          <>
            Change the <Link href="/settings#power-h">electricity price</Link>.
          </>
        ) : (
          <>
            Set an <Link href="/settings#power-h">electricity price</Link> per kWh to see costs.
          </>
        )}
      </p>
    </section>
  );
});
