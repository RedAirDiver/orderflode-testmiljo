import { useEffect, useMemo, useState } from 'react';
import { api, fmtDate, fmtNum, fmtSize, go } from '../lib.js';
import { SeverityBadge } from '../components/Shared.jsx';
import { Dropzone } from '../components/Shared.jsx';
import { IconFile, IconX } from '../components/Icons.jsx';
import { summary } from './Overview.jsx';

const STEP_LABELS = { read: 'Läser', format: 'Format', extract: 'Extraherar', match: 'Matchar', validate: 'Validerar' };
const PASTE_EXAMPLE = `Ordernummer: 40-2199
Kund: Testkund AB
Orderdatum: 2026-11-27
Leveransdatum: 2026-12-18

IP-10432   Svetsad konsol S355   10 st   1 250,00
IP-41260   Fräst lagerhus         4 st   1 120,00`;

export default function ImportPage({ queue, notify, refresh }) {
  const { items, options, setOptions } = queue;
  const [tab, setTab] = useState('files');
  const [paste, setPaste] = useState({ content: '', name: '', format: 'auto' });
  const [selected, setSelected] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [loadingSamples, setLoadingSamples] = useState(false);

  useEffect(() => {
    Promise.all([api.orders({ limit: 1000 }).catch(() => []), api.forecasts().catch(() => [])])
      .then(([os, fs]) => setCustomers([...new Set([...os, ...fs].map((o) => o.customer).filter(Boolean))].sort()));
  }, []);

  // Välj senast klara fil automatiskt
  useEffect(() => {
    const last = [...items].reverse().find((i) => i.result?.orders?.length || i.result?.forecasts?.length);
    if (last && (!selected || !items.some((i) => i.id === selected.itemId))) setSelected({ itemId: last.id, index: 0 });
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  const totals = useMemo(() => {
    const finished = items.filter((i) => ['done', 'stopped', 'error'].includes(i.state));
    const orders = items.flatMap((i) => [...(i.result?.orders ?? []), ...(i.result?.forecasts ?? [])]);
    return {
      total: items.length,
      finished: finished.length,
      done: items.filter((i) => i.state === 'done').length,
      failed: items.filter((i) => ['stopped', 'error'].includes(i.state)).length,
      running: items.filter((i) => i.state === 'running').length,
      queued: items.filter((i) => i.state === 'queued').length,
      lines: orders.reduce((n, o) => n + o.lines.length, 0),
      warnings: orders.reduce((n, o) => n + o.warnings.filter((w) => w.severity !== 'low').length, 0),
    };
  }, [items]);

  async function trySamples() {
    setLoadingSamples(true);
    try {
      const names = await api.samples();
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
  const order = sel?.result?.orders?.[selected.index] ?? sel?.result?.forecasts?.[selected.index];

  return (
    <>
      <div className="page-head">
        <div>
          <a className="back" href="#/oversikt">← Översikt</a>
          <h1>Filimport och tolkning</h1>
          <p>Släpp ordrar eller kundprognoser i valfritt format, eller klistra in text. Prognoser (leveransplaner) känns igen automatiskt, sammanställs under Prognoser och jämförs med kundens förra prognos.</p>
        </div>
        <button className="btn" onClick={trySamples} disabled={loadingSamples}>{loadingSamples ? 'Hämtar…' : 'Prova med exempelfiler'}</button>
      </div>

      <div className="grid grid-import">
        <div className="stack">
          <div className="card" style={{ padding: tab === 'files' ? 0 : undefined, border: tab === 'files' ? 0 : undefined, background: tab === 'files' ? 'transparent' : undefined, boxShadow: 'none' }}>
            <div className="tabs" style={{ padding: tab === 'files' ? '0 4px' : 0 }}>
              <button className={tab === 'files' ? 'on' : ''} onClick={() => setTab('files')}>Filer</button>
              <button className={tab === 'paste' ? 'on' : ''} onClick={() => setTab('paste')}>Klistra in text</button>
            </div>
            {tab === 'files' ? (
              <Dropzone onFiles={queue.enqueueFiles}>
                <div className="chips">{['PDF', 'EXCEL', 'CSV', 'XML', 'EDIFACT', 'TEXT'].map((c) => <span className="chip" key={c}>{c}</span>)}</div>
              </Dropzone>
            ) : (
              <form className="stack" onSubmit={submitPaste} style={{ gap: 12 }}>
                <label className="field">
                  Text att tolka (XML, EDIFACT, CSV eller fritext från t.ex. e-post)
                  <textarea value={paste.content} onChange={(e) => setPaste({ ...paste, content: e.target.value })} placeholder={PASTE_EXAMPLE} spellCheck={false} />
                </label>
                <div className="options">
                  <label className="field">Namn i kön
                    <input value={paste.name} onChange={(e) => setPaste({ ...paste, name: e.target.value })} placeholder="Inklistrad text" />
                  </label>
                  <label className="field">Format
                    <select value={paste.format} onChange={(e) => setPaste({ ...paste, format: e.target.value })}>
                      <option value="auto">Identifiera automatiskt</option>
                      <option value="xml">XML</option>
                      <option value="edifact">EDIFACT</option>
                      <option value="csv">CSV / TSV</option>
                      <option value="text">Fritext</option>
                    </select>
                  </label>
                  <div className="field" style={{ justifyContent: 'flex-end' }}>
                    <span className="sr-only">Tolka</span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="btn" onClick={() => setPaste({ ...paste, content: PASTE_EXAMPLE })}>Exempel</button>
                      <button className="btn btn-primary" style={{ flex: 1 }} disabled={!paste.content.trim()}>Tolka text</button>
                    </div>
                  </div>
                </div>
              </form>
            )}
          </div>

          <div className="options">
            <label className="field">Dokumenttyp
              <select value={options.kind} onChange={(e) => setOptions({ ...options, kind: e.target.value })}>
                <option value="auto">Identifiera automatiskt</option>
                <option value="forecast">Prognos / leveransplan</option>
                <option value="order">Order</option>
              </select>
            </label>
            <label className="field">Kund
              <input list="customer-list" value={options.customer} onChange={(e) => setOptions({ ...options, customer: e.target.value })} placeholder="Identifiera automatiskt" />
              <datalist id="customer-list">{customers.map((c) => <option key={c} value={c} />)}</datalist>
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
                <option value="review">Skicka till kontroll</option>
                <option value="dryrun">Torrkörning – spara inte</option>
              </select>
            </label>
          </div>

          <div className="card">
            <div className="card-head">
              <h2>Tolkningskö <span className="meta" style={{ fontWeight: 400, marginLeft: 8 }}>{totals.running} pågår · {totals.queued} i kö · {totals.done} klara</span></h2>
              {totals.finished > 0 && <button className="link-btn" onClick={queue.clearDone}>Rensa klara</button>}
            </div>
            {items.length === 0 && <div className="empty">Kön är tom. Släpp filer ovan, klistra in text eller prova med exempelfiler.</div>}
            {items.map((it) => {
              const bad = ['stopped', 'error'].includes(it.state);
              return (
                <div className="queue-item" key={it.id}>
                  <div className={`file-icon ${bad ? 'bad' : ''}`}><IconFile size={16} />{it.label}</div>
                  <div style={{ minWidth: 0 }}>
                    <div className="q-top">
                      <span className="q-name" title={it.name}>{it.name}</span>
                      <span className="q-size">{fmtSize(it.size)}</span>
                      <span className={`q-state ${bad ? 'bad' : it.state === 'done' ? '' : 'wait'}`}>
                        {{ queued: 'I kö', running: 'Tolkar…', done: 'Klar', stopped: 'Stoppad', error: 'Fel' }[it.state]}
                      </span>
                    </div>
                    <div className="steps">
                      {Object.entries(STEP_LABELS).map(([k, label]) => <span key={k} className={`step ${it.steps[k] ?? ''}`}>{label}</span>)}
                    </div>
                    <div className={`q-msg ${bad ? 'bad' : ''}`}>
                      {it.state === 'error' ? it.error : summary(it.result)}
                      {it.result && !it.result.saved && it.state === 'done' && ' · torrkörning, ej sparad'}
                    </div>
                  </div>
                  <div className="q-actions">
                    {it.state === 'done' && <button className={`btn btn-sm ${selected?.itemId === it.id ? 'btn-primary' : ''}`} onClick={() => setSelected({ itemId: it.id, index: 0 })}>Visa resultat</button>}
                    {bad && <button className="btn btn-sm btn-warn" onClick={() => notify('Manuell hantering: filen sparas inte. Lägg upp ordern för hand eller justera tolkningsmallen.')}>Manuell hantering</button>}
                    {it.state !== 'running' && <button className="btn btn-icon" aria-label={`Ta bort ${it.name} från kön`} onClick={() => queue.remove(it.id)}><IconX size={14} /></button>}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="foot-note">Filerna tolkas på servern och lagras i testmiljöns databas. Använd endast testdata.</p>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-head"><h2>Den här importen</h2></div>
            <div className="summary-total"><span>Totalt</span><strong>{totals.total ? Math.round((totals.finished / totals.total) * 100) : 0} %</strong></div>
            <div className="progress"><span style={{ width: `${totals.total ? (totals.finished / totals.total) * 100 : 0}%` }} /></div>
            <div className="mini-stats">
              <div className="mini-stat"><div className="l">Filer klara</div><div className="v">{totals.done} / {totals.total}</div></div>
              <div className="mini-stat"><div className="l">Rader</div><div className="v">{fmtNum(totals.lines)}</div></div>
              <div className="mini-stat"><div className="l">Avvikelser</div><div className={`v ${totals.warnings ? 'danger' : ''}`}>{totals.warnings}</div></div>
              <div className="mini-stat"><div className="l">Kunde inte tolkas</div><div className="v">{totals.failed}</div></div>
            </div>
          </div>

          <ResultPanel item={sel} index={selected?.index ?? 0} order={order} onIndex={(index) => setSelected({ ...selected, index })} queue={queue} notify={notify} refresh={refresh} />
        </div>
      </div>
    </>
  );
}

function ResultPanel({ item, index, order, onIndex, queue, notify, refresh }) {
  const [busy, setBusy] = useState(false);
  if (!item || !order) {
    return <div className="card"><div className="card-head"><h2>Tolkat resultat</h2></div><div className="empty">Välj ”Visa resultat” på en fil i kön.</div></div>;
  }
  if (item.result.kind === 'forecast') return <ForecastResult item={item} index={index} forecast={order} onIndex={onIndex} />;
  const orders = item.result.orders;

  async function createOrder() {
    setBusy(true);
    try {
      const saved = order.id
        ? await api.updateOrder(order.id, { status: 'confirmed' })
        : await api.createOrder({ ...order, status: order.warnings.length ? 'deviation' : 'confirmed' });
      queue.updateResultOrder(item.id, index, { id: saved.id, status: saved.status });
      notify(saved.status === 'confirmed' ? `Order ${order.orderNumber ?? ''} bekräftad` : 'Ordern sparades med avvikelser');
      refresh();
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 4 }}><h2>Tolkat resultat</h2></div>
      <div className="muted" style={{ fontSize: 12 }}>{item.name}</div>
      {orders.length > 1 && (
        <div className="filter-chips" style={{ marginTop: 10 }}>
          {orders.map((o, i) => <button key={i} className={i === index ? 'on' : ''} onClick={() => onIndex(i)}>{o.orderNumber ?? `Order ${i + 1}`}</button>)}
        </div>
      )}
      <div className="result-tags">
        <span className="tag">Kund: {order.customer ?? 'okänd'}</span>
        <span className="tag">Ordernr: {order.orderNumber ?? 'saknas'}</span>
        {order.reference && <span className="tag">Ref: {order.reference}</span>}
        {order.deliveryDate && <span className="tag">Lev: {fmtDate(order.deliveryDate)}</span>}
      </div>
      {order.warnings.length > 0 && (
        <div className="alert alert-error" style={{ marginTop: 10, fontSize: 12 }}>
          {order.warnings.map((w, i) => <div key={i}>• {w.message}</div>)}
        </div>
      )}
      <div className="result-lines">
        {order.lines.map((l) => (
          <div className="result-line" key={l.lineNo}>
            <span className="n">{l.lineNo}</span>
            <div>
              <strong>{l.sku ?? '–'}</strong>
              <div>{l.description}</div>
              <div className="d">{fmtNum(l.quantity)} st{l.unitPrice !== null ? ` · ${fmtNum(l.unitPrice)} kr` : ''}{l.deliveryDate ? ` · lev. ${fmtDate(l.deliveryDate)}` : ''}</div>
            </div>
            <span className={`badge ${l.flags?.length ? 'flag-bad' : 'flag-ok'}`}>{l.flags?.length ? l.flags[0] : 'Matchad'}</span>
          </div>
        ))}
      </div>
      <div className="button-row">
        <button className="btn btn-primary" onClick={createOrder} disabled={busy || order.status === 'confirmed'}>
          {order.status === 'confirmed' ? 'Order skapad' : 'Skapa order'}
        </button>
        {order.id
          ? <button className="btn" onClick={() => go(`/ordrar/${order.id}`)}>{order.warnings.length ? 'Granska avvikelser' : 'Öppna order'}</button>
          : <button className="btn" disabled title="Torrkörning – ordern är inte sparad">Granska avvikelser</button>}
      </div>
    </div>
  );
}

const RANK = { high: 0, medium: 1, low: 2 };

function ForecastResult({ item, index, forecast: f, onIndex }) {
  const list = item.result.forecasts;
  // Gruppera rader per artikel för förhandsvisning
  const arts = [];
  for (const l of f.lines) {
    const last = arts.at(-1);
    if (last && last.sku === l.sku && last.site === l.site) last.rows.push(l);
    else arts.push({ sku: l.sku, site: l.site, description: l.description, unit: l.unit, rows: [l] });
  }
  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 4 }}><h2>Tolkad prognos</h2></div>
      <div className="muted" style={{ fontSize: 12 }}>{item.name}</div>
      {list.length > 1 && (
        <div className="filter-chips" style={{ marginTop: 10 }}>
          {list.map((x, i) => <button key={i} className={i === index ? 'on' : ''} onClick={() => onIndex(i)}>{x.customer ?? `Prognos ${i + 1}`}</button>)}
        </div>
      )}
      <div className="result-tags">
        <span className="tag">Kund: {f.customer ?? 'okänd'}</span>
        {f.customerNumber && <span className="tag">Kundnr: {f.customerNumber}</span>}
        {f.supplierNumber && <span className="tag">Vårt lev.nr: {f.supplierNumber}</span>}
        <span className="tag">Prognosdatum: {fmtDate(f.forecastDate, { year: true })}</span>
        <span className="tag">{fmtNum(f.totals.articles)} artiklar · {fmtNum(f.totals.rows)} rader</span>
        <span className="tag">{fmtDate(f.totals.from)} – {fmtDate(f.totals.to, { year: true })}</span>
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
          const flags = [...new Set(a.rows.flatMap((r) => r.flags))];
          return (
            <div className="fc-result-art" key={i}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div><strong>{a.sku}</strong> {a.description && <span className="muted">{a.description}</span>}{a.site && <div className="muted" style={{ fontSize: 11 }}>{a.site}</div>}</div>
                <strong style={{ whiteSpace: 'nowrap' }}>{fmtNum(a.rows.reduce((n, r) => n + (r.quantity ?? 0), 0))} {a.unit.toLowerCase()}</strong>
              </div>
              <div className="rows">{a.rows.slice(0, 8).map((r) => `${fmtDate(r.date)}: ${fmtNum(r.quantity)}`).join(' · ')}{a.rows.length > 8 ? ` · +${a.rows.length - 8} till` : ''}</div>
              {flags.length > 0 && <div style={{ marginTop: 4 }}>{flags.slice(0, 4).map((fl) => <span key={fl} className="badge flag-bad" style={{ marginRight: 4 }}>{fl}</span>)}</div>}
            </div>
          );
        })}
        {arts.length > 60 && <div className="muted" style={{ fontSize: 12, paddingTop: 8 }}>+ {arts.length - 60} artiklar till</div>}
      </div>
      <div className="button-row">
        {f.id
          ? <button className="btn btn-primary" onClick={() => go(`/prognoser/${f.id}`)}>Granska prognos</button>
          : <button className="btn btn-primary" disabled title="Torrkörning – prognosen är inte sparad">Granska prognos</button>}
        <button className="btn" onClick={() => go('/prognoser')}>Sammanställning</button>
      </div>
    </div>
  );
}
