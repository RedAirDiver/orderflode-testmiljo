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
