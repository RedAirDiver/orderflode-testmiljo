import { useMemo, useState } from 'react';
import { DEV_TYPES, duplicateText, fileChangePct, fmtDate, fmtNum, fmtPct, fmtShort, fmtSpan, go, isoWeek, isoWeekKeyOf, weekStart } from '../lib.js';
import { CompareChart, Dropzone, Kpi, SeverityBadge } from '../components/Shared.jsx';
import { IconSearch, IconUpload } from '../components/Icons.jsx';
import { itemProgress } from '../useImportQueue.js';
import { FcStatusBadge } from './Forecast.jsx';

const FRESH_DAYS = 14; // en kund räknas som aktuell om prognosen är högst så här gammal
const DAY = 86400000;

const FILE_STATUS = [
  { key: 'approved', label: 'Godkända', note: 'godkända av planeringen', color: 'var(--brand)' },
  { key: 'parsed', label: 'Väntar på kontroll', note: 'tolkade utan avvikelser', color: 'var(--brand-400)' },
  { key: 'deviation', label: 'Med avvikelser', note: 'behöver åtgärdas', color: 'var(--danger)' },
  { key: 'running', label: 'Tolkas', note: 'pågår nu', color: 'var(--brand-200)' },
  { key: 'replaced', label: 'Ersatta', note: 'ersatta av nyare fil', color: 'var(--line-strong)' },
];

export default function Overview({ summary, forecasts, deviations, loadError, queue }) {
  const [q, setQ] = useState('');
  const [now] = useState(() => new Date());
  const currentKey = isoWeekKeyOf(now);

  const view = useMemo(() => {
    if (!summary || !forecasts) return null;
    // 12 veckor från och med denna vecka (eller de sista om prognoserna slutat)
    const ahead = summary.periods.filter((p) => p >= currentKey);
    const weeks = (ahead.length ? ahead : summary.periods.slice(-12)).slice(0, 12);
    const total = weeks.reduce((n, p) => n + (summary.periodTotals[p]?.now ?? 0), 0);

    const ageOf = (c) => {
      const d = c.forecastDate ? new Date(`${c.forecastDate}T12:00:00`) : c.createdAt ? new Date(c.createdAt) : null;
      return d ? Math.floor((now - d) / DAY) : null;
    };
    const stale = summary.customers.filter((c) => { const a = ageOf(c); return a === null || a > FRESH_DAYS; });

    // Prognosfiler inlästa denna vecka, per status
    const monday = weekStart(now);
    const thisWeek = forecasts.filter((f) => f.createdAt && new Date(f.createdAt) >= monday);
    const running = queue.items.filter((i) => i.state === 'running' || i.state === 'queued').length;
    const counts = Object.fromEntries(FILE_STATUS.map((s) => [s.key, s.key === 'running' ? running : thisWeek.filter((f) => f.status === s.key).length]));
    const fileStatus = FILE_STATUS.filter((s) => s.key !== 'replaced' || counts.replaced).map((s) => ({ ...s, count: counts[s.key] }));

    const recent = [...forecasts].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')).slice(0, 7);
    const lastLoaded = recent[0]?.createdAt ? new Date(recent[0].createdAt) : null;
    return { weeks, total, stale, fileStatus, fileTotal: thisWeek.length + running, recent, lastLoaded };
  }, [summary, forecasts, queue.items, currentKey, now]);

  const dateLine = `Vecka ${isoWeek(now)} · ${now.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`
    + (view?.lastLoaded ? ` · senaste prognosfil inläst ${fmtDate(view.lastLoaded.toISOString())} ${view.lastLoaded.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}` : '');
  const high = deviations.filter((d) => d.severity === 'high').length;
  const change = summary?.totals.change;
  const recentQueue = queue.items.slice(-3).reverse();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Översikt</h1>
          <p>{dateLine}</p>
        </div>
        <div className="head-actions">
          <form className="search" onSubmit={(e) => { e.preventDefault(); go(`/prognoser?q=${encodeURIComponent(q)}`); }}>
            <IconSearch size={16} />
            <input placeholder="Sök artikel i prognoserna" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Sök artikel i prognoserna" />
          </form>
          <a className="btn btn-primary" href="#/import"><IconUpload size={16} /> Importera prognosfiler</a>
        </div>
      </div>

      {loadError && <div className="alert alert-error" style={{ marginBottom: 16 }}>Kunde inte hämta prognoser: {loadError}</div>}
      {!view ? (!loadError && <div className="card empty">Laddar…</div>) : (
        <div className="stack">
          <div className="grid grid-kpi">
            <Kpi
              label={`Samlad prognos ${view.weeks.length ? fmtSpan(view.weeks[0], view.weeks.at(-1)) : ''}`}
              value={view.weeks.length ? `${fmtShort(view.total)} st` : '–'}
              sub={change ? `${fmtPct(change.pct)} mot förra versionen` : 'ingen förra version att jämföra med'}
              tone={change ? (change.pct < 0 ? 'danger' : 'up') : undefined}
            />
            <Kpi
              label="Kunder med aktuell prognos"
              value={summary.customers.length ? `${summary.customers.length - view.stale.length} av ${summary.customers.length}` : '–'}
              sub={view.stale.length ? `${view.stale.length} har inte skickat på ${FRESH_DAYS} dagar` : summary.customers.length ? `alla har skickat inom ${FRESH_DAYS} dagar` : 'inga prognoser inlästa'}
              tone={view.stale.length ? 'danger' : undefined}
            />
            <Kpi label="Öppna avvikelser" value={deviations.length} sub={`${high} med hög prioritet`} tone={deviations.length ? 'danger' : undefined} />
          </div>

          <div className="grid grid-2">
            <div className="card">
              <div className="card-head"><h2>Prognosfiler vecka {isoWeek(now)}</h2><span className="meta">{view.fileTotal} inlästa</span></div>
              <div className="status-bar" role="img" aria-label="Fördelning av veckans prognosfiler per status">
                {view.fileStatus.filter((s) => s.count).map((s) => <span key={s.key} style={{ flex: s.count, background: s.color }} title={`${s.label}: ${s.count}`} />)}
              </div>
              <div className="status-tiles">
                {view.fileStatus.map((s) => (
                  <div key={s.key} className="status-tile">
                    <div className="name"><span className="dot" style={{ background: s.color }} />{s.label}</div>
                    <div className="num">{s.count}</div>
                    <div className="hint">{s.note}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="card-head"><h2>Avvikelser att hantera</h2><a href="#/avvikelser">Visa alla {deviations.length}</a></div>
              {deviations.length === 0 ? <div className="empty">Inga öppna avvikelser.</div> : (
                <div className="dev-list">
                  {deviations.slice(0, 5).map((d) => (
                    <div className="dev-item" key={d.id}>
                      <SeverityBadge severity={d.severity} />
                      <div>
                        <div className="title">{d.message}</div>
                        <div className="sub">{d.customer} · {DEV_TYPES[d.type]} · {d.fileName}</div>
                      </div>
                      <a className="btn btn-sm" href={`#/avvikelser?id=${encodeURIComponent(d.id)}`}>Åtgärda</a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-2">
            <div className="card">
              <div className="card-head"><h2>Samlad prognos, {view.weeks.length} veckor</h2><a href="#/prognoser">Öppna prognoser</a></div>
              <CompareChart periods={view.weeks} totals={summary.periodTotals} currentKey={currentKey} label="Samlad prognos per vecka, senaste prognosen mot förra versionen" />
            </div>
            <div className="card">
              <div className="card-head"><h2>Importera prognosfiler</h2><a href="#/import">Öppna importen</a></div>
              <Dropzone compact onFiles={(files) => { queue.enqueueFiles(files); go('/import'); }} />
              <div style={{ marginTop: 12 }}>
                {recentQueue.length === 0 && <p className="muted" style={{ fontSize: 12 }}>Inga filer importerade i den här sessionen.</p>}
                {recentQueue.map((it) => {
                  const bad = ['stopped', 'error'].includes(it.state);
                  const pct = Math.round(itemProgress(it) * 100);
                  return (
                    <div key={it.id} className="mini-file">
                      <span className="chip">{it.label}</span>
                      <div style={{ minWidth: 0 }}>
                        <div className="q-top"><span className="q-name">{it.name}</span><span className={`q-state ${bad || it.state === 'duplicate' ? 'bad' : ''}`} style={{ fontSize: 14 }}>{bad ? 'Stoppad' : { done: 'Klar', queued: 'I kö', duplicate: 'Redan inläst', confirm: 'Väntar på OK', skipped: 'Överhoppad' }[it.state] ?? `${pct} %`}</span></div>
                        <div className="progress" style={{ margin: '4px 0' }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Tolkning av ${it.name}`}>
                          <span style={{ width: `${pct}%`, background: bad ? 'var(--danger)' : it.state === 'done' ? 'var(--brand-600)' : undefined }} />
                        </div>
                        <div className={`q-msg ${bad ? 'bad' : ''}`}>{it.state === 'error' ? it.error : it.state === 'duplicate' ? <>{duplicateText(it.result.duplicate)} <a href="#/import">Välj i Filimport</a></> : it.state === 'confirm' ? 'Väntar på att du bekräftar med OK' : it.state === 'skipped' ? (it.skipReason === 'replace' ? 'Avbruten, inte inläst' : 'Hoppades över, redan inläst') : it.result ? resultSummary(it.result) : 'Tolkas…'}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h2>Senast inlästa prognoser</h2><a href="#/kunder">Alla kunder</a></div>
            {view.recent.length === 0 ? <div className="empty">Inga prognoser ännu. Släpp kundernas prognosfiler under <a href="#/import">Filimport</a>.</div> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Kund</th><th>Fil</th><th>Format</th><th>Period</th><th className="num">Rader</th><th className="num">Mot förra</th><th>Status</th></tr></thead>
                  <tbody>
                    {view.recent.map((f) => {
                      const pct = fileChangePct(f);
                      return (
                        <tr key={f.id} className="clickable" onClick={() => go(`/prognoser/${f.id}`)}>
                          <td><strong>{f.customer ?? (f.supplierNumber ? `Okänd kund (lev.nr ${f.supplierNumber})` : 'Okänd kund')}</strong></td>
                          <td className="file-cell"><a href={`#/prognoser/${f.id}`} onClick={(e) => e.stopPropagation()}>{f.fileName}</a></td>
                          <td>{f.source}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(f.totals?.from)} – {fmtDate(f.totals?.to, { year: true })}</td>
                          <td className="num">{fmtNum(f.totals?.rows)}</td>
                          <td className={`num ${pct > 0 ? 'pos' : pct < 0 ? 'neg' : ''}`}>{fmtPct(pct, 0)}</td>
                          <td><FcStatusBadge status={f.status} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Kort text om resultatet av en tolkad fil. */
export function resultSummary(result) {
  if (!result) return '';
  if (result.status === 'stopped') return result.message;
  if (result.forecasts?.length) {
    const rows = result.forecasts.reduce((n, f) => n + f.lines.length, 0);
    const arts = result.forecasts.reduce((n, f) => n + f.totals.articles, 0);
    const dev = result.forecasts.reduce((n, f) => n + f.warnings.filter((w) => w.severity !== 'low').length, 0);
    const again = (result.recompared ?? []).map((x) => `${x.fileName} (${fmtDate(x.forecastDate, { year: true })})`);
    return `${arts} artiklar, ${rows} prognosrader · ${dev ? `${dev} avvikelser` : 'inga avvikelser'}${again.length ? ` · den nyare prognosen ${again.join(', ')} jämförs nu mot den här` : ''}`;
  }
  return result.message ?? 'Inga prognosrader hittades.';
}
