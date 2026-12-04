import { useEffect, useState } from 'react';
import { api, fmtDate, fmtNum } from '../lib.js';
import { ConfirmButton } from './Shared.jsx';

/**
 * Kundkopplingar: vilket företag ett kundnummer, vårt leverantörsnummer hos
 * kunden eller ett namn i filen gäller. Kopplingen sätts på alla befintliga
 * prognoser med samma nummer och används automatiskt vid nästa import.
 */
export default function CustomerLinks({ notify, refresh, version }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(null);
  const [onlyUnknown, setOnlyUnknown] = useState(false);

  const load = () => api.customerLinks().then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [version]);

  async function save(item) {
    const customer = (draft[item.key] ?? '').trim();
    if (!customer) return;
    setBusy(item.key);
    try {
      const r = await api.saveCustomerLink(item.key, customer);
      const n = r.updated ? ` ${fmtNum(r.updated)} ${r.updated === 1 ? 'prognos' : 'prognoser'} uppdaterade.` : '';
      notify(r.stored ? `${item.value} kopplas till ${customer}.${n}` : `Kunden är satt på prognoserna, men kopplingen sparas först när supabase/schema.sql har körts.${n}`);
      setDraft(({ [item.key]: _, ...rest }) => rest);
      await load();
      refresh();
    } catch (e) { notify(e.message); } finally { setBusy(null); }
  }

  async function remove(item) {
    try {
      await api.deleteCustomerLink(item.key);
      notify(`Kopplingen för ${item.value} är borttagen`);
      await load();
    } catch (e) { notify(e.message); }
  }

  const items = (data?.items ?? []).filter((i) => !onlyUnknown || i.unknown > 0);
  const unknownCount = (data?.items ?? []).filter((i) => i.unknown > 0).length;

  return (
    <div className="card" id="kundkopplingar">
      <div className="card-head">
        <h2>Kundkopplingar</h2>
        {data && <span className="meta">{fmtNum(data.items.length)} nummer · {fmtNum(unknownCount)} utan kund</span>}
      </div>
      <p className="foot-note" style={{ marginTop: 0 }}>
        Koppla kundnummer eller vårt leverantörsnummer hos kunden till rätt företag. Kopplingen sätts på alla prognoser med samma nummer, och nästa prognos som kommer in med numret får kunden automatiskt.
      </p>
      {error && <div className="alert alert-error">{error}</div>}
      {data && !data.ready && <div className="alert alert-info" style={{ marginBottom: 12 }}>{data.message} Tills dess hämtas kundnamnet från tidigare prognoser med samma nummer.</div>}
      {!data && !error && <div className="empty">Laddar…</div>}
      {data && data.items.length === 0 && <div className="empty">Inga prognoser ännu.</div>}
      {data && data.items.length > 0 && (
        <>
          <div className="filter-chips" style={{ marginBottom: 10 }}>
            <button className={!onlyUnknown ? 'on' : ''} onClick={() => setOnlyUnknown(false)}>Alla<small>{data.items.length}</small></button>
            <button className={onlyUnknown ? 'on' : ''} onClick={() => setOnlyUnknown(true)}>Utan kund<small>{unknownCount}</small></button>
          </div>
          <div className="table-wrap">
            <table className="links-table">
              <thead><tr><th>Nummer i filen</th><th>Kund</th><th className="num">Prognoser</th><th>Senaste prognos</th><th /></tr></thead>
              <tbody>
                {items.map((i) => {
                  const current = i.linked ?? (i.names.length === 1 ? i.names[0] : '');
                  const value = draft[i.key] ?? current;
                  const dirty = draft[i.key] !== undefined && draft[i.key].trim() !== current;
                  return (
                    <tr key={i.key} className={i.unknown > 0 ? 'link-unknown' : ''}>
                      <td>
                        <strong>{i.value}</strong>
                        <div className="muted fc-desc">{i.kind}</div>
                      </td>
                      <td>
                        <form className="link-form" onSubmit={(e) => { e.preventDefault(); save(i); }}>
                          <input value={value} placeholder="Företagets namn" aria-label={`Kund för ${i.value}`}
                            onChange={(e) => setDraft((d) => ({ ...d, [i.key]: e.target.value }))} />
                          <button className="btn btn-primary btn-sm" disabled={!dirty || !value.trim() || busy === i.key}>{busy === i.key ? 'Sparar…' : 'Spara'}</button>
                        </form>
                        <div className="muted fc-desc">
                          {i.linked ? 'Kopplad – matchas automatiskt' : i.unknown > 0 ? `${fmtNum(i.unknown)} ${i.unknown === 1 ? 'prognos' : 'prognoser'} utan kund` : i.names.length > 1 ? `Flera namn: ${i.names.join(', ')}` : 'Namnet kommer från filen'}
                        </div>
                      </td>
                      <td className="num">{fmtNum(i.forecasts)}</td>
                      <td>
                        {i.latest ? <a href={`#/prognoser/${i.latest.id}`}>{i.latest.forecastDate ? fmtDate(i.latest.forecastDate, { year: true }) : i.latest.fileName}</a> : <span className="muted">–</span>}
                        {i.latest?.fileName && <div className="muted fc-desc">{i.latest.fileName}</div>}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {i.linked && <ConfirmButton label="Ta bort koppling" question={`Ta bort kopplingen ${i.value} → ${i.linked}? Prognoserna behåller kundnamnet.`} confirmLabel="Ja, ta bort" onConfirm={() => remove(i)} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
