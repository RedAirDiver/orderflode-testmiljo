// API-anrop och formatering
async function request(path, { method = 'GET', body, json } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    body: json !== undefined ? JSON.stringify(json) : body,
    headers: json !== undefined ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Fel ${res.status}`);
  return data;
}

export const api = {
  health: () => request('/health'),
  stats: () => request('/stats'),
  orders: (params = {}) => request(`/orders?${new URLSearchParams(Object.entries(params).filter(([, v]) => v))}`),
  order: (id) => request(`/orders/${id}`),
  createOrder: (order) => request('/orders', { method: 'POST', json: order }),
  updateOrder: (id, patch) => request(`/orders/${id}`, { method: 'PATCH', json: patch }),
  deleteOrder: (id) => request(`/orders/${id}`, { method: 'DELETE' }),
  imports: () => request('/imports'),
  samples: () => request('/samples'),
  importFile(file, options) {
    const fd = new FormData();
    fd.append('files', file, file.name);
    Object.entries(options).forEach(([k, v]) => v && fd.append(k, v));
    return request('/imports', { method: 'POST', body: fd });
  },
  importText: (payload) => request('/imports/text', { method: 'POST', json: payload }),
  reset: () => request('/reset', { method: 'POST' }),
  forecasts: () => request('/forecasts'),
  forecast: (id) => request(`/forecasts/${id}`),
  forecastSummary: (group = 'month') => request(`/forecasts/summary?group=${group}`),
  updateForecast: (id, patch) => request(`/forecasts/${id}`, { method: 'PATCH', json: patch }),
  deleteForecast: (id) => request(`/forecasts/${id}`, { method: 'DELETE' }),
  rules: () => request('/settings/rules'),
  saveRules: (rules) => request('/settings/rules', { method: 'PUT', json: rules }),
  customerLinks: () => request('/customer-links'),
  saveCustomerLink: (key, customer) => request('/customer-links', { method: 'PUT', json: { key, customer } }),
  deleteCustomerLink: (key) => request(`/customer-links/${encodeURIComponent(key)}`, { method: 'DELETE' }),
};

export const FC_STATUS = {
  parsed: { label: 'Tolkad', cls: 'st-parsed' },
  deviation: { label: 'Avvikelse', cls: 'st-deviation' },
  approved: { label: 'Godkänd', cls: 'st-confirmed' },
  replaced: { label: 'Ersatt', cls: 'st-rejected' },
};

const MONTH_SHORT = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
/** "2027-03" → "mar 27", "2027-W05" → "v5 27" */
export function fmtPeriod(p) {
  const w = p.match(/^(\d{4})-W(\d{2})$/);
  if (w) return `v${Number(w[2])} ${w[1].slice(2)}`;
  const [y, m] = p.split('-');
  return `${MONTH_SHORT[Number(m) - 1]} ${y.slice(2)}`;
}

export const STATUS = {
  received: { label: 'Mottagen', hint: 'väntar på tolkning', color: '#c0d8e4' },
  parsed: { label: 'Tolkad', hint: 'väntar på kontroll', color: '#8cb9ce' },
  deviation: { label: 'Avvikelse', hint: 'behöver åtgärdas', color: '#b4470d' },
  confirmed: { label: 'Bekräftad', hint: 'orderbekräftelse skickad', color: '#5093b0' },
  in_production: { label: 'I produktion', hint: 'under tillverkning', color: '#00638d' },
  picking: { label: 'Plockas', hint: 'på lagret', color: '#004b6b' },
  shipped: { label: 'Skickad', hint: 'levererad', color: '#002e45' },
  rejected: { label: 'Avvisad', hint: 'ej giltig', color: '#cfd8e0' },
};
export const FLOW = ['received', 'parsed', 'confirmed', 'in_production', 'picking', 'shipped'];
export const SEVERITY = { high: 'Hög', medium: 'Medel', low: 'Låg' };

const kr = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 });
const dec = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 });
export const fmtKr = (n) => (n === null || n === undefined ? '–' : `${kr.format(n)} kr`);
export const fmtNum = (n) => (n === null || n === undefined ? '–' : dec.format(n));
export const fmtMoney = (n) => {
  if (n >= 1e6) return `${dec.format(Math.round(n / 1e5) / 10)} MSEK`;
  if (n >= 1e3) return `${kr.format(Math.round(n / 1e3))} tkr`;
  return fmtKr(n);
};
export function fmtDate(iso, { year = false } = {}) {
  if (!iso) return '–';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) }).replace('.', '');
}
export const fmtSize = (b) => (b > 1e6 ? `${dec.format(Math.round(b / 1e5) / 10)} MB` : `${Math.max(1, Math.round(b / 1024))} kB`);
export const fmtTime = (iso) => new Date(iso).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });

/** Gissar format i klienten (för köns ikon innan servern svarat). */
export function guessFormat(name) {
  const ext = name.split('.').pop().toLowerCase();
  if (ext === 'pdf') return 'PDF';
  if (['xlsx', 'xls', 'xlsm', 'ods'].includes(ext)) return 'EXCEL';
  if (['csv', 'tsv'].includes(ext)) return 'CSV';
  if (ext === 'xml') return 'XML';
  if (['edi', 'edifact', 'ord'].includes(ext)) return 'EDIFACT';
  if (['txt', 'text'].includes(ext)) return 'TEXT';
  return 'OKÄNT';
}

export function isoWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

export const go = (path) => { window.location.hash = path; };

// ---------- Prognosavvikelser ----------
// Servern lämnar avvikelser som text med prioritet. Här sorteras de i typer
// efter vad texten gäller. Rader som bara är information (t.ex. total
// förändring mot förra prognosen) räknas inte som avvikelser.
export const DEV_TYPES = {
  volume: 'Volymförändring',
  article: 'Artikel',
  period: 'Period och datum',
  unit: 'Enhet',
  duplicate: 'Dubblett',
  customer: 'Kund',
  content: 'Saknade värden',
  other: 'Övrigt',
};
const DEV_RULES = [
  [/^Mot prognos |^Mot föregående prognos i filen/, null],
  [/Kund framgår inte|Kund kunde inte identifieras/, 'customer'],
  [/dubblettrader|Samma prognos finns redan/, 'duplicate'],
  [/Annan enhet/, 'unit'],
  [/finns inte längre med|nya artiklar|Artikelnummer saknas|Artikelsumma/, 'article'],
  [/ändrade/, 'volume'],
  [/leveransdatum|kort varsel|Prognosdatum saknas/i, 'period'],
  [/Antal saknas|Negativt antal|Inga prognosrader/, 'content'],
];
/** Typ för en avvikelsetext, eller null om texten bara är information. */
export function devType(message) {
  for (const [re, type] of DEV_RULES) if (re.test(message)) return type;
  return 'other';
}
const SEV_RANK = { high: 0, medium: 1, low: 2 };

/** Öppna avvikelser: kundernas senaste prognoser som inte är godkända. */
export function openDeviations(summary) {
  if (!summary) return [];
  return summary.customers
    .filter((c) => c.status !== 'approved')
    .flatMap((c) => c.warnings.map((w, i) => ({
      id: `${c.forecastId}:${i}`,
      severity: w.severity,
      message: w.message,
      type: devType(w.message),
      customer: c.name,
      forecastId: c.forecastId,
      forecastDate: c.forecastDate,
      fileName: c.fileName,
      createdAt: c.createdAt,
      previous: c.previous,
    })))
    .filter((d) => d.type)
    .sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

/** Förändring i procent med tecken: "+4,3 %", "−6 %", "±0 %". */
export function fmtPct(pct, digits = 1) {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return '–';
  const r = Math.round(pct * 10 ** digits) / 10 ** digits;
  const s = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: digits }).format(Math.abs(r));
  return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${s} %`;
}

/** Total förändring mot förra prognosen enligt serverns jämförelse vid importen. */
export function fileChangePct(forecast) {
  const w = (forecast?.warnings ?? []).find((x) => x.message.startsWith('Mot prognos '));
  const m = w?.message.match(/total volym ([+-]?\d+) %/);
  return m ? Number(m[1]) : null;
}

/** Kort volym: 5 400 → "5,4k", 1 234 567 → "1,2 M". */
export function fmtShort(n) {
  if (n === null || n === undefined) return '–';
  const a = Math.abs(n);
  if (a >= 1e6) return `${dec.format(Math.round(n / 1e5) / 10)} M`;
  if (a >= 1e4) return `${kr.format(Math.round(n / 1e3))}k`;
  if (a >= 1e3) return `${dec.format(Math.round(n / 100) / 10)}k`;
  return kr.format(Math.round(n));
}

/** Måndag i ISO-veckan för ett datum, som "ÅÅÅÅ-MM-DD". */
export function weekStart(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() || 7) - 1));
  return d;
}

/** "2026-W49" för ett datum. */
export function isoWeekKeyOf(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const y = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(y, 0, 1));
  const w = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

/** Horisont som text: "v49 26 – v7 27" eller "dec 26 – feb 27". */
export const fmtSpan = (a, b) => (a && b ? (a === b ? fmtPeriod(a) : `${fmtPeriod(a)} – ${fmtPeriod(b)}`) : '–');

/** Appens version, satt av Vite vid bygget (commit och byggtid). */
// eslint-disable-next-line no-undef
export const APP_VERSION = typeof __APP_VERSION__ === 'undefined' ? { sha: null, builtAt: null } : __APP_VERSION__;

/** "3 dec 09:12" – datum och klockslag utan år (med år om det inte är i år). */
export function fmtWhen(iso) {
  if (!iso) return '–';
  const d = new Date(iso);
  const opts = { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) };
  const date = d.toLocaleDateString('sv-SE', opts).replace(/\./g, '');
  return `${date} ${d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Text om en prognosfil som redan lästs in (från serverns dubblettkontroll). */
export function duplicateText(dup) {
  if (!dup) return '';
  const when = fmtWhen(dup.createdAt);
  if (dup.reason === 'file' && dup.status === 'stopped') return `Samma fil lästes redan in ${when} och stoppades då också.`;
  if (dup.reason === 'file') return `Den här filen lästes redan in ${when}${dup.fileName ? ` (${dup.fileName})` : ''}.`;
  const who = dup.customer ?? 'kunden';
  if (dup.reason === 'date') return `En prognos från ${who} med prognosdatum ${fmtDate(dup.forecastDate, { year: true })} lästes redan in ${when} (${dup.fileName}).`;
  return `Samma prognosrader från ${who} lästes redan in ${when} (${dup.fileName}).`;
}

/** "Build 42 · 3 dec 2026 10:15" för ett bygge eller en serverstart. Aldrig "undefined". */
export function fmtBuild(v) {
  if (!v) return 'okänd version';
  const at = v.builtAt ?? v.startedAt;
  const d = at ? new Date(at) : null;
  const when = d && !Number.isNaN(d.getTime())
    ? `${d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '')} ${d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}`
    : null;
  const build = Number.isFinite(v.build) ? `Build ${v.build}` : 'Build utan nummer';
  return when ? `${build} · ${when}` : build;
}

/** Nivå för en ändring i procent enligt gränserna (samma regel som servern). */
export function changeLevel(pct, near, R) {
  let i;
  if (pct === null || pct === undefined) i = 1;
  else {
    const a = Math.abs(pct);
    i = a >= R.highPct ? 2 : a >= R.mediumPct ? 1 : a >= R.lowPct ? 0 : -1;
  }
  if (i < 0) return null;
  if (near && R.nearBump) i = Math.min(2, i + 1);
  return ['low', 'medium', 'high'][i];
}
export const LEVEL_BY_LABEL = { Låg: 'low', Medel: 'medium', Hög: 'high' };
