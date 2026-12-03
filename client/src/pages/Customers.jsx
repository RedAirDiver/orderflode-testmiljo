import { useMemo } from 'react';
import { fileChangePct, fmtDate, fmtNum, fmtPct, go } from '../lib.js';
import { FcStatusBadge } from './Forecast.jsx';

// Kunder som identifierats i inlästa prognoser. Samma kund känns igen på
// kundnummer, annars på vårt leverantörsnummer hos kunden eller på namnet.
export default function Customers({ forecasts, loadError }) {
  const customers = useMemo(() => {
    const map = new Map();
    for (const f of forecasts ?? []) {
      const key = f.customerKey ?? `id:${f.id}`;
      if (!map.has(key)) map.set(key, { key, name: null, number: null, supplier: null, sources: new Set(), forecasts: 0, latest: null, lastLoaded: null });
      const c = map.get(key);
      c.name ??= f.customer;
      c.number ??= f.customerNumber;
      c.supplier ??= f.supplierNumber;
      c.sources.add(f.source);
      if (f.status !== 'replaced') c.forecasts += 1;
      // Listan kommer med senaste prognosdatum först
      if (!c.latest && f.status !== 'replaced') c.latest = f;
      if (!c.lastLoaded || (f.createdAt ?? '') > c.lastLoaded) c.lastLoaded = f.createdAt;
    }
    return [...map.values()].filter((c) => c.latest).sort((a, b) => (b.latest.totals?.quantity ?? 0) - (a.latest.totals?.quantity ?? 0));
  }, [forecasts]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Kunder</h1>
          <p>Kunder som identifierats i inlästa prognosfiler. Kopplas till kundregistret i affärssystemet i nästa steg.</p>
        </div>
      </div>
      {loadError && <div className="alert alert-error" style={{ marginBottom: 16 }}>Kunde inte hämta prognoser: {loadError}</div>}
      <div className="card">
        {!forecasts ? <div className="empty">Laddar…</div> : customers.length === 0 ? <div className="empty">Inga kunder ännu. Importera prognosfiler under <a href="#/import">Filimport</a>.</div> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Kund</th><th>Kundnr</th><th>Vårt lev.nr</th><th>Format</th>
                  <th className="num">Versioner</th><th>Senaste prognos</th><th>Senast inläst</th><th className="num">Artiklar</th><th className="num">Prognosvolym</th><th className="num">Mot förra</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => {
                  const f = c.latest;
                  const pct = fileChangePct(f);
                  return (
                    <tr key={c.key} className="clickable" onClick={() => go(`/prognoser/${f.id}`)}>
                      <td><strong>{c.name ?? (c.supplier ? `Okänd kund (lev.nr ${c.supplier})` : 'Okänd kund')}</strong></td>
                      <td>{c.number ?? '–'}</td>
                      <td>{c.supplier ?? '–'}</td>
                      <td>{[...c.sources].filter(Boolean).join(', ')}</td>
                      <td className="num">{c.forecasts}</td>
                      <td>{fmtDate(f.forecastDate, { year: true })}</td>
                      <td>{c.lastLoaded ? fmtDate(c.lastLoaded, { year: true }) : '–'}</td>
                      <td className="num">{fmtNum(f.totals?.articles)}</td>
                      <td className="num">{fmtNum(Math.round(f.totals?.quantity ?? 0))}</td>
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
    </>
  );
}
