import { useCallback, useEffect, useState } from 'react';
import { api } from './lib.js';
import { useImportQueue } from './useImportQueue.js';
import { BrandMark, IconAlert, IconGrid, IconList, IconSettings, IconTrend, IconUpload, IconUsers } from './components/Icons.jsx';
import { Toast } from './components/Shared.jsx';
import Overview from './pages/Overview.jsx';
import ImportPage from './pages/Import.jsx';
import Orders from './pages/Orders.jsx';
import OrderDetail from './pages/OrderDetail.jsx';
import Deviations from './pages/Deviations.jsx';
import Forecast from './pages/Forecast.jsx';
import ForecastDetail from './pages/ForecastDetail.jsx';
import Customers from './pages/Customers.jsx';
import Settings from './pages/Settings.jsx';

// Enkel hash-routing: #/ordrar?status=deviation, #/ordrar/<id>
function useRoute() {
  const read = () => {
    const [path, query = ''] = (window.location.hash.slice(1) || '/oversikt').split('?');
    return { path, parts: path.split('/').filter(Boolean), query: Object.fromEntries(new URLSearchParams(query)) };
  };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => { setRoute(read()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

const NAV = [
  { path: '/oversikt', label: 'Översikt', icon: IconGrid },
  { path: '/ordrar', label: 'Ordrar', icon: IconList, count: 'orders' },
  { path: '/avvikelser', label: 'Avvikelser', icon: IconAlert, pill: 'deviations' },
  { path: '/prognoser', label: 'Prognoser', icon: IconTrend },
  { path: '/import', label: 'Filimport', icon: IconUpload },
  { path: '/kunder', label: 'Kunder', icon: IconUsers },
];

export default function App() {
  const route = useRoute();
  const [stats, setStats] = useState(null);
  const [health, setHealth] = useState(null);
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState('');

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const notify = useCallback((msg) => { setToast(msg); setTimeout(() => setToast(''), 2800); }, []);
  const queue = useImportQueue({ onImported: refresh });

  useEffect(() => { api.health().then(setHealth).catch((e) => setHealth({ ok: false, error: e.message })); }, []);
  useEffect(() => { api.stats().then(setStats).catch(() => {}); }, [version, route.path]);

  const ctx = { stats, health, version, refresh, notify, queue, query: route.query };
  const [section, id] = route.parts;

  let page;
  switch (section) {
    case 'import': page = <ImportPage {...ctx} />; break;
    case 'ordrar': page = id ? <OrderDetail id={id} {...ctx} /> : <Orders {...ctx} />; break;
    case 'avvikelser': page = <Deviations {...ctx} />; break;
    case 'prognoser': page = id ? <ForecastDetail id={id} {...ctx} /> : <Forecast {...ctx} />; break;
    case 'kunder': page = <Customers {...ctx} />; break;
    case 'installningar': page = <Settings {...ctx} />; break;
    default: page = <Overview {...ctx} />;
  }

  const badge = { orders: stats?.totalOrders, deviations: stats?.deviations.orders };
  return (
    <div className="app">
      <aside className="sidebar">
        <a className="brand" href="#/oversikt">
          <BrandMark />
          <div><div className="brand-name">ORDERFLÖDE</div><div className="brand-sub">IP Industriprodukter</div></div>
        </a>
        <nav className="nav">
          {NAV.map(({ path, label, icon: Icon, count, pill }) => (
            <a key={path} href={`#${path}`} className={`/${section || 'oversikt'}` === path ? 'active' : ''}>
              <Icon /> {label}
              {count && badge[count] ? <span className="count">{badge[count]}</span> : null}
              {pill && badge[pill] ? <span className="pill">{badge[pill]}</span> : null}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="env-tag">
            TESTMILJÖ
            <small>Data: {health?.provider?.label ?? '…'}{health && !health.ok ? ' (ej ansluten)' : ''}</small>
          </div>
          <nav className="nav">
            <a href="#/installningar" className={section === 'installningar' ? 'active' : ''}><IconSettings /> Inställningar</a>
          </nav>
          <div className="user">
            <div className="avatar">IP</div>
            <div><strong>[Användare]</strong><span>Orderadministration</span></div>
          </div>
        </div>
      </aside>
      <main className="main">{page}</main>
      <Toast message={toast} />
    </div>
  );
}
