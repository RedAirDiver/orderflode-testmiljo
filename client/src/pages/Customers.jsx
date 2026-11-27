import { useEffect, useMemo, useState } from 'react';
import { api, fmtDate, fmtKr, fmtNum, go } from '../lib.js';
import { FcStatusBadge } from './Forecast.jsx';

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9åäö]/g, '');

// Kunder från både prognoser och ordrar. Samma kund känns igen på
// kundnummer, annars på namn (eller vårt lev.nr för prognoser utan namn).
export default function Customers({ version }) {
  const [orders, setOrders] = useState(null);
  const [forecasts, setForecasts] = useState(null);
  useEffect(() => {
    api.orders({ limit: 5000 }).then(setOrders).catch(() => setOrders([]));
    api.forecasts().then(setForecasts).catch(() => setForecasts([]));
  }, [version]);

  const customers = useMemo(() => {
    const map = new Map();
    const keyFor = ({ number, name, supplier }) => (number ? `nr:${number}` : name ? `namn:${norm(name)}` : supplier ? `lev:${supplier}` : 'okänd');
    const get = (key) => {
      if (!map.has(key)) map.set(key, { key, name: null, number: null, supplier: null, sources: new Set(), orders: 0, value: 0, orderDev: 0, lastOrder: null, forecasts: 0, latest: null });
      return map.get(key);
    };
    for (const f of forecasts ?? []) {
      const c = get(keyFor({ number: f.customerNumber, name: f.customer, supplier: f.supplierNumber }));
      c.name ??= f.customer;
      c.number ??= f.customerNumber;
      c.supplier ??= f.supplierNumber;
      c.sources.add(f.source);
      c.forecasts += 1;
      // Listan kommer nyast först – första träffen är senaste prognosen
      if (!c.latest) c.latest = f;
    }
    for (const o of orders ?? []) {
      const byNr = o.customerNumber && map.has(`nr:${o.customerNumber}`) ? `nr:${o.customerNumber}` : null;
      const byName = [...map.values()].find((c) => c.name && norm(c.name) === norm(o.customer))?.key;
      const c = get(byNr ?? byName ?? keyFor({ number: o.customerNumber, name: o.customer }));
      c.name ??= o.customer;
      c.number ??= o.customerNumber;
      c.sources.add(o.source);
      c.orders += 1;
      c.value += o.total ?? 0;
      c.orderDev += o.status === 'deviation' ? 1 : 0;
      if (!c.lastOrder || o.createdAt > c.lastOrder) c.lastOrder = o.createdAt;
    }
    return [...map.values()].sort((a, b) => (b.latest?.totals?.quantity ?? 0) - (a.latest?.totals?.quantity ?? 0) || b.value - a.value);
  }, [orders, forecasts]);

  const loading = orders === null || forecasts === null;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Kunder</h1>
          <p>Kunder som identifierats i inlästa prognoser och ordrar. Kopplas till kundregistret i affärssystemet i nästa steg.</p>
        </div>
      </div>
      <div className="card">
        {loading ? <div className="empty">Laddar…</div> : customers.length === 0 ? <div className="empty">Inga kunder ännu. Importera prognoser eller ordrar under <a href="#/import">Filimport</a>.</div> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Kund</th><th>Kundnr</th><th>Vårt lev.nr</th><th>Källor</th>
                  <th className="num">Prognoser</th><th>Senaste prognos</th><th className="num">Artiklar</th><th className="num">Prognosvolym</th><th>Status</th>
                  <th className="num">Ordrar</th><th className="num">Ordervärde</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => {
                  const f = c.latest;
                  const open = () => (f ? go(`/prognoser/${f.id}`) : go(`/ordrar?q=${encodeURIComponent(c.name ?? '')}`));
                  return (
                    <tr key={c.key} className="clickable" onClick={open}>
                      <td><strong>{c.name ?? (c.supplier ? `Okänd kund (lev.nr ${c.supplier})` : 'Okänd kund')}</strong></td>
                      <td>{c.number ?? '–'}</td>
                      <td>{c.supplier ?? '–'}</td>
                      <td>{[...c.sources].filter(Boolean).join(', ')}</td>
                      <td className="num">{c.forecasts || '–'}</td>
                      <td>{f ? fmtDate(f.forecastDate, { year: true }) : '–'}</td>
                      <td className="num">{f ? fmtNum(f.totals?.articles) : '–'}</td>
                      <td className="num">{f ? fmtNum(Math.round(f.totals?.quantity ?? 0)) : '–'}</td>
                      <td>{f ? <FcStatusBadge status={f.status} /> : c.orderDev ? <span className="badge sev-medium">{c.orderDev} orderavvikelser</span> : '–'}</td>
                      <td className="num">{c.orders || '–'}</td>
                      <td className="num">{c.orders ? fmtKr(c.value) : '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
