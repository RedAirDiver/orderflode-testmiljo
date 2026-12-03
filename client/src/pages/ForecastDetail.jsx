import { useEffect, useMemo, useState } from 'react';
import { api, fmtDate, fmtNum, fmtPeriod, go } from '../lib.js';
import { ConfirmButton, SeverityBadge } from '../components/Shared.jsx';
import { FcStatusBadge } from './Forecast.jsx';

const INFO = [/^Ny rad$/, /^Enhet /, /^Ny artikel$/];
const isDev = (f) => !INFO.some((re) => re.test(f));
const RANK = { high: 0, medium: 1, low: 2 };

export default function ForecastDetail({ id, notify, refresh }) {
  const [f, setF] = useState(null);
  const [error, setError] = useState(null);
  const [only, setOnly] = useState('');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(300);
  const [name, setName] = useState('');

  useEffect(() => { api.forecast(id).then(setF).catch((e) => setError(e.message)); }, [id]);

  const flagCounts = useMemo(() => {
    const m = {};
    for (const l of f?.lines ?? []) for (const fl of l.flags) { const k = fl.replace(/\s[+-−]?\d.*$/, ''); m[k] = (m[k] ?? 0) + 1; }
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [f]);

  const lines = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (f?.lines ?? [])
      .filter((l) => !only || (only === '*' ? l.flags.some(isDev) : l.flags.some((fl) => fl.startsWith(only))))
      .filter((l) => !needle || [l.sku, l.description, l.site].some((v) => v?.toLowerCase().includes(needle)));
  }, [f, only, q]);

  if (error) return <div className="card alert alert-error">{error}</div>;
  if (!f) return <div className="card empty">Laddar…</div>;

  const cmp = f.totals?.comparison;
  async function setStatus(status) {
    try {
      setF({ ...(await api.updateForecast(f.id, { status })) });
      notify(status === 'approved' ? 'Prognosen är godkänd' : 'Status ändrad');
      refresh();
    } catch (e) { notify(e.message); }
  }
  async function saveCustomer(e) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      setF({ ...(await api.updateForecast(f.id, { customer: name.trim() })) });
      notify('Kunden är sparad. Nästa prognos med samma leverantörsnummer får samma namn.');
      refresh();
    } catch (err) { notify(err.message); }
  }
  async function remove() {
    try { await api.deleteForecast(f.id); notify('Prognosen togs bort'); refresh(); go('/prognoser'); } catch (e) { notify(e.message); }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <a className="back" href="#/prognoser">← Prognoser</a>
          <h1>{f.customer ?? (f.supplierNumber ? `Okänd kund (lev.nr ${f.supplierNumber})` : 'Okänd kund')}</h1>
          <p>Prognos {fmtDate(f.forecastDate, { year: true })} · {f.source} · {f.fileName}</p>
        </div>
        <div className="head-actions">
          <FcStatusBadge status={f.status} />
          {f.status !== 'approved' && <button className="btn btn-primary" onClick={() => setStatus('approved')}>Godkänn prognos</button>}
          <ConfirmButton label="Ta bort" question="Ta bort prognosen från testmiljön?" confirmLabel="Ja, ta bort" onConfirm={remove} />
        </div>
      </div>

      <div className="stack">
        <div className="card">
          <div className="result-tags" style={{ marginTop: 0 }}>
            {f.customerNumber && <span className="tag">Kundnr: {f.customerNumber}</span>}
            {f.supplierNumber && <span className="tag">Vårt lev.nr: {f.supplierNumber}</span>}
            {f.planNumber && <span className="tag">Plan: {f.planNumber}</span>}
            <span className="tag">{fmtNum(f.totals.articles)} artiklar</span>
            <span className="tag">{fmtNum(f.totals.rows)} rader</span>
            <span className="tag">Volym {fmtNum(f.totals.quantity)}</span>
            <span className="tag">{fmtDate(f.totals.from, { year: true })} – {fmtDate(f.totals.to, { year: true })}</span>
            {f.sites.map((s) => <span className="tag" key={s}>{s}</span>)}
          </div>
          {!f.customer && (
            <form className="fc-toolbar" style={{ marginTop: 14, marginBottom: 0 }} onSubmit={saveCustomer}>
              <label className="field" style={{ minWidth: 260 }}>Kund saknas i filen – ange kundens namn
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Kundnamn" />
              </label>
              <button className="btn btn-primary" style={{ alignSelf: 'flex-end' }} disabled={!name.trim()}>Spara kund</button>
            </form>
          )}
          {f.warnings.length > 0 && (
            <div className="dev-list" style={{ marginTop: 14 }}>
              {[...f.warnings].sort((a, b) => RANK[a.severity] - RANK[b.severity]).map((w, i) => (
                <div className="dev-item" key={i}><SeverityBadge severity={w.severity} /><div className="title">{w.message}</div><span /></div>
              ))}
            </div>
          )}
        </div>

        {cmp && (
          <div className="card">
            <div className="card-head"><h2>Jämfört med förra prognosen</h2><span className="meta">{fmtDate(cmp.previousDate, { year: true })} · {cmp.previousFile}</span></div>
            {cmp.changes.length === 0 && !cmp.newSkus.length && !cmp.goneSkus.length ? <div className="empty">Inga större ändringar.</div> : (
              <>
                {cmp.changes.length > 0 && (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Artikel</th><th>Månad</th><th className="num">Förra</th><th className="num">Nu</th><th className="num">Ändring</th></tr></thead>
                      <tbody>
                        {cmp.changes.map((c, i) => (
                          <tr key={i}>
                            <td><strong>{c.sku}</strong></td>
                            <td>{fmtPeriod(c.month)}</td>
                            <td className="num">{fmtNum(c.was)}</td>
                            <td className="num">{fmtNum(c.now)}</td>
                            <td className={`num ${c.diff < 0 ? 'neg' : 'pos'}`}>{c.diff > 0 ? '+' : ''}{fmtNum(c.diff)}{c.pct !== null ? ` (${c.pct > 0 ? '+' : ''}${c.pct} %)` : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {cmp.newSkus.length > 0 && <p className="foot-note"><strong>Nya artiklar:</strong> {cmp.newSkus.join(', ')}</p>}
                {cmp.goneSkus.length > 0 && <p className="foot-note"><strong>Borttagna artiklar:</strong> {cmp.goneSkus.join(', ')}</p>}
              </>
            )}
          </div>
        )}

        <div className="card">
          <div className="card-head"><h2>Prognosrader</h2><span className="meta">{fmtNum(lines.length)} av {fmtNum(f.lines.length)}</span></div>
          <div className="fc-toolbar">
            <form className="search" onSubmit={(e) => e.preventDefault()}>
              <input placeholder="Sök artikel, benämning eller mottagare" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Sök rad" />
            </form>
            <div className="filter-chips">
              <button className={only === '' ? 'on' : ''} onClick={() => setOnly('')}>Alla</button>
              <button className={only === '*' ? 'on' : ''} onClick={() => setOnly('*')}>Avvikelser</button>
              {flagCounts.map(([k, n]) => <button key={k} className={only === k ? 'on' : ''} onClick={() => setOnly(k)}>{k}<small>{n}</small></button>)}
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Artikel</th><th>Benämning</th>{f.sites.length > 0 && <th>Mottagare</th>}<th>Leveransdatum</th><th className="num">Antal</th><th className="num">Föreg.</th><th>Enhet</th><th>Flaggor</th></tr></thead>
              <tbody>
                {lines.slice(0, limit).map((l) => (
                  <tr key={l.id ?? l.lineNo}>
                    <td><strong>{l.sku}</strong>{l.supplierSku && <div className="muted fc-desc">Vårt: {l.supplierSku}</div>}</td>
                    <td className="fc-desc">{l.description ?? ''}</td>
                    {f.sites.length > 0 && <td className="fc-desc">{l.site}</td>}
                    <td style={{ whiteSpace: 'nowrap' }}>{l.date ?? '–'}</td>
                    <td className="num"><strong>{fmtNum(l.quantity)}</strong></td>
                    <td className="num muted">{l.prevQuantity === null ? '' : fmtNum(l.prevQuantity)}</td>
                    <td>{l.unit}</td>
                    <td>{l.flags.map((fl) => <span key={fl} className={`badge ${isDev(fl) ? 'flag-bad' : 'flag-info'}`} style={{ marginRight: 4 }}>{fl}</span>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {lines.length > limit && <div style={{ textAlign: 'center', marginTop: 12 }}><button className="btn" onClick={() => setLimit(limit + 600)}>Visa fler ({fmtNum(lines.length - limit)} kvar)</button></div>}
        </div>
      </div>
    </>
  );
}
