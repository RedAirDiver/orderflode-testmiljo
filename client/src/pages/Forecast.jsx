import { fmtKr, fmtNum } from '../lib.js';
import { IntakeChart } from '../components/Shared.jsx';

export default function Forecast({ stats }) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Prognoser</h1>
          <p>Orderingång per vecka från inlästa ordrar (orderdatum) och en enkel prognos för kommande fyra veckor. I nästa steg kan prognosen byggas på orderhistorik och öppna avrop från affärssystemet.</p>
        </div>
      </div>
      {!stats ? <div className="card empty">Laddar…</div> : (
        <div className="stack">
          <div className="card"><IntakeChart intake={stats.intake} currentWeek={stats.week} height={260} /></div>
          <div className="card">
            <div className="card-head"><h2>Veckor</h2></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Vecka</th><th>Typ</th><th className="num">Antal ordrar</th><th className="num">Ordervärde</th></tr></thead>
                <tbody>
                  {stats.intake.map((b) => (
                    <tr key={b.key}>
                      <td><strong>v{b.week}</strong></td>
                      <td>{b.forecast ? <span className="tag">Prognos</span> : 'Utfall'}</td>
                      <td className="num">{fmtNum(b.count)}</td>
                      <td className="num">{fmtKr(b.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
