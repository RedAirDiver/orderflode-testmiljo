import { useCallback, useEffect, useState } from 'react';
import { APP_VERSION, api, fmtBuild, openDeviations } from './lib.js';
import { useImportQueue } from './useImportQueue.js';
import ReplaceDialog from './components/ReplaceDialog.jsx';
import { BrandMark, IconAlert, IconGrid, IconSettings, IconTrend, IconUpload, IconUsers } from './components/Icons.jsx';
import { Toast } from './components/Shared.jsx';
import Overview from './pages/Overview.jsx';
import ImportPage from './pages/Import.jsx';
import Deviations from './pages/Deviations.jsx';
import Forecast from './pages/Forecast.jsx';
import ForecastDetail from './pages/ForecastDetail.jsx';
import Customers from './pages/Customers.jsx';
import Settings from './pages/Settings.jsx';

// Enkel hash-routing: #/avvikelser?id=<id>, #/prognoser/<id>
// Ordersidorna är dolda i Prognosflöde. Servern har kvar orderstödet.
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
  { path: '/import', label: 'Filimport', icon: IconUpload },
  { path: '/avvikelser', label: 'Avvikelser', icon: IconAlert, pill: 'deviations' },
  { path: '/prognoser', label: 'Prognoser', icon: IconTrend },
  { path: '/kunder', label: 'Kunder', icon: IconUsers, count: 'customers' },
];

export default function App() {
  const route = useRoute();
  const [summary, setSummary] = useState(null);
  const [forecasts, setForecasts] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [health, setHealth] = useState(null);
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState('');

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const notify = useCallback((msg) => { setToast(msg); setTimeout(() => setToast(''), 2800); }, []);
  const queue = useImportQueue({ onImported: refresh });

  useEffect(() => { api.health().then(setHealth).catch((e) => setHealth({ ok: false, error: e.message })); }, []);
  // Senaste prognosen per kund (per vecka) och alla inlästa prognosfiler
  useEffect(() => {
    Promise.all([api.forecastSummary('week'), api.forecasts()])
      .then(([s, f]) => { setSummary(s); setForecasts(f); setLoadError(null); })
      .catch((e) => setLoadError(e.message));
  }, [version]);

  // Gamla orderlänkar leder till översikten
  useEffect(() => { if (route.parts[0] === 'ordrar') window.location.replace('#/oversikt'); }, [route.parts]);

  const deviations = openDeviations(summary);
  const ctx = { summary, forecasts, deviations, loadError, health, version, refresh, notify, queue, query: route.query };
  const [section, id] = route.parts;

  let page;
  switch (section) {
    case 'import': page = <ImportPage {...ctx} />; break;
    case 'avvikelser': page = <Deviations {...ctx} />; break;
    case 'prognoser': page = id ? <ForecastDetail id={id} {...ctx} /> : <Forecast {...ctx} />; break;
    case 'kunder': page = <Customers {...ctx} />; break;
    case 'installningar': page = <Settings {...ctx} />; break;
    default: page = <Overview {...ctx} />;
  }

  const badge = { customers: summary?.customers.length, deviations: deviations.length };
  return (
    <div className="app">
      <aside className="sidebar">
        <a className="brand" href="#/oversikt">
          <BrandMark />
          <div><div className="brand-name">PROGNOSFLÖDE</div><div className="brand-sub">IP Industriprodukter</div></div>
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
            <small className="build" title={APP_VERSION.sha ? `Commit ${APP_VERSION.sha}` : undefined}>{fmtBuild(APP_VERSION)}</small>
          </div>
          <nav className="nav">
            <a href="#/installningar" className={section === 'installningar' ? 'active' : ''}><IconSettings /> Inställningar</a>
          </nav>
          <div className="user">
            <div className="avatar">IP</div>
            <div><strong>[Användare]</strong><span>Planering</span></div>
          </div>
        </div>
      </aside>
      <main className="main">{page}</main>
      <Toast message={toast} />
      {(() => {
        // Ny prognos som ersätter kundens äldsta: bekräftas med OK, en fil i taget
        const pending = queue.items.find((i) => i.state === 'confirm');
        return pending && (
          <ReplaceDialog
            key={pending.id} item={pending}
            onConfirm={() => queue.confirmReplace(pending.id)}
            onCancel={() => { queue.cancelReplace(pending.id); notify(`${pending.name} lästes inte in. Inget togs bort.`); }}
          />
        );
      })()}
    </div>
  );
}
