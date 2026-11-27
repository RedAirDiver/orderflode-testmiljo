import { useEffect, useMemo, useState } from 'react';
import { api, fmtDate, fmtNum, fmtPeriod, FC_STATUS, SEVERITY } from '../lib.js';
import { IntakeChart, Kpi, SeverityBadge } from '../components/Shared.jsx';
import { IconSearch, IconUpload } from '../components/Icons.jsx';

export const FcStatusBadge = ({ status }) => <span className={`badge ${FC_STATUS[status]?.cls ?? ''}`}>{FC_STATUS[status]?.label ?? status}</span>;

const PAGE = 120;

export default function Forecast({ stats, version }) {
  const [group, setGroup] = useState('month');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [customer, setCustomer] = useState('');
  const [q, setQ] = useState('');
  const [onlyDev, setOnlyDev] = useState(false);
  const [onlyShared, setOnlyShared] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [sev, setSev] = useState('');

  useEffect(() => {
    api.forecastSummary(group).then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message));
  }, [group, version]);

  const rows = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return data.articles
      .filter((a) => !customer || a.byCustomer[customer])
      .filter((a) => !needle || [a.sku, a.description, a.supplierSku].some((v) => v?.toLowerCase().includes(needle)))
      .filter((a) => !onlyDev || a.deviationLines > 0)
      .filter((a) => !onlyShared || a.customerCount > 1)
      .map((a) => {
        const periods = customer ? a.byCustomer[customer] : a.periods;
        const total = Object.values(periods).reduce((n, v) => n + v, 0);
        return { ...a, periods, total };
      })
      .sort((x, y) => y.total - x.total);
  }, [data, customer, q, onlyDev, onlyShared]);

  const periodTotals = useMemo(() => {
    const t = {};
    for (const a of rows) for (const [p, v] of Object.entries(a.periods)) t[p] = (t[p] ?? 0) + v;
    return t;
  }, [rows]);

  const devs = (data?.deviations ?? []).filter((d) => !sev || d.severity === sev);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Prognoser</h1>
          <p>Sammanställning av kundernas senaste prognoser per artikel och period. Varje ny prognos jämförs med kundens förra – ändringar, försenade rader och kort varsel flaggas som avvikelser.</p>
        </div>
        <a className="btn btn-primary" href="#/import"><IconUpload size={16} /> Importera prognoser</a>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>Kunde inte hämta prognoser: {error}</div>}
      {!data ? (!error && <div className="card empty">Laddar…</div>) : data.customers.length === 0 ? (
        <div className="card empty">Inga prognoser inlästa ännu. Gå till <a href="#/import">Filimport</a> och släpp kundernas prognosfiler (XML, Excel eller PDF).</div>
      ) : (
        <div className="stack">
          <div className="grid grid-4">
            <Kpi label="Kunder med prognos" value={data.totals.customers} sub={`${data.totals.forecasts} prognoser inlästa`} />
            <Kpi label="Artiklar" value={fmtNum(data.totals.articles)} sub={`${data.totals.sharedArticles} finns hos flera kunder`} />
            <Kpi label="Prognosvolym" value={fmtNum(Math.round(data.totals.quantity))} sub={`${fmtDate(data.totals.from, { year: true })} – ${fmtDate(data.totals.to, { year: true })}`} />
            <Kpi label="Avvikelser" value={data.totals.high + data.totals.medium} sub={`${data.totals.high} med hög prioritet`} tone={data.totals.high ? 'danger' : undefined} />
          </div>

          <div className="card">
            <div className="card-head"><h2>Kundernas senaste prognoser</h2><span className="meta">Klicka för detaljer och jämförelse</span></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Kund</th><th>Prognosdatum</th><th>Fil</th><th className="num">Artiklar</th><th className="num">Rader</th><th className="num">Volym</th><th>Horisont</th><th className="num">Versioner</th><th>Avvikelser</th><th>Status</th></tr></thead>
                <tbody>
                  {data.customers.map((c) => {
                    const hi = c.warnings.filter((w) => w.severity === 'high').length;
                    const med = c.warnings.filter((w) => w.severity === 'medium').length;
                    return (
                      <tr key={c.forecastId} className="clickable" onClick={() => { window.location.hash = `/prognoser/${c.forecastId}`; }}>
                        <td><strong>{c.name}</strong>{c.sites.length > 0 && <div className="muted" style={{ fontSize: 11 }}>{c.sites.length} mottagare</div>}</td>
                        <td>{fmtDate(c.forecastDate, { year: true })}</td>
                        <td><span className="tag">{c.source}</span> <span className="muted" style={{ fontSize: 12 }}>{c.fileName}</span></td>
                        <td className="num">{fmtNum(c.totals.articles)}</td>
                        <td className="num">{fmtNum(c.totals.rows)}</td>
                        <td className="num">{fmtNum(Math.round(c.quantity))}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(c.totals.from)} – {fmtDate(c.totals.to, { year: true })}</td>
                        <td className="num">{c.historyCount}</td>
                        <td>{hi ? <span className="badge sev-high">{hi} hög</span> : null} {med ? <span className="badge sev-medium">{med} medel</span> : null}{!hi && !med && <span className="muted">–</span>}</td>
                        <td><FcStatusBadge status={c.status} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h2>Avvikelser i prognoserna</h2></div>
            <div className="filter-row" style={{ marginBottom: 10 }}>
              <div className="filter-chips">
                {['', 'high', 'medium', 'low'].map((s) => (
                  <button key={s || 'all'} className={sev === s ? 'on' : ''} onClick={() => setSev(s)}>
                    {s ? SEVERITY[s] : 'Alla'}<small>{data.deviations.filter((d) => !s || d.severity === s).length}</small>
                  </button>
                ))}
              </div>
            </div>
            {devs.length === 0 ? <div className="empty">Inga avvikelser.</div> : (
              <div className="dev-list">
                {devs.map((d, i) => (
                  <div className="dev-item" key={i}>
                    <SeverityBadge severity={d.severity} />
                    <div>
                      <div className="title">{d.message}</div>
                      <div className="sub">{d.customer} · prognos {fmtDate(d.forecastDate, { year: true })} · {d.fileName}</div>
                    </div>
                    <a className="btn btn-sm" href={`#/prognoser/${d.forecastId}`}>Granska</a>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <h2>Sammanställning per artikel</h2>
              <span className="meta">{fmtNum(rows.length)} artiklar · senaste prognosen per kund</span>
            </div>
            <div className="fc-toolbar">
              <form className="search" onSubmit={(e) => e.preventDefault()}>
                <IconSearch size={16} />
                <input placeholder="Sök artikel eller benämning" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} aria-label="Sök artikel" />
              </form>
              <label className="field fc-select">
                <span className="sr-only">Kund</span>
                <select value={customer} onChange={(e) => { setCustomer(e.target.value); setLimit(PAGE); }}>
                  <option value="">Alla kunder</option>
                  {data.customers.map((c) => <option key={c.forecastId} value={c.name}>{c.name}</option>)}
                </select>
              </label>
              <div className="filter-chips">
                <button className={group === 'month' ? 'on' : ''} onClick={() => setGroup('month')}>Månad</button>
                <button className={group === 'week' ? 'on' : ''} onClick={() => setGroup('week')}>Vecka</button>
              </div>
              <label className="check"><input type="checkbox" checked={onlyDev} onChange={(e) => setOnlyDev(e.target.checked)} /> Endast med avvikelser</label>
              <label className="check"><input type="checkbox" checked={onlyShared} onChange={(e) => setOnlyShared(e.target.checked)} /> Finns hos flera kunder</label>
            </div>
            <div className="table-wrap fc-matrix">
              <table>
                <thead>
                  <tr>
                    <th className="sticky">Artikel</th>
                    <th>Kunder</th>
                    <th className="num">Totalt</th>
                    {data.periods.map((p) => <th key={p} className="num">{fmtPeriod(p)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  <tr className="fc-sum">
                    <td className="sticky"><strong>Summa</strong></td>
                    <td />
                    <td className="num"><strong>{fmtNum(Math.round(rows.reduce((n, a) => n + a.total, 0)))}</strong></td>
                    {data.periods.map((p) => <td key={p} className="num">{periodTotals[p] ? fmtNum(Math.round(periodTotals[p])) : ''}</td>)}
                  </tr>
                  {rows.slice(0, limit).map((a) => (
                    <tr key={`${a.sku}|${a.unit}`}>
                      <td className="sticky">
                        <strong>{a.sku}</strong>{a.unit !== 'ST' && <span className="tag" style={{ marginLeft: 6 }}>{a.unit}</span>}
                        {a.deviationLines > 0 && <span className="badge sev-medium" style={{ marginLeft: 6 }} title="Rader med avvikelse">{a.deviationLines}</span>}
                        <div className="muted fc-desc">{a.description ?? ''}</div>
                      </td>
                      <td title={Object.entries(a.customers).map(([k, v]) => `${k}: ${fmtNum(v)}`).join('\n')}>{a.customerCount > 1 ? <span className="tag">{a.customerCount} kunder</span> : <span className="muted fc-desc">{Object.keys(a.customers)[0]}</span>}</td>
                      <td className="num"><strong>{fmtNum(a.total)}</strong></td>
                      {data.periods.map((p) => <td key={p} className={`num ${a.periods[p] ? '' : 'fc-zero'}`}>{a.periods[p] ? fmtNum(a.periods[p]) : '·'}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > limit && (
              <div style={{ textAlign: 'center', marginTop: 12 }}>
                <button className="btn" onClick={() => setLimit(limit + PAGE * 4)}>Visa fler ({fmtNum(rows.length - limit)} kvar)</button>
              </div>
            )}
          </div>
        </div>
      )}

      {stats && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-head"><h2>Orderingång från inlästa ordrar</h2><span className="meta">utfall per vecka och glidande medel 4 veckor</span></div>
          <IntakeChart intake={stats.intake} currentWeek={stats.week} height={200} />
        </div>
      )}
    </>
  );
}
