import { useEffect, useState } from 'react';
import { api, fmtSize, fmtTime } from '../lib.js';

export default function Settings({ health, notify, refresh, version }) {
  const [imports, setImports] = useState([]);
  useEffect(() => { api.imports().then(setImports).catch(() => {}); }, [version]);

  async function reset() {
    if (!window.confirm('Töm all testdata (ordrar och importlogg)? Det går inte att ångra.')) return;
    try {
      await api.reset();
      notify('Testdata tömd');
      refresh();
    } catch (e) {
      notify(e.message);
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
                <thead><tr><th>Tid</th><th>Fil</th><th>Format</th><th className="num">Storlek</th><th className="num">Ordrar</th><th className="num">Rader</th><th className="num">Avvikelser</th><th>Resultat</th></tr></thead>
                <tbody>
                  {imports.map((i) => (
                    <tr key={i.id}>
                      <td>{fmtTime(i.createdAt)}</td>
                      <td>{i.fileName}</td>
                      <td>{i.format ?? '–'}</td>
                      <td className="num">{fmtSize(i.fileSize ?? 0)}</td>
                      <td className="num">{i.orderCount}</td>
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
          <p className="muted" style={{ marginTop: 0 }}>Töm alla ordrar och importer. Kräver <code>ALLOW_RESET=true</code> på servern.</p>
          <button className="btn btn-danger-text" onClick={reset}>Töm testdata</button>
        </div>
      </div>
    </>
  );
}
