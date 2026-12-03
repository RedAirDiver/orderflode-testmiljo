import { useEffect, useMemo, useState } from 'react';
import { api, fmtDate, fmtNum, fmtPct, fmtPeriod, fmtShort, fmtSpan, go, isoWeekKeyOf, FC_STATUS } from '../lib.js';
import { CompareChart, Kpi } from '../components/Shared.jsx';
import { IconSearch, IconUpload } from '../components/Icons.jsx';

export const FcStatusBadge = ({ status }) => <span className={`badge ${FC_STATUS[status]?.cls ?? ''}`}>{FC_STATUS[status]?.label ?? status}</span>;

const PAGE = 120;

export default function Forecast({ version, query }) {
  const [group, setGroup] = useState('week');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [showPrev, setShowPrev] = useState(true);
  const [period, setPeriod] = useState(null);
  const [customer, setCustomer] = useState('');
  const [q, setQ] = useState(query?.q ?? '');
  const [onlyDev, setOnlyDev] = useState(false);
  const [onlyShared, setOnlyShared] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    api.forecastSummary(group).then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message));
  }, [group, version]);
  useEffect(() => { setPeriod(null); }, [group]);

  // Diagrammet visar perioderna från och med nu
  const nowKey = group === 'week' ? isoWeekKeyOf(new Date()) : new Date().toISOString().slice(0, 7);
  const chartPeriods = useMemo(() => {
    if (!data) return [];
    const max = group === 'week' ? 26 : 18;
    const ahead = data.periods.filter((p) => p >= nowKey);
    return ahead.length ? ahead.slice(0, max) : data.periods.slice(-max);
  }, [data, group, nowKey]);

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

  const horizon = chartPeriods.reduce((n, p) => n + (data?.periodTotals[p]?.now ?? 0), 0);
  const change = data?.totals.change;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Prognoser</h1>
          <p>Kundernas senaste prognoser jämförda med förra versionen. Klicka på en stapel för att se vilka kunder och artiklar som ändrats.</p>
        </div>
        <a className="btn btn-primary" href="#/import"><IconUpload size={16} /> Importera prognosfiler</a>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>Kunde inte hämta prognoser: {error}</div>}
      {!data ? (!error && <div className="card empty">Laddar…</div>) : data.customers.length === 0 ? (
        <div className="card empty">Inga prognoser inlästa ännu. Gå till <a href="#/import">Filimport</a> och släpp kundernas prognosfiler (XML, Excel eller PDF).</div>
      ) : (
        <div className="stack">
          <div className="grid grid-kpi">
            <Kpi label={`Samlad prognos ${fmtSpan(chartPeriods[0], chartPeriods.at(-1))}`} value={`${fmtShort(horizon)} st`} sub={`${fmtNum(Math.round(data.totals.quantity))} st i hela horisonten`} />
            <Kpi label="Mot förra versionen" value={change ? fmtPct(change.pct) : '–'} sub={change ? `${fmtShort(change.now)} st mot ${fmtShort(change.prev)} st i jämförbara perioder` : 'ingen kund har en förra version'} tone={change ? (change.pct < 0 ? 'danger' : 'up') : undefined} />
            <Kpi label="Kunder med prognos" value={data.totals.customers} sub={`${data.totals.forecasts} prognosfiler inlästa`} />
            <Kpi label="Artiklar" value={fmtNum(data.totals.articles)} sub={`${data.totals.sharedArticles} finns hos flera kunder`} />
          </div>

          <div className="card">
            <div className="card-head chart-head">
              <h2>Senaste prognosen mot förra versionen</h2>
              <label className="check"><input type="checkbox" checked={showPrev} onChange={(e) => setShowPrev(e.target.checked)} /> Visa förra versionen</label>
              <div className="seg" role="group" aria-label="Period">
                <button className={group === 'week' ? 'on' : ''} aria-pressed={group === 'week'} onClick={() => setGroup('week')}>Vecka</button>
                <button className={group === 'month' ? 'on' : ''} aria-pressed={group === 'month'} onClick={() => setGroup('month')}>Månad</button>
              </div>
            </div>
            <div className="chart-split">
              <div style={{ minWidth: 0 }}>
                <CompareChart periods={chartPeriods} totals={data.periodTotals} showPrev={showPrev} selected={period} onSelect={setPeriod} currentKey={nowKey} height={240} label={`Samlad prognos per ${group === 'week' ? 'vecka' : 'månad'}`} />
              </div>
              <PeriodDetail data={data} period={period} showPrev={showPrev} />
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h2>Prognos per kund</h2><span className="meta">Klicka för detaljer och jämförelse</span></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Kund</th><th>Senaste fil</th><th>Prognosdatum</th><th className="num">Volym</th><th className="num">Mot förra</th><th>Horisont</th><th className="num">Versioner</th><th>Avvikelser</th><th>Status</th></tr></thead>
                <tbody>
                  {data.customers.map((c) => {
                    const hi = c.warnings.filter((w) => w.severity === 'high').length;
                    const med = c.warnings.filter((w) => w.severity === 'medium').length;
                    const pct = c.change?.pct ?? null;
                    return (
                      <tr key={c.forecastId} className="clickable" onClick={() => go(`/prognoser/${c.forecastId}`)}>
                        <td><strong>{c.name}</strong>{c.sites.length > 0 && <div className="muted" style={{ fontSize: 11 }}>{c.sites.length} mottagare</div>}</td>
                        <td className="file-cell"><span className="tag">{c.source}</span> <a href={`#/prognoser/${c.forecastId}`} onClick={(e) => e.stopPropagation()}>{c.fileName}</a></td>
                        <td>{fmtDate(c.forecastDate, { year: true })}</td>
                        <td className="num">{fmtNum(Math.round(c.quantity))}</td>
                        <td className={`num ${pct > 0 ? 'pos' : pct < 0 ? 'neg' : ''}`} title={c.change ? `${fmtNum(Math.round(c.change.now))} st mot ${fmtNum(Math.round(c.change.prev))} st, ${fmtSpan(c.change.from, c.change.to)}` : 'Ingen förra version'}>{c.change ? fmtPct(pct, 0) : '–'}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(c.totals.from)} – {fmtDate(c.totals.to, { year: true })}</td>
                        <td className="num">{c.historyCount}</td>
                        <td>{c.status === 'approved' ? <span className="muted">hanterade</span> : hi || med ? <a href={`#/avvikelser?forecast=${c.forecastId}`} onClick={(e) => e.stopPropagation()} className="dev-link">{hi ? <span className="badge sev-high">{hi} hög</span> : null} {med ? <span className="badge sev-medium">{med} medel</span> : null}</a> : <span className="muted">–</span>}</td>
                        <td><FcStatusBadge status={c.status} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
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
    </>
  );
}

/** Detaljer för vald stapel: kunder och artiklar som ändrats mest. */
function PeriodDetail({ data, period, showPrev }) {
  if (!period) {
    return <aside className="period-detail empty-detail"><p className="muted">Klicka på en stapel för att se kunder och artiklar för perioden.</p></aside>;
  }
  const t = data.periodTotals[period] ?? { now: 0, prev: 0 };
  const diff = t.now - t.prev;
  const cust = data.customers
    .map((c) => ({ name: c.name, now: c.periods[period] ?? 0, prev: c.previous ? c.prevPeriods[period] ?? 0 : null }))
    .filter((c) => c.now || c.prev)
    .sort((a, b) => b.now - a.now);
  // Artikeländringar räknas bara för kunder som har en förra version
  const withPrev = data.customers.filter((c) => c.previous).map((c) => c.name);
  const sumFor = (by) => withPrev.reduce((n, name) => n + (by?.[name]?.[period] ?? 0), 0);
  const arts = data.articles
    .map((a) => ({ sku: a.sku, unit: a.unit, description: a.description, now: sumFor(a.byCustomer), prev: sumFor(a.prevByCustomer) }))
    .filter((a) => a.now || a.prev)
    .sort((a, b) => Math.abs(b.now - b.prev) - Math.abs(a.now - a.prev))
    .slice(0, 8);
  return (
    <aside className="period-detail" aria-live="polite">
      <div className="pd-head">
        <h3>{fmtPeriod(period)}</h3>
        <span className="pd-total">{fmtNum(Math.round(t.now))} st</span>
        {showPrev && <span className={diff > 0 ? 'pos' : diff < 0 ? 'neg' : 'muted'}>{t.prev ? `${fmtPct(((t.now - t.prev) / t.prev) * 100)} mot förra (${fmtNum(Math.round(t.prev))} st)` : 'ingen förra version för perioden'}</span>}
      </div>
      <table className="pd-table">
        <thead><tr><th>Kund</th><th className="num">Senaste</th>{showPrev && <th className="num">Förra</th>}</tr></thead>
        <tbody>
          {cust.map((c) => (
            <tr key={c.name}><td>{c.name}</td><td className="num">{fmtNum(Math.round(c.now))}</td>{showPrev && <td className="num muted">{c.prev === null ? '–' : fmtNum(Math.round(c.prev))}</td>}</tr>
          ))}
        </tbody>
      </table>
      {showPrev && arts.length > 0 && (
        <>
          <h4>Största ändringarna mot förra versionen</h4>
          <table className="pd-table">
            <tbody>
              {arts.map((a) => {
                const d = a.now - a.prev;
                return (
                  <tr key={`${a.sku}|${a.unit}`}>
                    <td><strong>{a.sku}</strong><div className="muted fc-desc">{a.description ?? ''}</div></td>
                    <td className="num">{fmtNum(Math.round(a.now))}</td>
                    <td className={`num ${d > 0 ? 'pos' : d < 0 ? 'neg' : 'muted'}`}>{d > 0 ? '+' : d < 0 ? '−' : '±'}{fmtNum(Math.abs(Math.round(d)))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </aside>
  );
}
