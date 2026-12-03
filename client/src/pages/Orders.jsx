// Ordersidan är dold i Prognosflöde (ingen route pekar hit). Den finns kvar
// för när ordrar ska läsas in igen.
import { useEffect, useState } from 'react';
import { api, STATUS, fmtDate, fmtKr, go } from '../lib.js';
import { StatusBadge } from '../components/Shared.jsx';
import { IconSearch, IconUpload } from '../components/Icons.jsx';

const FILTERS = ['', 'received', 'parsed', 'deviation', 'confirmed', 'in_production', 'picking', 'shipped', 'rejected'];

export default function Orders({ query, version, stats }) {
  const status = query.status ?? '';
  const [q, setQ] = useState(query.q ?? '');
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => { setQ(query.q ?? ''); }, [query.q]);
  useEffect(() => {
    const t = setTimeout(() => {
      api.orders({ status, q }).then((o) => { setOrders(o); setError(null); }).catch((e) => setError(e.message));
    }, 200);
    return () => clearTimeout(t);
  }, [status, q, version]);

  const setFilter = (s) => go(`/ordrar?${new URLSearchParams({ ...(s && { status: s }), ...(q && { q }) })}`);
  const count = (s) => (s ? stats?.byStatus[s] ?? 0 : stats?.totalOrders ?? 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Ordrar</h1>
          <p>Alla inlästa ordrar i testmiljön. Klicka på en order för att se rader, avvikelser och ändra status.</p>
        </div>
        <a className="btn btn-primary" href="#/import"><IconUpload size={16} /> Importera orderfiler</a>
      </div>
      <div className="card">
        <div className="filter-row">
          <div className="filter-chips">
            {FILTERS.map((s) => (
              <button key={s || 'all'} className={status === s ? 'on' : ''} onClick={() => setFilter(s)}>
                {s ? STATUS[s].label : 'Alla'}<small>{count(s)}</small>
              </button>
            ))}
          </div>
          <label className="search">
            <IconSearch size={16} />
            <input placeholder="Sök order, kund, fil eller artikel" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Sök ordrar" />
          </label>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        {orders === null ? <div className="empty">Laddar…</div> : <OrderTable orders={orders} />}
      </div>
    </>
  );
}

export function OrderTable({ orders }) {
  if (!orders.length) return <div className="empty">Inga ordrar ännu – importera en fil eller prova exempelfilerna under Filimport.</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Order</th><th>Kund</th><th>Källa</th><th className="num">Rader</th><th className="num">Värde</th><th>Önskad leverans</th><th>Status</th></tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id} className="clickable" onClick={() => go(`/ordrar/${o.id}`)}>
              <td><a className="order-link" href={`#/ordrar/${o.id}`} onClick={(e) => e.stopPropagation()}>{o.orderNumber ?? '–'}</a></td>
              <td>{o.customer ?? <span className="muted">Okänd</span>}</td>
              <td>{o.source}</td>
              <td className="num">{o.lineCount}</td>
              <td className="num">{fmtKr(o.total)}</td>
              <td>{fmtDate(o.deliveryDate)}</td>
              <td><StatusBadge status={o.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
