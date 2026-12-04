import { useEffect, useRef } from 'react';
import { fmtDate, fmtNum } from '../lib.js';

const when = (x) => (x.forecastDate ? `prognosdatum ${fmtDate(x.forecastDate, { year: true })}` : 'okänt prognosdatum');
const rows = (x) => (x.rows ? ` · ${fmtNum(x.rows)} rader` : '');

/**
 * Bara kundens två senaste prognoser sparas. När en ny läses in visas vad som
 * kommer att hända, och den äldsta tas bort först när användaren tryckt OK.
 */
export default function ReplaceDialog({ item, onConfirm, onCancel }) {
  const okRef = useRef(null);
  useEffect(() => {
    okRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item.id]);

  const plans = item.result?.replacement ?? [];
  const removeCount = plans.reduce((n, p) => n + p.remove.length, 0);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="replace-title" aria-describedby="replace-desc">
        <h2 id="replace-title">Ersätta kundens äldsta prognos?</h2>
        <p id="replace-desc" className="modal-lead">
          Bara de två senaste prognoserna per kund sparas. När du trycker <strong>OK</strong> händer följande:
        </p>
        {plans.map((p) => (
          <div className="modal-plan" key={p.customerKey}>
            <div className="modal-customer">{p.customer ?? 'Okänd kund'}</div>
            <ul className="plan-list">
              <li className="plan-new">
                <span className="plan-tag">Läses in</span>
                <span><strong>{item.name}</strong><br /><span className="muted">{when(p.forecast)}{rows(p.forecast)} · blir den aktuella prognosen</span></span>
              </li>
              {p.keep.map((x) => (
                <li className="plan-keep" key={x.id}>
                  <span className="plan-tag">Behålls</span>
                  <span><strong>{x.fileName}</strong><br /><span className="muted">{when(x)}{rows(x)} · blir förra prognosen och den nya jämförs med den</span></span>
                </li>
              ))}
              {p.remove.map((x) => (
                <li className="plan-remove" key={x.id}>
                  <span className="plan-tag">Tas bort</span>
                  <span><strong>{x.fileName}</strong><br /><span className="muted">{when(x)}{rows(x)} · tas bort med alla rader</span></span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="modal-note">{removeCount === 1 ? 'Prognosen som tas bort' : `De ${removeCount} prognoserna som tas bort`} går inte att få tillbaka. Trycker du Avbryt läses filen inte in och inget tas bort.</p>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onCancel}>Avbryt</button>
          <button type="button" className="btn btn-primary" ref={okRef} onClick={onConfirm}>OK</button>
        </div>
      </div>
    </div>
  );
}
