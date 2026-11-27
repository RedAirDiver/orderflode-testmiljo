import { useEffect, useState } from 'react';
import { api, SEVERITY } from '../lib.js';
import { SeverityBadge } from '../components/Shared.jsx';

const RANK = { high: 0, medium: 1, low: 2 };

export default function Deviations({ version }) {
  const [list, setList] = useState(null);
  const [sev, setSev] = useState('');

  useEffect(() => {
    api.orders({ status: 'deviation' }).then((orders) => {
      setList(orders.flatMap((o) => o.warnings.map((w) => ({ ...w, order: o }))).sort((a, b) => RANK[a.severity] - RANK[b.severity]));
    });
  }, [version]);

  const shown = (list ?? []).filter((d) => !sev || d.severity === sev);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Avvikelser</h1>
          <p>Ordrar som stoppats i kontrollen. Hög prioritet först. Åtgärda i ordern och markera som åtgärdad.</p>
        </div>
      </div>
      <div className="card">
        <div className="filter-row">
          <div className="filter-chips">
            {['', 'high', 'medium', 'low'].map((s) => (
              <button key={s || 'all'} className={sev === s ? 'on' : ''} onClick={() => setSev(s)}>
                {s ? SEVERITY[s] : 'Alla'}<small>{(list ?? []).filter((d) => !s || d.severity === s).length}</small>
              </button>
            ))}
          </div>
        </div>
        {list === null ? <div className="empty">Laddar…</div> : shown.length === 0 ? <div className="empty">Inga avvikelser 🎉</div> : (
          <div className="dev-list">
            {shown.map((d, i) => (
              <div className="dev-item" key={i}>
                <SeverityBadge severity={d.severity} />
                <div>
                  <div className="title">{d.message}</div>
                  <div className="sub">{d.order.orderNumber ?? 'Utan ordernr'} · {d.order.customer ?? 'Okänd kund'} · {d.order.source} · {d.order.fileName}</div>
                </div>
                <a className="btn btn-sm" href={`#/ordrar/${d.order.id}`}>Åtgärda</a>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
