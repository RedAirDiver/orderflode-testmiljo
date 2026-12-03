import { useEffect, useMemo, useRef, useState } from 'react';
import { api, fmtDate, fmtNum, fmtPct, fmtPeriod, fmtSize, go, fileChangePct } from '../lib.js';
import { Dropzone, SeverityBadge } from '../components/Shared.jsx';
import { IconFile, IconX } from '../components/Icons.jsx';
import { STEPS, currentStep, itemProgress } from '../useImportQueue.js';
import { resultSummary } from './Overview.jsx';
import { FcStatusBadge } from './Forecast.jsx';

const STEP_LABELS = { read: 'Läser', format: 'Format', extract: 'Extraherar', match: 'Matchar', validate: 'Jämför' };
const STEP_LONG = {
  read: 'läser in filen',
  format: 'identifierar format och avsändare',
  extract: 'extraherar prognosrader',
  match: 'matchar kund och artiklar',
  validate: 'jämför med kundens förra prognos',
};
// Exempelfilerna i samples/ innehåller även ordrar. Här används bara prognoserna,
// plus en fil som inte går att tolka.
const SAMPLE_RE = /prognos|forecast|leveransplan|\.dwg$/i;
const RANK = { high: 0, medium: 1, low: 2 };

export default function ImportPage({ queue, notify, refresh, forecasts }) {
  const { items, options, setOptions } = queue;
  const [tab, setTab] = useState('files');
  const [paste, setPaste] = useState({ content: '', name: '', format: 'auto' });
  const [selected, setSelected] = useState(null);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const [, setTick] = useState(0);
  const [reveal, setReveal] = useState(0);
  const [flash, setFlash] = useState(false);
  const resultRef = useRef(null);
  // I smalt fönster (en kolumn) visas resultatet direkt under filen i kön
  const narrow = useMedia('(max-width: 1180px)');
  const [inlineId, setInlineId] = useState(null);

  const customers = useMemo(() => [...new Set((forecasts ?? []).map((f) => f.customer).filter(Boolean))].sort(), [forecasts]);
  const running = items.some((i) => i.state === 'running' || i.state === 'queued');

  // Räkna om förlopp och tid kvar medan kön arbetar
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => setTick((n) => n + 1), 400);
    return () => clearInterval(t);
  }, [running]);

  // Välj senast klara prognos automatiskt
  useEffect(() => {
    const last = [...items].reverse().find((i) => i.result?.forecasts?.length || i.result?.orders?.length);
    if (last && (!selected || !items.some((i) => i.id === selected.itemId))) setSelected({ itemId: last.id, index: 0 });
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Visa resultat": rulla fram resultatpanelen om den inte syns (i smalt
  // fönster ligger den under kön) och markera den kort.
  useEffect(() => {
    const el = resultRef.current;
    if (!reveal || !el) return undefined;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.top > window.innerHeight - 160) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 1400);
    return () => clearTimeout(t);
  }, [reveal]);
  const showResult = (itemId) => {
    if (narrow) {
      const open = inlineId === itemId;
      setInlineId(open ? null : itemId);
      if (!open) setSelected({ itemId, index: 0 });
      return;
    }
    setSelected({ itemId, index: 0 });
    setReveal((n) => n + 1);
  };

  const run = runState(items); // räknas om vid varje tick medan kön arbetar

  async function trySamples() {
    setLoadingSamples(true);
    try {
      const names = (await api.samples()).filter((n) => SAMPLE_RE.test(n));
      const files = await Promise.all(names.map(async (n) => {
        const blob = await fetch(`/samples/${encodeURIComponent(n)}`).then((r) => r.blob());
        return new File([blob], n, { type: blob.type });
      }));
      queue.enqueueFiles(files);
    } catch (e) {
      notify(`Kunde inte hämta exempelfiler: ${e.message}`);
    } finally {
      setLoadingSamples(false);
    }
  }

  function submitPaste(e) {
    e.preventDefault();
    if (!paste.content.trim()) return;
    queue.enqueueText(paste);
    setPaste({ content: '', name: '', format: 'auto' });
  }

  const sel = items.find((i) => i.id === selected?.itemId);

  return (
    <>
      <div className="page-head">
        <div>
          <a className="back" href="#/oversikt">← Översikt</a>
          <h1>Filimport och tolkning</h1>
          <p>Släpp kundernas prognosfiler i valfritt format. Varje fil läses, tolkas till prognosrader per artikel och period, matchas mot kunden och jämförs med kundens förra prognos.</p>
        </div>
        <button className="btn" onClick={trySamples} disabled={loadingSamples}>{loadingSamples ? 'Hämtar…' : 'Prova med exempelfiler'}</button>
      </div>

      <div className="grid grid-import">
        <div className="stack">
          <div>
            <div className="tabs" style={{ padding: '0 4px' }}>
              <button className={tab === 'files' ? 'on' : ''} onClick={() => setTab('files')}>Filer</button>
              <button className={tab === 'paste' ? 'on' : ''} onClick={() => setTab('paste')}>Klistra in text</button>
            </div>
            {tab === 'files' ? (
              <Dropzone onFiles={queue.enqueueFiles}>
                <div className="chips">{['PDF', 'EXCEL', 'CSV', 'XML', 'EDIFACT', 'TEXT'].map((c) => <span className="chip" key={c}>{c}</span>)}</div>
              </Dropzone>
            ) : (
              <form className="card stack" onSubmit={submitPaste} style={{ gap: 12 }}>
                <label className="field">
                  Text att tolka (XML, CSV eller text från t.ex. e-post)
                  <textarea value={paste.content} onChange={(e) => setPaste({ ...paste, content: e.target.value })} placeholder="Klistra in prognosen här" spellCheck={false} />
                </label>
                <div className="options">
                  <label className="field">Namn i kön
                    <input value={paste.name} onChange={(e) => setPaste({ ...paste, name: e.target.value })} placeholder="Inklistrad text" />
                  </label>
                  <label className="field">Format
                    <select value={paste.format} onChange={(e) => setPaste({ ...paste, format: e.target.value })}>
                      <option value="auto">Identifiera automatiskt</option>
                      <option value="xml">XML</option>
                      <option value="csv">CSV / TSV</option>
                      <option value="text">Fritext</option>
                    </select>
                  </label>
                  <div className="field" style={{ justifyContent: 'flex-end' }}>
                    <span className="sr-only">Tolka</span>
                    <button className="btn btn-primary" disabled={!paste.content.trim()}>Tolka text</button>
                  </div>
                </div>
              </form>
            )}
          </div>

          {items.length > 0 && <RunProgress run={run} />}

          <div className="options">
            <label className="field">Kund
              <input list="customer-list" value={options.customer} onChange={(e) => setOptions({ ...options, customer: e.target.value })} placeholder="Identifiera automatiskt" />
              <datalist id="customer-list">{customers.map((c) => <option key={c} value={c} />)}</datalist>
            </label>
            <label className="field">Dokumenttyp
              <select value={options.kind} onChange={(e) => setOptions({ ...options, kind: e.target.value })}>
                <option value="auto">Identifiera automatiskt</option>
                <option value="forecast">Prognos / leveransplan</option>
              </select>
            </label>
            <label className="field">Tolkningsmall
              <select value={options.format} onChange={(e) => setOptions({ ...options, format: e.target.value })}>
                <option value="auto">Välj utifrån format och avsändare</option>
                <option value="pdf">Tvinga PDF</option>
                <option value="excel">Tvinga Excel</option>
                <option value="csv">Tvinga CSV</option>
                <option value="xml">Tvinga XML</option>
                <option value="edifact">Tvinga EDIFACT</option>
                <option value="text">Tvinga fritext</option>
              </select>
            </label>
            <label className="field">Efter tolkning
              <select value={options.mode} onChange={(e) => setOptions({ ...options, mode: e.target.value })}>
                <option value="review">Spara och skicka till kontroll</option>
                <option value="dryrun">Torrkörning – spara inte</option>
              </select>
            </label>
          </div>

          <div className="card">
            <div className="card-head">
              <h2>Tolkningskö <span className="meta" style={{ fontWeight: 400, marginLeft: 8 }}>{run.active} pågår · {run.queued} i kö · {run.done} klara</span></h2>
              {run.finished > 0 && <button className="link-btn" onClick={queue.clearDone}>Rensa klara</button>}
            </div>
            {items.length === 0 && <div className="empty">Inga filer ännu. Släpp en prognosfil ovan för att starta tolkningen.</div>}
            {items.map((it) => {
              const inline = narrow && inlineId === it.id && sel?.id === it.id;
              return (
                <QueueItem key={it.id} it={it} selected={narrow ? inline : selected?.itemId === it.id} open={inline} onSelect={() => showResult(it.id)} onRemove={() => queue.remove(it.id)} notify={notify}>
                  {inline && (
                    <InlineResult>
                      <ResultPanel item={sel} index={selected?.index ?? 0} onIndex={(index) => setSelected({ ...selected, index })} queue={queue} notify={notify} refresh={refresh} />
                    </InlineResult>
                  )}
                </QueueItem>
              );
            })}
          </div>
          <p className="foot-note">Filerna tolkas på servern och sparas i testmiljöns databas. Använd endast testdata.</p>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-head"><h2>Den här importen</h2></div>
            <div className="mini-stats">
              <div className="mini-stat"><div className="l">Filer klara</div><div className="v">{run.done} / {run.total}</div></div>
              <div className="mini-stat"><div className="l">Prognosrader</div><div className="v">{fmtNum(run.lines)}</div></div>
              <div className="mini-stat"><div className="l">Avvikelser</div><div className={`v ${run.warnings ? 'danger' : ''}`}>{run.warnings}</div></div>
              <div className="mini-stat"><div className="l">Kunde inte tolkas</div><div className="v">{run.failed}</div></div>
            </div>
          </div>
          {!narrow && (
            <div ref={resultRef} tabIndex={-1} className={`result-wrap ${flash ? 'flash' : ''}`} aria-label="Tolkat resultat">
              <ResultPanel item={sel} index={selected?.index ?? 0} onIndex={(index) => setSelected({ ...selected, index })} queue={queue} notify={notify} refresh={refresh} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** Samlat förlopp för hela kön. */
function runState(items) {
  const finished = items.filter((i) => ['done', 'stopped', 'error'].includes(i.state));
  const results = items.flatMap((i) => i.result?.forecasts ?? []);
  const durations = finished.filter((i) => i.startedAt && i.finishedAt).map((i) => i.finishedAt - i.startedAt);
  const avgMs = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null;
  // Filen som tolkas just nu: stegen ger en grov nivå, tiden mot snittet en jämnare
  const progressOf = (it) => {
    const base = itemProgress(it);
    if (it.state !== 'running' || !avgMs || !it.startedAt) return base;
    return Math.max(base, Math.min(0.95, (Date.now() - it.startedAt) / avgMs));
  };
  const overall = items.length ? items.reduce((n, it) => n + progressOf(it), 0) / items.length : 0;
  const current = items.find((i) => i.state === 'running');
  const queued = items.filter((i) => i.state === 'queued').length;
  let etaSec = null;
  if (avgMs && (current || queued)) {
    const left = (current ? Math.max(0, avgMs - (Date.now() - (current.startedAt ?? Date.now()))) : 0) + queued * avgMs;
    etaSec = Math.max(1, Math.round(left / 1000));
  }
  return {
    total: items.length,
    finished: finished.length,
    done: items.filter((i) => i.state === 'done').length,
    failed: items.filter((i) => ['stopped', 'error'].includes(i.state)).length,
    active: current ? 1 : 0,
    queued,
    running: Boolean(current || queued),
    pct: Math.round(overall * 100),
    current,
    currentStep: current ? STEPS[currentStep(current) ?? 0] : null,
    etaSec,
    lines: results.reduce((n, f) => n + f.lines.length, 0),
    warnings: results.reduce((n, f) => n + f.warnings.filter((w) => w.severity !== 'low').length, 0),
  };
}

function RunProgress({ run }) {
  const eta = run.etaSec === null ? 'beräknar tid kvar…' : run.etaSec < 60 ? `cirka ${run.etaSec} s kvar` : `cirka ${Math.ceil(run.etaSec / 60)} min kvar`;
  return (
    <section className={`card run ${run.running ? '' : 'run-done'}`} aria-label="Tolkningens förlopp">
      <div className="run-head">
        <h2>{run.running ? 'Tolkning pågår' : 'Tolkningen är klar'}</h2>
        <span className="muted">{run.finished} av {run.total} filer klara</span>
        <span className="run-pct">{run.pct} %</span>
      </div>
      <div className="run-bar" role="progressbar" aria-label="Tolkning av alla filer" aria-valuemin={0} aria-valuemax={100} aria-valuenow={run.pct}>
        <span style={{ width: `${run.pct}%` }} />
      </div>
      <div className="run-foot" aria-live="polite">
        {run.running ? (
          <>
            <span>{run.current ? <>Nu: <strong>{run.current.name}</strong> – {STEP_LONG[run.currentStep]}</> : 'Väntar på ledig tolkare'}</span>
            <span className="muted run-eta">{eta}</span>
          </>
        ) : (
          <span>{run.done} {run.done === 1 ? 'fil tolkad' : 'filer tolkade'} · {fmtNum(run.lines)} prognosrader · {run.warnings} avvikelser{run.failed ? ` · ${run.failed} kunde inte tolkas` : ''}</span>
        )}
      </div>
    </section>
  );
}

/** Sant när media-frågan matchar, och uppdateras när fönstret ändrar storlek. */
function useMedia(query) {
  const get = () => typeof window !== 'undefined' && window.matchMedia(query).matches;
  const [match, setMatch] = useState(get);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

/** Resultatet under en fil i kön. Rullas fram när det öppnas. */
function InlineResult({ children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, []);
  return <div ref={ref} className="queue-result" aria-label="Tolkat resultat">{children}</div>;
}

function QueueItem({ it, selected, open = false, onSelect, onRemove, notify, children }) {
  const bad = ['stopped', 'error'].includes(it.state);
  const pct = Math.round(itemProgress(it) * 100);
  const cur = currentStep(it);
  const note = it.state === 'error' ? it.error
    : it.state === 'queued' ? 'Väntar på ledig tolkare'
      : it.state === 'running' ? `${STEP_LABELS[STEPS[cur ?? 0]]} – ${STEP_LONG[STEPS[cur ?? 0]]}`
        : resultSummary(it.result) + (it.result && !it.result.saved && it.state === 'done' ? ' · torrkörning, ej sparad' : '');
  return (
    <div className={`queue-item ${open ? 'open' : ''}`}>
      <div className={`file-icon ${bad ? 'bad' : ''}`}><IconFile size={16} />{it.label}</div>
      <div style={{ minWidth: 0 }}>
        <div className="q-top">
          <span className="q-name" title={it.name}>{it.name}</span>
          <span className="q-size">{fmtSize(it.size)}</span>
          <span className={`q-state ${bad ? 'bad' : it.state === 'queued' ? 'wait' : ''}`}>
            {{ queued: 'I kö', running: `${pct} %`, done: 'Klar', stopped: 'Stoppad', error: 'Fel' }[it.state]}
          </span>
        </div>
        <div className="q-bar" role="progressbar" aria-label={`Tolkning av ${it.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <span className={bad ? 'bad' : it.state === 'done' ? 'done' : ''} style={{ width: `${pct}%` }} />
        </div>
        <div className="q-steps">
          {STEPS.map((k) => <span key={k} className={`q-step ${it.steps[k] ?? ''}`}>{STEP_LABELS[k]}</span>)}
        </div>
        <div className={`q-msg ${bad ? 'bad' : ''}`}>{note}</div>
      </div>
      <div className="q-actions">
        {it.state === 'done' && <button className={`btn btn-sm ${selected ? 'btn-selected' : ''}`} aria-pressed={selected} aria-expanded={open || undefined} onClick={onSelect}>{open ? 'Dölj resultat' : 'Visa resultat'}</button>}
        {bad && <button className="btn btn-sm btn-warn" onClick={() => notify('Filen sparas inte. Lägg in prognosen för hand eller välj en annan tolkningsmall.')}>Manuell hantering</button>}
        {it.state !== 'running' && <button className="btn btn-icon" aria-label={`Ta bort ${it.name} från kön`} onClick={onRemove}><IconX size={14} /></button>}
      </div>
      {children}
    </div>
  );
}

function ResultPanel({ item, index, onIndex, queue, notify, refresh }) {
  const [busy, setBusy] = useState(false);
  const f = item?.result?.forecasts?.[index];
  if (!item || !item.result) {
    return <div className="card"><div className="card-head"><h2>Tolkat resultat</h2></div><div className="empty">Välj en färdig fil i kön för att se prognosraderna som tolkades ur den.</div></div>;
  }
  if (!f) {
    return (
      <div className="card">
        <div className="card-head"><h2>Tolkat resultat</h2></div>
        <div className="muted" style={{ fontSize: 12 }}>{item.name}</div>
        <div className="alert alert-info" style={{ marginTop: 10 }}>{resultSummary(item.result)}</div>
      </div>
    );
  }
  const list = item.result.forecasts;
  const cmp = f.totals?.comparison;
  const changes = new Map((cmp?.changes ?? []).map((c) => [c.sku, c]));
  const pct = fileChangePct(f);
  // Gruppera rader per artikel
  const arts = [];
  for (const l of f.lines) {
    const last = arts.at(-1);
    if (last && last.sku === l.sku && last.site === l.site) last.rows.push(l);
    else arts.push({ sku: l.sku, site: l.site, description: l.description, unit: l.unit, rows: [l] });
  }
  const isNew = (sku) => cmp?.newSkus?.includes(sku);

  async function approve() {
    setBusy(true);
    try {
      const saved = await api.updateForecast(f.id, { status: 'approved' });
      queue.updateResultForecast(item.id, index, { status: saved.status });
      notify(`Prognosen från ${f.customer ?? 'kunden'} är godkänd`);
      refresh();
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 4 }}><h2>Tolkat resultat</h2>{f.status && <FcStatusBadge status={f.status} />}</div>
      <div className="muted" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</div>
      {list.length > 1 && (
        <div className="filter-chips" style={{ marginTop: 10 }}>
          {list.map((x, i) => <button key={i} className={i === index ? 'on' : ''} onClick={() => onIndex(i)}>{x.customer ?? `Prognos ${i + 1}`}</button>)}
        </div>
      )}
      <div className="result-tags">
        <span className="tag">Kund: {f.customer ?? 'okänd'}</span>
        <span className="tag">Period: {fmtDate(f.totals.from)} – {fmtDate(f.totals.to, { year: true })}</span>
        <span className="tag">{fmtNum(f.totals.articles)} artiklar · {fmtNum(f.totals.rows)} rader</span>
        <span className="tag">{cmp ? `Mot förra (${fmtDate(cmp.previousDate, { year: true })}): ${fmtPct(pct, 0)}` : 'Ingen förra prognos'}</span>
      </div>
      {f.warnings.length > 0 && (
        <div className="dev-list" style={{ marginTop: 12 }}>
          {[...f.warnings].sort((a, b) => RANK[a.severity] - RANK[b.severity]).map((w, i) => (
            <div className="dev-item" key={i} style={{ gridTemplateColumns: '54px 1fr' }}><SeverityBadge severity={w.severity} /><div style={{ fontSize: 12 }}>{w.message}</div></div>
          ))}
        </div>
      )}
      <div className="result-lines" style={{ maxHeight: 420, overflow: 'auto' }}>
        {arts.slice(0, 60).map((a, i) => {
          const c = changes.get(a.sku);
          const flag = isNew(a.sku) ? { text: 'Ny artikel', cls: 'flag-bad' }
            : c ? { text: `${c.pct === null ? '' : fmtPct(c.pct, 0)} ${c.month ? `(${fmtPeriod(c.month)})` : ''}`.trim(), cls: Math.abs(c.pct ?? 100) >= 30 ? 'sev-high' : 'flag-bad' }
              : cmp ? { text: 'Inom tolerans', cls: 'flag-ok' } : null;
          return (
            <div className="fc-result-art" key={i}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                <div style={{ minWidth: 0 }}><strong>{a.sku}</strong> {a.description && <span className="muted">{a.description}</span>}{a.site && <div className="muted" style={{ fontSize: 11 }}>{a.site}</div>}</div>
                {flag && <span className={`badge ${flag.cls}`}>{flag.text}</span>}
              </div>
              <div className="rows">{fmtNum(a.rows.reduce((n, r) => n + (r.quantity ?? 0), 0))} {a.unit.toLowerCase()} · {a.rows.slice(0, 6).map((r) => `${fmtDate(r.date)}: ${fmtNum(r.quantity)}`).join(' · ')}{a.rows.length > 6 ? ` · +${a.rows.length - 6} till` : ''}</div>
            </div>
          );
        })}
        {arts.length > 60 && <div className="muted" style={{ fontSize: 12, paddingTop: 8 }}>+ {arts.length - 60} artiklar till</div>}
      </div>
      <div className="button-row">
        <button className="btn btn-primary" onClick={approve} disabled={!f.id || busy || f.status === 'approved'} title={f.id ? undefined : 'Torrkörning – prognosen är inte sparad'}>
          {f.status === 'approved' ? 'Prognosen är godkänd' : 'Godkänn prognosen'}
        </button>
        <button className="btn" disabled={!f.id} onClick={() => go(f.warnings.some((w) => w.severity !== 'low') ? `/avvikelser?forecast=${f.id}` : `/prognoser/${f.id}`)}>
          {f.warnings.some((w) => w.severity !== 'low') ? 'Granska avvikelser' : 'Öppna prognosen'}
        </button>
      </div>
    </div>
  );
}
