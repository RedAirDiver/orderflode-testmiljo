// Sammanställning av kundprognoser: senaste prognosen per kund, summerad per
// artikel och period (månad eller ISO-vecka), plus avvikelser.
import { isoWeekKey } from './parsers/forecast.js';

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
  for (const f of heads) {
    if (f.status === 'replaced') continue;
    const key = f.customerKey ?? `id:${f.id}`;
    history.set(key, (history.get(key) ?? 0) + 1);
    if (!latest.has(key)) latest.set(key, f);
  }
  const current = [...latest.values()];
  const lines = await loadLines(current.map((f) => f.id));
  const byForecast = new Map(current.map((f) => [f.id, f]));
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
    if (!l.date || l.quantity === null) continue;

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

  const round = (n) => Math.round(n * 1000) / 1000;
  const articleList = [...articles.values()]
    .map((a) => ({ ...a, total: round(a.total), customerCount: Object.keys(a.customers).length }))
    .sort((x, y) => y.total - x.total);

  const deviations = [...customers.values()]
    .flatMap((c) => c.warnings.map((w) => ({ ...w, customer: c.name, forecastId: c.forecastId, forecastDate: c.forecastDate, fileName: c.fileName })))
    .sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);

  return {
    group,
    periods: periodsBetween(from, to, group),
    customers: [...customers.values()].sort((a, b) => b.quantity - a.quantity),
    articles: articleList,
    deviations,
    totals: {
      customers: customers.size,
      forecasts: heads.length,
      articles: articleList.length,
      sharedArticles: articleList.filter((a) => a.customerCount > 1).length,
      quantity: round(articleList.reduce((n, a) => n + a.total, 0)),
      high: deviations.filter((d) => d.severity === 'high').length,
      medium: deviations.filter((d) => d.severity === 'medium').length,
      from,
      to,
    },
  };
}
