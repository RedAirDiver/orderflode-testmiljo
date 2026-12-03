// Orderdetaljen är dold i Prognosflöde (ingen route pekar hit).
import { useEffect, useState } from 'react';
import { api, FLOW, STATUS, fmtDate, fmtKr, fmtNum, fmtTime, go } from '../lib.js';
import { SeverityBadge, StatusBadge } from '../components/Shared.jsx';

export default function OrderDetail({ id, notify, refresh }) {
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => { api.order(id).then(setOrder).catch((e) => setError(e.message)); }, [id]);

  async function save(patch, msg) {
    try {
      const o = await api.updateOrder(id, patch);
      setOrder(o);
      refresh();
      if (msg) notify(msg);
    } catch (e) {
      notify(e.message);
    }
  }

  async function resolve(index) {
    const warnings = order.warnings.filter((_, i) => i !== index);
    const patch = { warnings };
    if (!warnings.length && order.status === 'deviation') patch.status = 'parsed';
    await save(patch, 'Avvikelsen markerad som åtgärdad');
  }

  async function remove() {
    if (!window.confirm(`Ta bort order ${order.orderNumber ?? ''}? Det går inte att ångra.`)) return;
    await api.deleteOrder(id);
    refresh();
    notify('Ordern togs bort');
    go('/ordrar');
  }

  if (error) return <div className="alert alert-error">{error} <a href="#/ordrar">Tillbaka till ordrar</a></div>;
  if (!order) return <div className="card empty">Laddar…</div>;

  const flowIndex = FLOW.indexOf(order.status === 'deviation' ? 'parsed' : order.status);
  return (
    <>
      <div className="page-head">
        <div>
          <a className="back" href="#/ordrar">← Ordrar</a>
          <h1>Order {order.orderNumber ?? '(saknar nummer)'}</h1>
          <p>{order.customer ?? 'Okänd kund'} · inläst från {order.source} ({order.fileName}) · {fmtTime(order.createdAt)}</p>
        </div>
        <div className="head-actions">
          <StatusBadge status={order.status} />
          {order.status !== 'rejected' && <button className="btn" onClick={() => save({ status: 'rejected' }, 'Ordern avvisades')}>Avvisa</button>}
          <button className="btn btn-danger-text" onClick={remove}>Ta bort</button>
        </div>
      </div>

      <div className="stack">
        <div className="card">
          <div className="card-head"><h2>Status</h2><span className="meta">Klicka för att flytta ordern i flödet</span></div>
          <div className="stepper">
            {FLOW.map((s, i) => (
              <button key={s} className={order.status === s ? 'on' : i < flowIndex ? 'done' : ''} onClick={() => save({ status: s }, `Status: ${STATUS[s].label}`)}>
                {i + 1}. {STATUS[s].label}
              </button>
            ))}
          </div>
        </div>

        {order.warnings.length > 0 && (
          <div className="card">
            <div className="card-head"><h2>Avvikelser</h2><span className="meta">{order.warnings.length} st</span></div>
            <div className="dev-list">
              {order.warnings.map((w, i) => (
                <div className="dev-item" key={i}>
                  <SeverityBadge severity={w.severity} />
                  <div className="title">{w.message}</div>
                  <button className="btn btn-sm" onClick={() => resolve(i)}>Markera åtgärdad</button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="card">
          <div className="card-head"><h2>Orderhuvud</h2></div>
          <div className="meta-grid">
            <div><span>Ordernummer</span><strong>{order.orderNumber ?? '–'}</strong></div>
            <div><span>Kund</span><strong>{order.customer ?? '–'}</strong></div>
            <div><span>Kundnummer</span><strong>{order.customerNumber ?? '–'}</strong></div>
            <div><span>Orderdatum</span><strong>{fmtDate(order.orderDate, { year: true })}</strong></div>
            <div><span>Önskad leverans</span><strong>{fmtDate(order.deliveryDate, { year: true })}</strong></div>
            <div><span>Referens</span><strong>{order.reference ?? '–'}</strong></div>
            <div><span>Valuta</span><strong>{order.currency}</strong></div>
            <div><span>Ordervärde</span><strong>{fmtKr(order.total)}</strong></div>
          </div>
        </div>

        <div className="card">
          <div className="card-head"><h2>Orderrader</h2><span className="meta">{order.lines.length} rader</span></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>#</th><th>Artikel</th><th>Benämning</th><th className="num">Antal</th><th className="num">Á-pris</th><th className="num">Summa</th><th>Leverans</th><th>Kontroll</th></tr></thead>
              <tbody>
                {order.lines.map((l) => (
                  <tr key={l.id ?? l.lineNo}>
                    <td className="muted">{l.lineNo}</td>
                    <td><strong>{l.sku ?? '–'}</strong></td>
                    <td>{l.description}</td>
                    <td className="num">{fmtNum(l.quantity)}</td>
                    <td className="num">{l.unitPrice === null ? '–' : fmtNum(l.unitPrice)}</td>
                    <td className="num">{fmtKr(l.lineTotal)}</td>
                    <td>{fmtDate(l.deliveryDate ?? order.deliveryDate)}</td>
                    <td><span className={`badge ${l.flags?.length ? 'flag-bad' : 'flag-ok'}`}>{l.flags?.length ? l.flags.join(', ') : 'Matchad'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
