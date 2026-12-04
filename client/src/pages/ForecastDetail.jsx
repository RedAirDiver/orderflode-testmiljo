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
  const [perPage, setPerPage] = useState(25);
  const [page, setPage] = useState(1);
  const [name, setName] = useState('');
  const [open, setOpen] = useState(() => new Set());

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

  // En rad per artikelnummer med totaler; raderna under fälls ut vid klick.
  const groups = useMemo(() => {
    const m = new Map();
    for (const l of lines) {
      let g = m.get(l.sku);
      if (!g) m.set(l.sku, g = { sku: l.sku, lines: [] });
      g.lines.push(l);
    }
    return [...m.values()].map((g) => {
      const qty = {}; const prev = {};
      let hasPrev = false;
      for (const l of g.lines) {
        const u = l.unit ?? '';
        qty[u] = (qty[u] ?? 0) + (l.quantity ?? 0);
        if (l.prevQuantity !== null && l.prevQuantity !== undefined) { prev[u] = (prev[u] ?? 0) + l.prevQuantity; hasPrev = true; }
      }
      const dates = g.lines.map((l) => l.date).filter(Boolean).sort();
      const flags = {};
      for (const l of g.lines) for (const fl of l.flags) { const k = fl.replace(/\s[+-−]?\d.*$/, ''); flags[k] = (flags[k] ?? 0) + 1; }
      const first = g.lines[0];
      return {
        ...g, qty, prev: hasPrev ? prev : null,
        description: g.lines.find((l) => l.description)?.description ?? '',
        supplierSku: first.supplierSku,
        sites: [...new Set(g.lines.map((l) => l.site).filter(Boolean))],
        from: dates[0], to: dates[dates.length - 1],
        flags: Object.entries(flags).sort((a, b) => b[1] - a[1]),
      };
    });
  }, [lines]);

  // Börja om på sida 1 när sökning, filter eller sidstorlek ändras.
  useEffect(() => { setPage(1); }, [q, only, perPage]);
  const pages = Math.max(1, Math.ceil(groups.length / perPage));
  const cur = Math.min(page, pages);
  const shown = groups.slice((cur - 1) * perPage, cur * perPage);

  const allOpen = shown.length > 0 && shown.every((g) => open.has(g.sku));
  const toggle = (sku) => setOpen((o) => { const n = new Set(o); n.has(sku) ? n.delete(sku) : n.add(sku); return n; });
  
  const units = (m) => Object.entries(m).map(([u, v]) => `${fmtNum(v)}${u ? ` ${u}` : ''}`).join(' · ');
  const single = (m) => Object.keys(m).length === 1;

  if (error) return <div className="card alert alert-error">{error}</div>;
  if (!f) return <div className="card empty">Laddar…</div>;

  const cmp = f.totals?.comparison;
  // Bläddrar man nederst rullar sidan upp till tabellens början.
  const goPage = (n, pos) => {
    setPage(n);
    if (pos === 'bottom') requestAnimationFrame(() => document.getElementById('fc-lines')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const pager = (pos) => groups.length > 0 && (
    <div className={`pager pager-${pos}`}>
      <label className="pager-size">Visa
        <select value={perPage} onChange={(e) => setPerPage(Number(e.target.value))} aria-label={pos === 'top' ? 'Artiklar per sida' : 'Artiklar per sida (nederst)'}>
          {[25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        per sida
      </label>
      <span className="pager-info">{fmtNum((cur - 1) * perPage + 1)}–{fmtNum(Math.min(cur * perPage, groups.length))} av {fmtNum(groups.length)} artiklar</span>
      <div className="pager-nav">
        <button className="btn" onClick={() => goPage(1, pos)} disabled={cur === 1} aria-label="Första sidan">«</button>
        <button className="btn" onClick={() => goPage(cur - 1, pos)} disabled={cur === 1}>‹ Föregående</button>
        <span className="pager-page">Sida {cur} av {pages}</span>
        <button className="btn" onClick={() => goPage(cur + 1, pos)} disabled={cur === pages}>Nästa ›</button>
        <button className="btn" onClick={() => goPage(pages, pos)} disabled={cur === pages} aria-label="Sista sidan">»</button>
      </div>
    </div>
  );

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
      notify('Kunden är sparad och kopplad. Nästa prognos med samma nummer får kunden automatiskt.');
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
              <a href="#/installningar" style={{ alignSelf: 'flex-end', marginBottom: 8, fontSize: 13 }}>Alla kundkopplingar i Inställningar</a>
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
          <div className="card-head" id="fc-lines">
            <h2>Prognosrader</h2>
            <span className="meta">{fmtNum(groups.length)} artiklar · {fmtNum(lines.length)} av {fmtNum(f.lines.length)} rader</span>
          </div>
          <div className="fc-toolbar">
            <form className="search" onSubmit={(e) => e.preventDefault()}>
              <input placeholder="Sök artikel, benämning eller mottagare" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Sök rad" />
            </form>
            <div className="filter-chips">
              <button className={only === '' ? 'on' : ''} onClick={() => setOnly('')}>Alla</button>
              <button className={only === '*' ? 'on' : ''} onClick={() => setOnly('*')}>Avvikelser</button>
              {flagCounts.map(([k, n]) => <button key={k} className={only === k ? 'on' : ''} onClick={() => setOnly(k)}>{k}<small>{n}</small></button>)}
            </div>
            <button className="btn" style={{ marginLeft: 'auto' }} disabled={!groups.length}
              onClick={() => setOpen(allOpen ? new Set() : new Set(shown.map((g) => g.sku)))}>
              {allOpen ? 'Fäll ihop alla' : 'Fäll ut alla'}
            </button>
          </div>
          {pager('top')}
          <div className="table-wrap">
            <table className="sku-groups">
              <thead><tr><th>Artikel</th><th>Benämning</th>{f.sites.length > 0 && <th>Mottagare</th>}<th>Leveransdatum</th><th className="num">Antal</th><th className="num">Föreg.</th><th>Enhet</th><th>Flaggor</th></tr></thead>
              {shown.map((g) => {
                const isOpen = open.has(g.sku);
                return (
                  <tbody key={g.sku} className={isOpen ? 'open' : ''}>
                    <tr className="clickable sku-total" onClick={() => toggle(g.sku)} aria-expanded={isOpen}>
                      <td>
                        <button type="button" className="sku-toggle" aria-label={isOpen ? `Fäll ihop ${g.sku}` : `Fäll ut ${g.sku}`}
                          onClick={(e) => { e.stopPropagation(); toggle(g.sku); }}>
                          <span className="chev" aria-hidden="true">›</span>
                        </button>
                        <strong>{g.sku}</strong>
                        <div className="muted fc-desc">{fmtNum(g.lines.length)} {g.lines.length === 1 ? 'rad' : 'rader'}{g.supplierSku ? ` · Vårt: ${g.supplierSku}` : ''}</div>
                      </td>
                      <td className="fc-desc">{g.description}</td>
                      {f.sites.length > 0 && <td className="fc-desc">{g.sites.length > 1 ? `${g.sites.length} mottagare` : g.sites[0] ?? ''}</td>}
                      <td style={{ whiteSpace: 'nowrap' }}>{!g.from ? '–' : g.from === g.to ? g.from : `${g.from} – ${g.to}`}</td>
                      <td className="num"><strong>{single(g.qty) ? fmtNum(Object.values(g.qty)[0]) : units(g.qty)}</strong></td>
                      <td className="num muted">{!g.prev ? '' : single(g.prev) ? fmtNum(Object.values(g.prev)[0]) : units(g.prev)}</td>
                      <td>{single(g.qty) ? Object.keys(g.qty)[0] : 'Flera'}</td>
                      <td>{g.flags.map(([k, n]) => <span key={k} className={`badge ${isDev(k) ? 'flag-bad' : 'flag-info'}`} style={{ marginRight: 4 }}>{k}{n > 1 ? ` ×${n}` : ''}</span>)}</td>
                    </tr>
                    {isOpen && g.lines.map((l) => (
                      <tr key={l.id ?? l.lineNo} className="sku-line">
                        <td><span className="muted">{l.sku}</span>{l.supplierSku && <div className="muted fc-desc">Vårt: {l.supplierSku}</div>}</td>
                        <td className="fc-desc">{l.description ?? ''}</td>
                        {f.sites.length > 0 && <td className="fc-desc">{l.site}</td>}
                        <td style={{ whiteSpace: 'nowrap' }}>{l.date ?? '–'}</td>
                        <td className="num">{fmtNum(l.quantity)}</td>
                        <td className="num muted">{l.prevQuantity === null ? '' : fmtNum(l.prevQuantity)}</td>
                        <td>{l.unit}</td>
                        <td>{l.flags.map((fl) => <span key={fl} className={`badge ${isDev(fl) ? 'flag-bad' : 'flag-info'}`} style={{ marginRight: 4 }}>{fl}</span>)}</td>
                      </tr>
                    ))}
                  </tbody>
                );
              })}
            </table>
          </div>
          {pager('bottom')}
        </div>
      </div>
    </>
  );
}
