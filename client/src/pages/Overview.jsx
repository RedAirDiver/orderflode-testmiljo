import { useEffect, useState } from 'react';
import { api, fmtKr, fmtDate, fmtMoney, isoWeek, go } from '../lib.js';
import { Dropzone, IntakeChart, Kpi, SeverityBadge, StatusBadge, StatusOverview } from '../components/Shared.jsx';
import { IconSearch, IconUpload } from '../components/Icons.jsx';

export default function Overview({ stats, version, queue }) {
  const [orders, setOrders] = useState([]);
  const [q, setQ] = useState('');
  const [now] = useState(() => new Date());

  useEffect(() => { api.orders({ limit: 7 }).then(setOrders).catch(() => {}); }, [version]);

  const dateLine = `Vecka ${isoWeek(now)} · ${now.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · uppdaterad ${now.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}`;
  const recentQueue = queue.items.filter((i) => i.result).slice(-3).reverse();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Översikt</h1>
          <p>{dateLine}</p>
        </div>
        <div className="head-actions">
          <form className="search" onSubmit={(e) => { e.preventDefault(); go(`/ordrar?q=${encodeURIComponent(q)}`); }}>
            <IconSearch size={16} />
            <input placeholder="Sök order, kund eller artikel" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Sök" />
          </form>
          <a className="btn btn-primary" href="#/import"><IconUpload size={16} /> Importera filer</a>
        </div>
      </div>

      {!stats ? <div className="card empty">Laddar…</div> : (
        <div className="stack">
          <div className="grid grid-4">
            <Kpi label="Öppna ordrar" value={stats.openOrders} sub={`+${stats.newLast7Days} senaste 7 dagarna`} tone="up" />
            <Kpi label="Tolkade utan avvikelse" value={stats.parseRate === null ? '–' : `${String(stats.parseRate).replace('.', ',')} %`} sub={`${stats.totalLines} orderrader inlästa`} />
            <Kpi label="Öppna avvikelser" value={stats.deviations.total} sub={`${stats.deviations.high} med hög prioritet`} tone={stats.deviations.total ? 'danger' : undefined} />
            <Kpi label={`Prognos orderingång v${stats.intake.filter((b) => b.forecast)[0]?.week}–${stats.intake.at(-1)?.week}`} value={fmtMoney(stats.forecastValue)} sub="glidande medel, 4 veckor" />
          </div>

          <div className="grid grid-2">
            <div className="card">
              <div className="card-head"><h2>Orderstatus</h2><span className="meta">{stats.openOrders} öppna ordrar</span></div>
              <StatusOverview byStatus={stats.byStatus} onPick={(s) => go(`/ordrar?status=${s}`)} />
            </div>
            <div className="card">
              <div className="card-head"><h2>Avvikelser att hantera</h2><a href="#/avvikelser">Visa alla {stats.deviations.total}</a></div>
              {stats.deviations.top.length === 0 ? <div className="empty">Inga avvikelser just nu.</div> : (
                <div className="dev-list">
                  {stats.deviations.top.map((d, i) => (
                    <div className="dev-item" key={i}>
                      <SeverityBadge severity={d.severity} />
                      <div>
                        <div className="title">{d.message}</div>
                        <div className="sub">{d.orderNumber ?? 'Utan ordernr'} · {d.customer ?? 'Okänd kund'} · {d.source}</div>
                      </div>
                      <a className="btn btn-sm" href={`#/ordrar/${d.orderId}`}>Åtgärda</a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-2">
            <div className="card"><IntakeChart intake={stats.intake} currentWeek={stats.week} /></div>
            <div className="card">
              <div className="card-head"><h2>Importera filer</h2><a href="#/import">Öppna importen</a></div>
              <Dropzone compact onFiles={(files) => { queue.enqueueFiles(files); go('/import'); }} />
              <div style={{ marginTop: 12 }}>
                {recentQueue.length === 0 && <p className="muted" style={{ fontSize: 12 }}>Inga filer importerade i den här sessionen.</p>}
                {recentQueue.map((it) => (
                  <div key={it.id} className="queue-item" style={{ gridTemplateColumns: '58px 1fr', padding: '8px 0', border: 0 }}>
                    <span className="chip" style={{ justifyContent: 'center' }}>{it.label}</span>
                    <div>
                      <div className="q-top"><span className="q-name">{it.name}</span><span className={`q-state ${it.state === 'done' ? '' : 'bad'}`} style={{ fontSize: 13 }}>{it.state === 'done' ? 'Klar' : 'Stoppad'}</span></div>
                      <div className="progress" style={{ margin: '4px 0' }}><span style={{ width: '100%', background: it.state === 'done' ? undefined : 'var(--danger)' }} /></div>
                      <div className="q-msg">{summary(it.result)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h2>Senaste ordrar</h2><a href="#/ordrar">Alla ordrar</a></div>
            <OrderTable orders={orders} />
            <p className="foot-note">Testdata. Kopplas till affärssystemet i nästa steg.</p>
          </div>
        </div>
      )}
    </>
  );
}

export function summary(result) {
  if (!result) return '';
  if (result.status === 'stopped') return result.message;
  if (result.kind === 'forecast') {
    const rows = result.forecasts.reduce((n, f) => n + f.lines.length, 0);
    const arts = result.forecasts.reduce((n, f) => n + f.totals.articles, 0);
    const dev = result.forecasts.reduce((n, f) => n + f.warnings.filter((w) => w.severity !== 'low').length, 0);
    return `Prognos · ${arts} artiklar, ${rows} rader · ${dev ? `${dev} avvikelser` : 'inga avvikelser'}`;
  }
  const lines = result.orders.reduce((n, o) => n + o.lines.length, 0);
  const warn = result.orders.reduce((n, o) => n + o.warnings.length, 0);
  return `${lines} orderrader${result.orders.length > 1 ? ` i ${result.orders.length} ordrar` : ''} · ${warn ? `${warn} avvikelser` : 'inga avvikelser'}`;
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
