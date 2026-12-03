// Sammanställning av kundprognoser: senaste prognosen per kund, summerad per
// artikel och period (månad eller ISO-vecka), plus avvikelser.
import { isoWeekKey, FORECAST_RULES } from './parsers/forecast.js';

const SEV_ORDER = { high: 0, medium: 1, low: 2 };
// Flaggor som är information snarare än avvikelse
const INFO_FLAGS = [/^Ny rad$/, /^Enhet /, /^Ny artikel$/];
const isDeviation = (flag) => !INFO_FLAGS.some((re) => re.test(flag));

export function customerLabel(f) {
  return f.customer ?? (f.customerNumber ? `Kund ${f.customerNumber}` : f.supplierNumber ? `Okänd kund (lev.nr ${f.supplierNumber})` : 'Okänd kund');
}

function periodsBetween(from, to, group) {
  const out = [];
  if (!from || !to) return out;
  if (group === 'week') {
    const d = new Date(`${from}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() || 7) - 1));
    const end = new Date(`${to}T00:00:00Z`);
    while (d <= end) { out.push(isoWeekKey(d.toISOString().slice(0, 10))); d.setUTCDate(d.getUTCDate() + 7); }
    return [...new Set(out)];
  }
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const [ty, tm] = to.slice(0, 7).split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

/**
 * @param heads   alla prognoshuvuden (sorterade nyast först)
 * @param loadLines  (ids) => rader
 */
export async function buildForecastSummary(heads, loadLines, { group = 'month' } = {}) {
  const latest = new Map();
  const history = new Map();
  const versions = new Map();
  for (const f of heads) {
    if (f.status === 'replaced') continue;
    const key = f.customerKey ?? `id:${f.id}`;
    history.set(key, (history.get(key) ?? 0) + 1);
    if (!latest.has(key)) latest.set(key, f);
    if (!versions.has(key)) versions.set(key, []);
    versions.get(key).push(f);
  }
  const current = [...latest.values()];
  // Förra versionen per kund: den som jämfördes vid importen, annars näst senaste med annat innehåll
  const previousOf = new Map();
  const latestIds = new Set(current.map((f) => f.id));
  for (const f of current) {
    const key = f.customerKey ?? `id:${f.id}`;
    const list = versions.get(key) ?? [];
    const prev = (f.previousId && heads.find((x) => x.id === f.previousId))
      || list.find((x) => x.id !== f.id && (!f.fingerprint || x.fingerprint !== f.fingerprint));
    if (prev && !latestIds.has(prev.id)) previousOf.set(f.id, prev);
  }
  const prevIds = [...new Set([...previousOf.values()].map((p) => p.id))];
  const lines = await loadLines([...current.map((f) => f.id), ...prevIds]);
  const currentIds = new Set(current.map((f) => f.id));
  const prevLines = lines.filter((l) => !currentIds.has(l.forecastId));
  const periodOf = (d) => (group === 'week' ? isoWeekKey(d) : d.slice(0, 7));

  const customers = new Map();
  for (const f of current) {
    const key = f.customerKey ?? `id:${f.id}`;
    customers.set(f.id, {
      key,
      name: customerLabel(f),
      forecastId: f.id,
      forecastDate: f.forecastDate,
      fileName: f.fileName,
      source: f.source,
      status: f.status,
      createdAt: f.createdAt ?? null,
      previous: previousOf.has(f.id)
        ? (({ id, forecastDate, fileName, source, createdAt }) => ({ id, forecastDate, fileName, source, createdAt: createdAt ?? null }))(previousOf.get(f.id))
        : null,
      prevPeriods: {},
      warnings: f.warnings ?? [],
      totals: f.totals ?? {},
      sites: f.sites ?? [],
      historyCount: history.get(key) ?? 1,
      periods: {},
      quantity: 0,
      deviationLines: 0,
    });
  }

  const articles = new Map();
  let from = null;
  let to = null;
  for (const l of lines) {
    if (!l.date || l.quantity === null || !currentIds.has(l.forecastId)) continue;

    const c = customers.get(l.forecastId);
    const p = periodOf(l.date);
    if (!from || l.date < from) from = l.date;
    if (!to || l.date > to) to = l.date;
    const key = `${l.sku}|${l.unit}`;
    if (!articles.has(key)) articles.set(key, { sku: l.sku, unit: l.unit, description: null, supplierSku: null, total: 0, periods: {}, customers: {}, byCustomer: {}, deviationLines: 0, firstDate: l.date });
    const a = articles.get(key);
    a.description ??= l.description;
    a.supplierSku ??= l.supplierSku;
    a.total += l.quantity;
    a.periods[p] = (a.periods[p] ?? 0) + l.quantity;
    a.customers[c.name] = (a.customers[c.name] ?? 0) + l.quantity;
    a.byCustomer[c.name] ??= {};
    a.byCustomer[c.name][p] = (a.byCustomer[c.name][p] ?? 0) + l.quantity;
    if (l.date < a.firstDate) a.firstDate = l.date;
    const dev = (l.flags ?? []).some(isDeviation);
    if (dev) { a.deviationLines++; c.deviationLines++; }
    c.periods[p] = (c.periods[p] ?? 0) + l.quantity;
    c.quantity += l.quantity;
  }

  // Förra versionen summerad per kund och artikel och period
  const ownerOfPrev = new Map();
  for (const [curId, prev] of previousOf) {
    if (!ownerOfPrev.has(prev.id)) ownerOfPrev.set(prev.id, []);
    ownerOfPrev.get(prev.id).push(customers.get(curId));
  }
  for (const l of prevLines) {
    if (!l.date || l.quantity === null) continue;
    const p = periodOf(l.date);
    for (const c of ownerOfPrev.get(l.forecastId) ?? []) {
      c.prevPeriods[p] = (c.prevPeriods[p] ?? 0) + l.quantity;
      const a = articles.get(`${l.sku}|${l.unit}`);
      if (a) {
        a.prevPeriods ??= {};
        a.prevPeriods[p] = (a.prevPeriods[p] ?? 0) + l.quantity;
        a.prevByCustomer ??= {};
        a.prevByCustomer[c.name] ??= {};
        a.prevByCustomer[c.name][p] = (a.prevByCustomer[c.name][p] ?? 0) + l.quantity;
      }
    }
  }

  // Förändring mot förra versionen: bara perioder som båda versionerna täcker
  const periodTotals = {};
  let cmpNow = 0;
  let cmpPrev = 0;
  for (const c of customers.values()) {
    for (const [p, v] of Object.entries(c.periods)) (periodTotals[p] ??= { now: 0, prev: 0 }).now += v;
    for (const [p, v] of Object.entries(c.prevPeriods)) (periodTotals[p] ??= { now: 0, prev: 0 }).prev += v;
    if (!c.previous) { c.change = null; continue; }
    const nowKeys = Object.keys(c.periods).sort();
    const prevKeys = Object.keys(c.prevPeriods).sort();
    const lo = [nowKeys[0], prevKeys[0]].sort().at(-1);
    const hi = [nowKeys.at(-1), prevKeys.at(-1)].sort()[0];
    const inWin = (p) => lo && hi && p >= lo && p <= hi;
    const now = Object.entries(c.periods).filter(([p]) => inWin(p)).reduce((n, [, v]) => n + v, 0);
    const prev = Object.entries(c.prevPeriods).filter(([p]) => inWin(p)).reduce((n, [, v]) => n + v, 0);
    c.change = { now: Math.round(now * 1000) / 1000, prev: Math.round(prev * 1000) / 1000, pct: prev ? Math.round(((now - prev) / prev) * 1000) / 10 : null, from: lo ?? null, to: hi ?? null };
    cmpNow += now;
    cmpPrev += prev;
  }

  const round = (n) => Math.round(n * 1000) / 1000;
  const articleList = [...articles.values()]
    .map((a) => ({ ...a, total: round(a.total), customerCount: Object.keys(a.customers).length }))
    .sort((x, y) => y.total - x.total);

  const deviations = [...customers.values()]
    .flatMap((c) => c.warnings.map((w) => ({ ...w, customer: c.name, forecastId: c.forecastId, forecastDate: c.forecastDate, fileName: c.fileName })))
    .sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);

  return {
    group,
    rules: FORECAST_RULES,
    periods: periodsBetween(from, to, group),
    periodTotals,
    customers: [...customers.values()].sort((a, b) => b.quantity - a.quantity),
    articles: articleList,
    deviations,
    totals: {
      customers: customers.size,
      forecasts: heads.length,
      articles: articleList.length,
      sharedArticles: articleList.filter((a) => a.customerCount > 1).length,
      quantity: round(articleList.reduce((n, a) => n + a.total, 0)),
      change: cmpPrev ? { now: round(cmpNow), prev: round(cmpPrev), pct: Math.round(((cmpNow - cmpPrev) / cmpPrev) * 1000) / 10 } : null,
      high: deviations.filter((d) => d.severity === 'high').length,
      medium: deviations.filter((d) => d.severity === 'medium').length,
      from,
      to,
    },
  };
}
