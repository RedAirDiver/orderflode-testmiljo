// Nyckeltal för översikten, beräknade från orderlistan.
const OPEN = new Set(['received', 'parsed', 'deviation', 'confirmed', 'in_production', 'picking']);
const SEV_ORDER = { high: 0, medium: 1, low: 2 };

/** ISO-veckonummer och måndagens datum för en tidpunkt. */
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return { year: d.getUTCFullYear(), week: Math.ceil(((d - yearStart) / 86400000 + 1) / 7) };
}

export function buildStats(orders, { now = new Date(), weeks = 8, forecastWeeks = 4 } = {}) {
  const byStatus = Object.fromEntries([...OPEN, 'shipped', 'rejected'].map((s) => [s, 0]));
  for (const o of orders) byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;

  const open = orders.filter((o) => OPEN.has(o.status));
  const weekAgo = new Date(now.getTime() - 7 * 86400000);
  const deviations = orders
    .filter((o) => o.status === 'deviation')
    .flatMap((o) => o.warnings.map((w) => ({ ...w, orderId: o.id, orderNumber: o.orderNumber, customer: o.customer, source: o.source })))
    .sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);

  // Orderingång per vecka (orderdatum, annars importdatum)
  const buckets = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 7 * 86400000);
    const { year, week } = isoWeek(d);
    buckets.push({ key: `${year}-${week}`, week, value: 0, count: 0, forecast: false });
  }
  const index = new Map(buckets.map((b) => [b.key, b]));
  for (const o of orders) {
    if (o.status === 'rejected') continue;
    const d = new Date(o.orderDate && /^\d{4}-\d{2}-\d{2}$/.test(o.orderDate) ? o.orderDate : o.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const { year, week } = isoWeek(d);
    const b = index.get(`${year}-${week}`);
    if (b) { b.value += o.total ?? 0; b.count += 1; }
  }
  // Enkel prognos: glidande medelvärde av de senaste fyra veckorna
  const recent = buckets.slice(-4);
  const avgValue = recent.reduce((s, b) => s + b.value, 0) / recent.length;
  const avgCount = recent.reduce((s, b) => s + b.count, 0) / recent.length;
  for (let i = 1; i <= forecastWeeks; i++) {
    const { week } = isoWeek(new Date(now.getTime() + i * 7 * 86400000));
    buckets.push({ key: `f${i}`, week, value: Math.round(avgValue), count: Math.round(avgCount * 10) / 10, forecast: true });
  }

  const totalLines = orders.reduce((n, o) => n + (o.lineCount ?? 0), 0);
  const clean = orders.filter((o) => o.status !== 'deviation' && o.status !== 'received').length;

  return {
    totalOrders: orders.length,
    openOrders: open.length,
    newLast7Days: orders.filter((o) => new Date(o.createdAt) >= weekAgo).length,
    openValue: Math.round(open.reduce((s, o) => s + (o.total ?? 0), 0)),
    parseRate: orders.length ? Math.round((clean / orders.length) * 1000) / 10 : null,
    totalLines,
    byStatus,
    deviations: {
      total: deviations.length,
      orders: byStatus.deviation,
      high: deviations.filter((d) => d.severity === 'high').length,
      top: deviations.slice(0, 5),
    },
    intake: buckets,
    forecastValue: Math.round(avgValue * forecastWeeks),
    week: isoWeek(now).week,
  };
}
