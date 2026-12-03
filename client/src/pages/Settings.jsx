import { useEffect, useState } from 'react';
import { api, fmtSize, fmtTime } from '../lib.js';
import { ConfirmButton } from '../components/Shared.jsx';

export default function Settings({ health, notify, refresh, version, queue }) {
  const [imports, setImports] = useState([]);
  useEffect(() => { api.imports().then(setImports).catch(() => {}); }, [version]);

  const [resetState, setResetState] = useState(null); // { ok, text }
  const allowReset = health?.allowReset;

  async function reset() {
    setResetState(null);
    try {
      await api.reset();
      queue?.clearDone();
      setResetState({ ok: true, text: 'Testdatan är tömd. Alla prognoser, ordrar och importer är borttagna.' });
      notify('Testdata tömd');
      refresh();
    } catch (e) {
      setResetState({ ok: false, text: e.message });
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Inställningar</h1>
          <p>Anslutning och importlogg för testmiljön. Konfigureras med miljövariabler (se README).</p>
        </div>
      </div>
      <div className="stack">
        <div className="card">
          <div className="card-head"><h2>Datalager</h2></div>
          {!health ? 'Kontrollerar…' : (
            <div className="meta-grid">
              <div><span>Typ</span><strong>{health.provider?.label}</strong></div>
              <div><span>Plats</span><strong style={{ wordBreak: 'break-all' }}>{health.provider?.location}</strong></div>
              <div><span>Anslutning</span><strong style={{ color: health.ok ? 'var(--ok)' : 'var(--danger)' }}>{health.ok ? 'OK' : 'Fel'}</strong></div>
              <div><span>Max filstorlek</span><strong>{health.maxUploadMb} MB</strong></div>
            </div>
          )}
          {health?.error && <div className="alert alert-error" style={{ marginTop: 12 }}>{health.error}</div>}
          {health?.provider?.provider === 'local' && (
            <div className="alert alert-info" style={{ marginTop: 12 }}>
              Kör med lokal JSON-fil. Sätt <code>SUPABASE_URL</code> och <code>SUPABASE_SECRET_KEY</code> i <code>.env</code> och kör <code>supabase/schema.sql</code> för att använda Supabase.
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head"><h2>Format som stöds</h2></div>
          <div className="filter-chips">
            {Object.values(health?.formats ?? {}).map((f) => <span key={f.label} className="chip">{f.label} <span className="muted" style={{ marginLeft: 6, fontWeight: 500 }}>{f.exts.join(' ')}</span></span>)}
          </div>
        </div>

        <div className="card">
          <div className="card-head"><h2>Importlogg</h2><span className="meta">senaste {imports.length}</span></div>
          {imports.length === 0 ? <div className="empty">Inga importer ännu.</div> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Tid</th><th>Fil</th><th>Format</th><th className="num">Storlek</th><th className="num">Rader</th><th className="num">Avvikelser</th><th>Resultat</th></tr></thead>
                <tbody>
                  {imports.map((i) => (
                    <tr key={i.id}>
                      <td>{fmtTime(i.createdAt)}</td>
                      <td>{i.fileName}</td>
                      <td>{i.format ?? '–'}</td>
                      <td className="num">{fmtSize(i.fileSize ?? 0)}</td>
                      <td className="num">{i.lineCount}</td>
                      <td className="num">{i.warningCount}</td>
                      <td>{i.status === 'done' ? <span className="badge flag-ok">Klar</span> : <span className="badge sev-high" title={i.message}>Stoppad</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head"><h2>Testdata</h2></div>
          <p className="muted" style={{ marginTop: 0 }}>Töm alla prognoser, ordrar och importer i {health?.provider?.label ?? 'datalagret'}. Det går inte att ångra.</p>
          {allowReset === false && (
            <div className="alert alert-info" style={{ marginBottom: 12 }}>
              <strong>Avstängt på den här servern.</strong> Tömning kräver miljövariabeln <code>ALLOW_RESET=true</code>.
              {' '}I Hostinger: hPanel → Websites → Node.js-appen → <em>Environment variables</em>, lägg till <code>ALLOW_RESET</code> med värdet <code>true</code> och driftsätt eller starta om appen.
              {' '}Lokalt: lägg raden i <code>.env</code> och starta om servern.
            </div>
          )}
          {resetState && <div className={`alert ${resetState.ok ? 'alert-info' : 'alert-error'}`} role="status" style={{ marginBottom: 12 }}>{resetState.text}</div>}
          <ConfirmButton
            label="Töm testdata"
            className="btn btn-danger-text"
            question="Töm all testdata? Det går inte att ångra."
            confirmLabel="Ja, töm allt"
            disabled={!health || allowReset === false}
            onConfirm={reset}
          />
        </div>
      </div>
    </>
  );
}
