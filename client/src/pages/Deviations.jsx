import { useEffect, useMemo, useState } from 'react';
import { api, changeLevel, DEV_TYPES, LEVEL_BY_LABEL, SEVERITY, fmtDate, fmtNum, fmtPct, fmtPeriod, go } from '../lib.js';
import { ConfirmButton, Kpi, SeverityBadge } from '../components/Shared.jsx';

const MAX_ROWS = 12;

// Avvikelser i kundernas senaste prognoser. Listan bygger på serverns
// kontroller (se FORECAST_RULES). Åtgärderna gäller hela prognosen.
export default function Deviations({ deviations, summary, loadError, query, notify, refresh }) {
  const [level, setLevel] = useState('');
  const [type, setType] = useState('');
  const [selectedId, setSelectedId] = useState(query.id ?? null);
  const [details, setDetails] = useState({});
  const [flash, setFlash] = useState('');
  const onlyForecast = query.forecast ?? null;

  useEffect(() => { if (query.id) setSelectedId(query.id); }, [query.id]);

  const base = useMemo(() => deviations.filter((d) => !onlyForecast || d.forecastId === onlyForecast), [deviations, onlyForecast]);
  const types = useMemo(() => Object.keys(DEV_TYPES).filter((t) => base.some((d) => d.type === t)), [base]);
  const byType = base.filter((d) => !type || d.type === type);
  const shown = byType.filter((d) => !level || d.severity === level);
  const sel = shown.find((d) => d.id === selectedId) ?? shown[0] ?? null;

  // Hämta prognosen med rader och jämförelse för vald avvikelse
  useEffect(() => {
    if (!sel || details[sel.forecastId]) return;
    api.forecast(sel.forecastId)
      .then((f) => setDetails((m) => ({ ...m, [f.id]: f })))
      .catch((e) => setDetails((m) => ({ ...m, [sel.forecastId]: { error: e.message } })));
  }, [sel?.forecastId]); // eslint-disable-line react-hooks/exhaustive-deps

  const rules = summary?.rules;
  const forecastCount = new Set(base.map((d) => d.forecastId)).size;
  const done = (msg) => { setFlash(msg); setDetails({}); refresh(); };

  return (
    <>
      <div className="page-head">
        <div>
          <a className="back" href="#/oversikt">← Översikt</a>
          <h1>Avvikelser</h1>
          <p>Prognosrader som skiljer sig från kundens förra prognos, saknar uppgifter eller har datum, enhet eller dubbletter som behöver kontrolleras. Avvikelserna gäller kundernas senaste prognoser som ännu inte är godkända.</p>
        </div>
        <label className="field" style={{ minWidth: 220 }}>Typ
          <select value={type} onChange={(e) => { setType(e.target.value); setFlash(''); }}>
            <option value="">Alla typer</option>
            {types.map((t) => <option key={t} value={t}>{DEV_TYPES[t]}</option>)}
          </select>
        </label>
      </div>

      {loadError && <div className="alert alert-error" style={{ marginBottom: 16 }}>Kunde inte hämta prognoser: {loadError}</div>}
      <div className="stack">
        <div className="grid grid-kpi">
          <Kpi label="Öppna" value={base.length} tone={base.length ? 'danger' : undefined} sub={`i ${forecastCount} ${forecastCount === 1 ? 'prognos' : 'prognoser'}`} />
          <Kpi label="Hög prioritet" value={base.filter((d) => d.severity === 'high').length} sub={`${base.filter((d) => d.severity === 'medium').length} medel · ${base.filter((d) => d.severity === 'low').length} låg`} />
          <Kpi label="Tolerans för volymändring" value={rules ? `±${rules.lowPct ?? rules.monthChangePct} %` : '–'} sub={rules ? (rules.highPct ? `Låg från ${rules.lowPct} %, Medel ${rules.mediumPct} %, Hög ${rules.highPct} % · minst ${rules.minAbsChange} st` : `per artikel och månad mot förra prognosen, minst ${rules.minAbsChange} st`) : ''} />
        </div>

        {onlyForecast && (
          <div className="alert alert-info" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            Visar avvikelser i en prognos{base[0] ? `: ${base[0].customer} · ${base[0].fileName}` : ''}.
            <a href="#/avvikelser" style={{ marginLeft: 'auto', fontWeight: 600 }}>Visa alla</a>
          </div>
        )}

        <div className="dev-layout">
          <section className="card dev-listcard" aria-label="Lista över avvikelser">
            <div className="filter-chips dev-tabs" role="group" aria-label="Prioritet">
              {['', 'high', 'medium', 'low'].map((s) => (
                <button key={s || 'all'} className={level === s ? 'on' : ''} aria-pressed={level === s} onClick={() => { setLevel(s); setFlash(''); }}>
                  {s ? SEVERITY[s] : 'Alla'}<small>{byType.filter((d) => !s || d.severity === s).length}</small>
                </button>
              ))}
            </div>
            {shown.length === 0 ? <div className="empty">{deviations.length ? 'Inga öppna avvikelser med det här urvalet.' : 'Inga öppna avvikelser.'}</div> : (
              <ul className="dev-rows">
                {shown.map((d) => (
                  <li key={d.id}>
                    <button type="button" className={`dev-row ${sel?.id === d.id ? 'on' : ''}`} aria-current={sel?.id === d.id} onClick={() => { setSelectedId(d.id); setFlash(''); }}>
                      <SeverityBadge severity={d.severity} />
                      <span className="dev-row-text">
                        <strong>{d.message}</strong>
                        <span>{d.customer} · {DEV_TYPES[d.type]}</span>
                      </span>
                      <span className="dev-age">{age(d.createdAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card dev-detail" aria-label="Vald avvikelse">
            {flash && <div className="alert alert-info" role="status">{flash}</div>}
            {!sel ? <p className="muted" style={{ margin: 0 }}>Välj en avvikelse i listan för att se detaljer och åtgärda den.</p> : (
              <Detail d={sel} f={details[sel.forecastId]} rules={rules} notify={notify} onDone={done} />
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function Detail({ d, f, rules, notify, onDone }) {
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const cmp = f && !f.error ? compareFor(d, f, rules) : null;

  async function act(fn, msg) {
    setBusy(true);
    try { await fn(); onDone(msg); } catch (e) { notify(e.message); } finally { setBusy(false); }
  }
  const approve = () => act(() => api.updateForecast(d.forecastId, { status: 'approved' }), `Prognosen från ${d.customer} är godkänd. Dess avvikelser är hanterade.`);
  const saveCustomer = (e) => {
    e.preventDefault();
    if (name.trim()) act(() => api.updateForecast(d.forecastId, { customer: name.trim() }), `Kunden ${name.trim()} är sparad på prognosen.`);
  };
  const remove = () => act(() => api.deleteForecast(d.forecastId), `${d.fileName} är borttagen.`);

  return (
    <>
      <div className="dev-head">
        <div className="dev-tags">
          <SeverityBadge severity={d.severity} /><span className="badge sev-low">{DEV_TYPES[d.type]}</span>
          <span className="muted dev-found">Inläst {d.createdAt ? fmtDate(d.createdAt, { year: true }) : '–'}</span>
        </div>
        <h2>{d.message}</h2>
        <p>{d.customer} · källa <a href={`#/prognoser/${d.forecastId}`}>{d.fileName}</a>{d.forecastDate ? ` · prognosdatum ${fmtDate(d.forecastDate, { year: true })}` : ''}</p>
      </div>

      {!f ? <div className="empty">Laddar prognosen…</div> : f.error ? <div className="alert alert-error">{f.error}</div> : cmp.rows.length > 0 && (
        <div className="cmp-table">
          <div className="cmp-tr cmp-th"><span>Fält</span><span>I nya filen</span><span>{cmp.label}</span></div>
          {cmp.rows.slice(0, MAX_ROWS).map((r, i) => (
            <div key={i} className={`cmp-tr ${r.off ? 'off' : ''}`}><span>{r.label}</span><span>{r.file}</span><span>{r.other}</span></div>
          ))}
          {cmp.rows.length > MAX_ROWS && <div className="cmp-more">+ {cmp.rows.length - MAX_ROWS} rader till. Se alla i <a href={`#/prognoser/${d.forecastId}`}>prognosen</a>.</div>}
        </div>
      )}

      <div className="dev-note">
        <strong>Så hanteras den</strong>
        <span>{d.type === 'customer' ? 'Ange kunden. Nästa prognos med samma leverantörsnummer får då samma kund.' : d.type === 'duplicate' && /Samma prognos/.test(d.message) ? 'Samma prognos är redan inläst. Ta bort den här inläsningen eller godkänn den om den ska gälla.' : 'Kontrollera raderna och stäm av med kunden vid behov. Godkänn sedan prognosen.'}</span>
        <span className="muted">Godkännandet gäller hela prognosen. Alla dess avvikelser försvinner då ur listan.</span>
      </div>

      {d.type === 'customer' && (
        <form className="inline-form" onSubmit={saveCustomer}>
          <label className="field" style={{ flex: 1 }}>Kund
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Kundens namn" />
          </label>
          <button className="btn btn-primary" disabled={busy || !name.trim()}>Spara kund</button>
        </form>
      )}
      <div className="dev-actions">
        <button className={`btn ${d.type === 'customer' ? '' : 'btn-primary'}`} onClick={approve} disabled={busy}>Godkänn prognosen</button>
        {d.type === 'duplicate' && /Samma prognos/.test(d.message) && <ConfirmButton label="Ta bort inläsningen" question={`Ta bort ${d.fileName}? Den tidigare inlästa versionen finns kvar.`} confirmLabel="Ja, ta bort" onConfirm={remove} disabled={busy} />}
        <button className="btn" onClick={() => go(`/prognoser/${d.forecastId}`)}>Öppna prognosen</button>
      </div>
    </>
  );
}

const age = (iso) => {
  if (!iso) return '';
  const h = Math.floor((Date.now() - new Date(iso)) / 3600000);
  if (h < 1) return 'nu';
  if (h < 24) return `${h} h`;
  return `${Math.round(h / 24)} d`;
};

const addMonth = (m, n) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const qty = (n, unit = 'ST') => `${fmtNum(n)} ${unit === 'ST' ? 'st' : unit.toLowerCase()}`;
const lineLabel = (l) => `${l.sku ?? `Rad ${l.lineNo}`} · ${l.date ? fmtDate(l.date) : 'inget datum'}`;
const flagged = (f, flag) => f.lines.filter((l) => l.flags?.some((x) => x === flag || x.startsWith(flag)));

/** Jämförelse "I nya filen" mot förra prognosen, filen själv eller regeln. */
function compareFor(d, f, rules) {
  const m = d.message;
  const c = f.totals?.comparison;
  const prevLabel = c ? `Förra prognosen (${fmtDate(c.previousDate, { year: true })})` : 'Förra prognosen';
  const base = f.forecastDate ?? f.totals?.from;

  if (/artikel\/månader ändrade/.test(m) && c) {
    const from = (base ?? '').slice(0, 7);
    const level = LEVEL_BY_LABEL[m.match(/nivå (\S+)$/)?.[1]];
    const near = /närmaste/.test(m);
    // Nya avvikelser har nivå per ändring; äldre delades upp i närmaste två månader och längre fram
    const rows = (c.changes ?? []).filter((x) => (level ? x.level === level : near ? x.month <= addMonth(from, 1) : x.month > addMonth(from, 1)));
    return {
      label: prevLabel,
      rows: rows.map((x) => ({ label: `${x.sku} · ${fmtPeriod(x.month)}`, file: `${qty(x.now)} (${x.pct === null ? 'ny' : fmtPct(x.pct, 0)})`, other: qty(x.was), off: true })),
    };
  }
  if (/rader ändrade inom|rader ändrade mer än|rader ändrade mot föregående prognos i filen/.test(m)) {
    const within = /inom/.test(m);
    const level = LEVEL_BY_LABEL[m.match(/nivå (\S+)$/)?.[1]];
    const days = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
    const rows = f.lines.filter((l) => l.prevQuantity !== null && l.prevQuantity !== undefined && l.quantity !== null && l.prevQuantity !== l.quantity)
      .filter((l) => (level && rules?.highPct
        ? l.prevQuantity > 0 && Math.abs(l.quantity - l.prevQuantity) >= rules.minAbsChange
          && changeLevel(Math.round(((l.quantity - l.prevQuantity) / l.prevQuantity) * 100), Boolean(l.date && base && days(base, l.date) < rules.frozenDays), rules) === level
        : within
        ? l.date && base && days(base, l.date) < (rules?.frozenDays ?? 56)
        : l.prevQuantity > 0 && (Math.abs(l.quantity - l.prevQuantity) / l.prevQuantity) * 100 >= (rules?.bigChangePct ?? 50) && Math.abs(l.quantity - l.prevQuantity) >= (rules?.minAbsChange ?? 10)));
    return { label: 'Föregående antal i filen', rows: rows.map((l) => ({ label: lineLabel(l), file: qty(l.quantity, l.unit), other: qty(l.prevQuantity, l.unit), off: true })) };
  }
  if (/finns inte längre med/.test(m) && c) {
    return { label: prevLabel, rows: (c.goneSkus ?? []).map((s) => ({ label: s, file: 'saknas', other: 'fanns med', off: true })) };
  }
  if (/nya artiklar/.test(m) && c) {
    return {
      label: prevLabel,
      rows: (c.newSkus ?? []).map((s) => {
        const ls = f.lines.filter((l) => l.sku === s);
        return { label: s, file: `finns med, ${qty(ls.reduce((n, l) => n + (l.quantity ?? 0), 0), ls[0]?.unit)}`, other: 'fanns inte med', off: true };
      }),
    };
  }
  const sum = m.match(/Artikelsumma stämmer inte för (.+): (.+) i filen, (.+) i raderna/);
  if (sum) return { label: 'Summa av raderna', rows: [{ label: sum[1], file: `${sum[2]} (artikelsumma)`, other: sum[3], off: true }] };
  if (/Artikelnummer saknas/.test(m)) {
    return { label: 'Krav', rows: flagged(f, 'Art.nr saknas').map((l) => ({ label: `Rad ${l.lineNo}`, file: l.description ?? '–', other: 'artikelnummer', off: true })) };
  }
  if (/leveransdatum före prognosdatum/.test(m)) {
    return { label: 'Prognosdatum', rows: flagged(f, 'Datum passerat').map((l) => ({ label: l.sku, file: `${fmtDate(l.date, { year: true })}, ${qty(l.quantity, l.unit)}`, other: fmtDate(base, { year: true }), off: true })) };
  }
  if (/kort varsel/.test(m)) {
    const min = rules?.shortNoticeDays ?? 14;
    return { label: `Minst ${min} dagar efter prognosdatum`, rows: flagged(f, 'Kort varsel').map((l) => ({ label: l.sku, file: `${fmtDate(l.date, { year: true })}, ${qty(l.quantity, l.unit)}`, other: `prognos ${fmtDate(base, { year: true })}`, off: true })) };
  }
  if (/Ogiltigt leveransdatum/.test(m)) {
    return { label: 'Krav', rows: flagged(f, 'Ogiltigt datum').map((l) => ({ label: l.sku ?? `Rad ${l.lineNo}`, file: 'ogiltigt datum', other: 'giltigt leveransdatum', off: true })) };
  }
  if (/Prognosdatum saknas/.test(m)) return { label: 'Krav', rows: [{ label: 'Prognosdatum', file: 'saknas', other: 'datum i filen', off: true }] };
  if (d.type === 'unit') {
    return { label: 'Planeras i', rows: f.lines.filter((l) => l.unit !== 'ST').map((l) => ({ label: lineLabel(l), file: qty(l.quantity, l.unit), other: 'styck', off: true })) };
  }
  if (/dubblettrader/.test(m)) {
    return { label: 'Samma artikel, datum och mottagare', rows: flagged(f, 'Dubblettrad').map((l) => ({ label: lineLabel(l), file: qty(l.quantity, l.unit), other: 'finns redan i filen', off: true })) };
  }
  const same = m.match(/Samma prognos finns redan inläst \((.+), (.+)\)/);
  if (same) return { label: 'Tidigare inläst fil', rows: [{ label: 'Fil', file: f.fileName, other: `${same[1]} (${same[2]})`, off: true }, { label: 'Prognosrader', file: fmtNum(f.lines.length), other: 'samma innehåll', off: false }] };
  if (d.type === 'customer') {
    return { label: 'Kundregistret', rows: [{ label: 'Kund', file: 'saknas', other: 'ingen träff', off: true }, ...(f.supplierNumber ? [{ label: 'Vårt lev.nr hos kunden', file: f.supplierNumber, other: '–', off: false }] : [])] };
  }
  if (/Antal saknas|Negativt antal/.test(m)) {
    const flag = /Antal saknas/.test(m) ? 'Antal saknas' : 'Negativt antal';
    return { label: 'Krav', rows: flagged(f, flag).map((l) => ({ label: lineLabel(l), file: l.quantity === null ? 'saknas' : qty(l.quantity, l.unit), other: 'antal ≥ 0', off: true })) };
  }
  return { label: '', rows: [] };
}
