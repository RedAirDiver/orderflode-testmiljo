import { useEffect, useMemo, useState } from 'react';
import { api, fmtDate, fmtKr, go } from '../lib.js';

export default function Customers({ version }) {
  const [orders, setOrders] = useState(null);
  useEffect(() => { api.orders({ limit: 5000 }).then(setOrders); }, [version]);

  const customers = useMemo(() => {
    const map = new Map();
    for (const o of orders ?? []) {
      const key = o.customer ?? 'Okänd kund';
      const c = map.get(key) ?? { name: key, number: o.customerNumber, orders: 0, value: 0, deviations: 0, sources: new Set(), last: null };
      c.orders += 1;
      c.value += o.total ?? 0;
      c.deviations += o.status === 'deviation' ? 1 : 0;
      c.sources.add(o.source);
      if (!c.last || o.createdAt > c.last) c.last = o.createdAt;
      c.number ??= o.customerNumber;
      map.set(key, c);
    }
    return [...map.values()].sort((a, b) => b.value - a.value);
  }, [orders]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Kunder</h1>
          <p>Kunder som identifierats i inlästa ordrar. Kopplas till kundregistret i affärssystemet i nästa steg.</p>
        </div>
      </div>
      <div className="card">
        {orders === null ? <div className="empty">Laddar…</div> : customers.length === 0 ? <div className="empty">Inga kunder ännu.</div> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Kund</th><th>Kundnr</th><th>Källor</th><th className="num">Ordrar</th><th className="num">Avvikelser</th><th className="num">Ordervärde</th><th>Senast</th></tr></thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.name} className="clickable" onClick={() => go(`/ordrar?q=${encodeURIComponent(c.name)}`)}>
                    <td><strong>{c.name}</strong></td>
                    <td>{c.number ?? '–'}</td>
                    <td>{[...c.sources].join(', ')}</td>
                    <td className="num">{c.orders}</td>
                    <td className="num">{c.deviations || '–'}</td>
                    <td className="num">{fmtKr(c.value)}</td>
                    <td>{fmtDate(c.last?.slice(0, 10))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
