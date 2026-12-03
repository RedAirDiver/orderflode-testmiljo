import { useRef, useState } from 'react';
import { STATUS, SEVERITY, FLOW, fmtNum, fmtPeriod, fmtShort, fmtPct } from '../lib.js';
import { IconUpload } from './Icons.jsx';

export const StatusBadge = ({ status }) => (
  <span className={`badge st-${status}`}>{STATUS[status]?.label ?? status}</span>
);

export const SeverityBadge = ({ severity }) => (
  <span className={`badge sev-${severity}`}>{SEVERITY[severity] ?? severity}</span>
);

export function Kpi({ label, value, sub, tone }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className={`value ${tone === 'danger' ? 'danger' : ''}`}>{value}</div>
      <div className={`sub ${tone ?? ''}`}>{sub}</div>
    </div>
  );
}

/** Orderstatus: segmenterad stapel + rutor per steg i flödet. */
export function StatusOverview({ byStatus, onPick }) {
  const counts = FLOW.map((s) => ({ s, n: s === 'parsed' ? byStatus.parsed + byStatus.deviation : byStatus[s] ?? 0 }));
  const total = counts.reduce((a, c) => a + c.n, 0);
  return (
    <>
      <div className="status-bar" role="img" aria-label="Fördelning per status">
        {total > 0 && counts.filter((c) => c.n).map((c) => (
          <span key={c.s} style={{ flex: c.n, background: STATUS[c.s].color }} title={`${STATUS[c.s].label}: ${c.n}`} />
        ))}
      </div>
      <div className="status-tiles">
        {counts.map(({ s, n }) => (
          <button key={s} className="status-tile" onClick={() => onPick?.(s)}>
            <div className="name"><span className="dot" style={{ background: STATUS[s].color }} />{STATUS[s].label}</div>
            <div className="num">{n}</div>
            <div className="hint">
              {s === 'parsed' && byStatus.deviation ? `${byStatus.deviation} med avvikelse` : STATUS[s].hint}
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

/** Orderingång per vecka – utfall och prognos (streckad). */
export function IntakeChart({ intake, currentWeek, height = 190 }) {
  const [metric, setMetric] = useState('value');
  const values = intake.map((b) => (metric === 'value' ? b.value : b.count));
  const max = Math.max(...values, 1);
  const unit = metric === 'value' ? (max >= 1e6 ? 'MSEK' : 'tkr') : 'st';
  const label = (v) => {
    if (metric === 'count') return fmtNum(v);
    return unit === 'MSEK' ? fmtNum(Math.round(v / 1e5) / 10) : fmtNum(Math.round(v / 1e3));
  };
  return (
    <>
      <div className="card-head">
        <h2>Orderingång och prognos</h2>
        <div className="seg">
          <button className={metric === 'value' ? 'on' : ''} onClick={() => setMetric('value')}>{unit === 'st' ? 'Värde' : unit}</button>
          <button className={metric === 'count' ? 'on' : ''} onClick={() => setMetric('count')}>Antal ordrar</button>
        </div>
      </div>
      <div className="chart" style={{ height }}>
        {intake.map((b, i) => (
          <div className="col" key={b.key}>
            <div className="val">{values[i] ? label(values[i]) : ''}</div>
            <div className={`bar ${b.forecast ? 'fc' : ''}`} style={{ height: `${(values[i] / max) * 82}%` }} title={`v${b.week}: ${label(values[i])} ${unit}`} />
          </div>
        ))}
      </div>
      <div className="chart-x">
        {intake.map((b) => <span key={b.key} className={b.week === currentWeek && !b.forecast ? 'now' : ''}>v{b.week}</span>)}
      </div>
      <div className="legend">
        <span><i style={{ background: 'var(--brand)' }} />Utfall</span>
        <span><i style={{ background: 'var(--brand-100)', border: '1.5px dashed var(--brand-300)' }} />Prognos</span>
        <span className="note">Prognos = glidande medel av fyra senaste veckorna</span>
      </div>
    </>
  );
}

/**
 * Senaste prognosen mot förra versionen per period. En stapel per version,
 * förra versionen streckad. Klick på en period anropar onSelect.
 */
export function CompareChart({ periods, totals, showPrev = true, selected, onSelect, currentKey, height = 210, label }) {
  const rows = periods.map((p) => ({ p, now: totals[p]?.now ?? 0, prev: totals[p]?.prev ?? 0 }));
  const top = (r) => Math.max(r.now, showPrev ? r.prev : 0);
  const max = Math.max(1, ...rows.map(top)) * 1.15;
  if (!rows.length) return <div className="empty">Ingen prognosdata för perioden.</div>;
  return (
    <div className="cmp" role="group" aria-label={label}>
      <div className="cmp-plot" style={{ height }}>
        {rows.map((r) => {
          const on = selected === r.p;
          const diff = r.prev ? ((r.now - r.prev) / r.prev) * 100 : null;
          const title = `${fmtPeriod(r.p)}: ${fmtNum(Math.round(r.now))} st${showPrev ? ` · förra ${fmtNum(Math.round(r.prev))} st${diff !== null ? ` (${fmtPct(diff, 0)})` : ''}` : ''}`;
          const Tag = onSelect ? 'button' : 'div';
          return (
            <Tag key={r.p} type={onSelect ? 'button' : undefined} className={`cmp-col ${on ? 'on' : ''}`} onClick={onSelect ? () => onSelect(on ? null : r.p) : undefined} aria-pressed={onSelect ? on : undefined} title={title} aria-label={title}>
              <span className="cmp-val">{r.now ? fmtShort(r.now) : ''}</span>
              <span className="cmp-bars" style={{ height: `${(top(r) / max) * 100}%` }}>
                {showPrev && <span className="cmp-bar prev" style={{ height: `${top(r) ? (r.prev / top(r)) * 100 : 0}%` }} />}
                <span className="cmp-bar now" style={{ height: `${top(r) ? (r.now / top(r)) * 100 : 0}%` }} />
              </span>
            </Tag>
          );
        })}
      </div>
      <div className="cmp-x">
        {rows.map((r) => <span key={r.p} className={r.p === currentKey ? 'now' : r.p === selected ? 'sel' : ''}>{fmtPeriod(r.p).replace(/ \d\d$/, '')}</span>)}
      </div>
      <div className="legend">
        <span><i style={{ background: 'var(--brand)' }} />Senaste prognosen</span>
        {showPrev && <span><i style={{ background: 'var(--brand-100)', border: '1.5px dashed var(--brand-400)' }} />Förra versionen</span>}
        <span className="note">Antal enligt kundernas prognosfiler. Priser finns inte i filerna.</span>
      </div>
    </div>
  );
}

/** Dra-och-släpp-yta för filer. */
export function Dropzone({ onFiles, compact = false, children }) {
  const [over, setOver] = useState(false);
  const input = useRef(null);
  const pick = () => input.current?.click();
  const handle = (list) => list?.length && onFiles([...list]);
  return (
    <div
      className={`dropzone ${compact ? 'dropzone-mini' : ''} ${over ? 'over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); handle(e.dataTransfer.files); }}
    >
      <input ref={input} type="file" multiple hidden onChange={(e) => { handle(e.target.files); e.target.value = ''; }} />
      {compact ? (
        <>
          <div className="icon-box"><IconUpload /></div>
          <div className="txt"><strong>Dra hit prognosfiler</strong>PDF, Excel, CSV, XML, EDIFACT eller text</div>
          <button className="btn btn-primary" onClick={pick}>Välj filer</button>
        </>
      ) : (
        <>
          <div className="icon-box"><IconUpload size={22} /></div>
          <h3>Dra och släpp prognosfiler här</h3>
          <div className="or">eller</div>
          <button className="btn btn-primary" onClick={pick}>Välj filer på datorn</button>
          {children}
        </>
      )}
    </div>
  );
}

/**
 * Knapp med bekräftelse direkt på sidan. Används i stället för
 * window.confirm, som vissa webbläsare och inbäddade vyer tyst avbryter.
 */
export function ConfirmButton({ label, question, confirmLabel = 'Ja', onConfirm, disabled = false, className = 'btn' }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking) return <button type="button" className={className} disabled={disabled} onClick={() => setAsking(true)}>{label}</button>;
  return (
    <span className="confirm-inline" role="group" aria-label={question}>
      <span className="confirm-q">{question}</span>
      <button type="button" className="btn btn-danger" disabled={busy} autoFocus onClick={async () => {
        setBusy(true);
        try { await onConfirm(); } finally { setBusy(false); setAsking(false); }
      }}>{busy ? 'Arbetar…' : confirmLabel}</button>
      <button type="button" className="btn" disabled={busy} onClick={() => setAsking(false)}>Avbryt</button>
    </span>
  );
}

export function Toast({ message }) {
  return message ? <div className="toast" role="status">{message}</div> : null;
}
