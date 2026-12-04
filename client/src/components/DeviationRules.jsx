import { useEffect, useState } from 'react';
import { api } from '../lib.js';

const FIELDS = [
  { key: 'lowPct', label: 'Avvikelse från (tolerans)', unit: '%', help: 'Mindre ändringar än så räknas inte som avvikelse.' },
  { key: 'mediumPct', label: 'Medel från', unit: '%' },
  { key: 'highPct', label: 'Hög från', unit: '%' },
  { key: 'minAbsChange', label: 'Minsta ändring', unit: 'st', help: 'Ändringar med färre styck än så räknas inte, oavsett procent.' },
];

const asForm = (r) => Object.fromEntries(FIELDS.map((f) => [f.key, String(r[f.key])]).concat([['nearBump', Boolean(r.nearBump)]]));

/**
 * Avvikelsegränser: hur stor ändring mot förra prognosen som räknas som
 * avvikelse, och var gränserna för Låg, Medel och Hög går.
 */
export default function DeviationRules({ notify, refresh }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.rules().then((d) => { setData(d); setForm(asForm(d.rules)); }).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="card"><div className="card-head"><h2>Avvikelsegränser</h2></div><div className="alert alert-error">{error}</div></div>;
  if (!form) return <div className="card"><div className="card-head"><h2>Avvikelsegränser</h2></div><div className="empty">Laddar…</div></div>;

  const num = (k) => Number(form[k]);
  const ints = FIELDS.every((f) => form[f.key] !== '' && Number.isInteger(num(f.key)) && num(f.key) >= (f.key === 'minAbsChange' ? 0 : 1));
  const ordered = num('lowPct') < num('mediumPct') && num('mediumPct') < num('highPct');
  const problem = !ints ? 'Fyll i heltal i alla fält.' : !ordered ? 'Gränserna måste öka: tolerans < Medel < Hög.' : null;
  const dirty = JSON.stringify(form) !== JSON.stringify(asForm(data.rules));
  const isDefault = JSON.stringify(form) === JSON.stringify(asForm(data.defaults));

  async function save(e) {
    e.preventDefault();
    if (problem) return;
    setSaving(true);
    try {
      const d = await api.saveRules({ ...Object.fromEntries(FIELDS.map((f) => [f.key, num(f.key)])), nearBump: form.nearBump });
      setData(d); setForm(asForm(d.rules));
      notify('Avvikelsegränserna är sparade. De gäller prognoser som läses in härefter.');
      refresh();
    } catch (err) { notify(err.message); } finally { setSaving(false); }
  }

  const lo = num('lowPct'); const me = num('mediumPct'); const hi = num('highPct');
  return (
    <form className="card" onSubmit={save} id="avvikelsegranser">
      <div className="card-head"><h2>Avvikelsegränser</h2><span className="meta">ändring mot förra prognosen, per artikel och månad</span></div>
      {!data.ready && <div className="alert alert-info" style={{ marginBottom: 12 }}>{data.message} Tills dess gäller standardgränserna.</div>}
      <div className="rules-grid">
        {FIELDS.map((f) => (
          <label key={f.key} className={`field rules-field rules-${f.key}`}>
            {f.label}
            <span className="input-unit">
              <input type="number" inputMode="numeric" min={f.key === 'minAbsChange' ? 0 : 1} step="1" value={form[f.key]}
                onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} aria-describedby={f.help ? `${f.key}-help` : undefined} />
              <span>{f.unit}</span>
            </span>
            {f.help && <small id={`${f.key}-help`} className="muted">{f.help}</small>}
          </label>
        ))}
      </div>

      {!problem && (
        <div className="rules-scale" aria-label="Så räknas en ändring">
          <div className="seg seg-none"><strong>Ingen avvikelse</strong><span>under {lo} %</span></div>
          <div className="seg seg-low"><strong>Låg</strong><span>{lo}–{me - 1} %</span></div>
          <div className="seg seg-medium"><strong>Medel</strong><span>{me}–{hi - 1} %</span></div>
          <div className="seg seg-high"><strong>Hög</strong><span>{hi} % och mer</span></div>
        </div>
      )}
      {problem && <div className="alert alert-error" style={{ marginTop: 12 }}>{problem}</div>}

      <label className="check" style={{ marginTop: 14 }}>
        <input type="checkbox" checked={form.nearBump} onChange={(e) => setForm({ ...form, nearBump: e.target.checked })} />
        Höj nivån ett steg för ändringar nära i tiden (de närmaste två månaderna, och rader inom {Math.round(data.rules.frozenDays / 7)} veckor)
      </label>

      <p className="foot-note">Låg visas som information. Medel och Hög markerar prognosen med avvikelser. Gränserna gäller prognoser som läses in härefter. Redan inlästa prognoser behåller sina avvikelser.</p>
      <div className="rules-actions">
        <button type="button" className="btn" disabled={isDefault} onClick={() => setForm(asForm(data.defaults))}>Återställ standard</button>
        <button className="btn btn-primary" disabled={!dirty || Boolean(problem) || saving}>{saving ? 'Sparar…' : 'Spara gränser'}</button>
      </div>
    </form>
  );
}
