// Kundprognoser (leveransplaner). En prognos är kundens planerade behov per
// artikel och datum – inte en order. Formaten som stöds:
//
//  • XML  – Monitor ERP FORECAST401 och liknande (Forecast/Part/Row)
//  • Excel/CSV – "lång" tabell (artikel, datum, antal per rad), t.ex. export
//               med Product Id / Shipment Time / Dmd Qty / Prev Dmd Qty
//             – "bred" tabell (artikel per rad, en kolumn per vecka/månad)
//  • PDF/text – leveransplan med artikelrubrik följd av rader "datum antal enhet"
//
// Alla format blir samma normaliserade prognos:
// { planNumber, customer, customerNumber, supplierNumber, forecastDate,
//   lines: [{ sku, supplierSku, description, unit, site, date, quantity,
//             prevQuantity, type, ref }] }
import { XMLParser } from 'fast-xml-parser';
import * as XLSX from 'xlsx';
import { normKey, parseNumber, parseDate } from './normalize.js';

/** Gränser för avvikelser. Justera här. */
/** Gränser för avvikelser. Låg, Medel och Hög ställs in under Inställningar. */
export const DEFAULT_RULES = {
  lowPct: 15,            // tolerans: ändringar mindre än så räknas inte som avvikelse
  mediumPct: 30,         // från denna ändring är avvikelsen Medel
  highPct: 50,           // från denna ändring är avvikelsen Hög
  minAbsChange: 10,      // ignorera små absoluta ändringar (styck)
  nearBump: true,        // ändringar nära i tiden höjs ett steg
  frozenDays: 56,        // "nära i tiden" för rader: inom 8 veckor från prognosdatum
  shortNoticeDays: 14,   // behov närmare än så från prognosdatum = kort varsel
};
export const FORECAST_RULES = { ...DEFAULT_RULES };
const withAliases = (r) => Object.assign(r, { monthChangePct: r.lowPct, bigChangePct: r.lowPct });
withAliases(FORECAST_RULES);

/** Kontrollerar gränserna. Ger { rules } eller { error }. */
export function validateRules(input = {}) {
  const r = { ...DEFAULT_RULES };
  const int = (k, min, max) => {
    if (input[k] === undefined || input[k] === null || input[k] === '') return null;
    const n = Number(input[k]);
    if (!Number.isInteger(n) || n < min || n > max) return `${k} måste vara ett heltal mellan ${min} och ${max}`;
    r[k] = n;
    return null;
  };
  const err = int('lowPct', 1, 1000) || int('mediumPct', 1, 1000) || int('highPct', 1, 1000)
    || int('minAbsChange', 0, 1000000) || int('frozenDays', 0, 365) || int('shortNoticeDays', 0, 365);
  if (err) return { error: err };
  if (input.nearBump !== undefined) r.nearBump = Boolean(input.nearBump);
  if (!(r.lowPct < r.mediumPct && r.mediumPct < r.highPct)) return { error: 'Gränserna måste öka: Låg < Medel < Hög.' };
  return { rules: r };
}

/** Sätter gränserna som används vid tolkning och jämförelse. */
export function setForecastRules(input) {
  const { rules } = validateRules(input ?? {});
  Object.assign(FORECAST_RULES, rules ?? DEFAULT_RULES);
  withAliases(FORECAST_RULES);
  return FORECAST_RULES;
}

export const LEVELS = ['low', 'medium', 'high'];
export const LEVEL_LABEL = { low: 'Låg', medium: 'Medel', high: 'Hög' };
/**
 * Nivå för en ändring i procent, eller null om den är inom toleransen.
 * Ändringar nära i tiden höjs ett steg om nearBump är på. Helt ny volym
 * (inget att räkna procent på) blir Medel.
 */
export function changeLevel(pct, near = false, R = FORECAST_RULES) {
  let i;
  if (pct === null || pct === undefined) i = 1;
  else {
    const a = Math.abs(pct);
    i = a >= R.highPct ? 2 : a >= R.mediumPct ? 1 : a >= R.lowPct ? 0 : -1;
  }
  if (i < 0) return null;
  if (near && R.nearBump) i = Math.min(2, i + 1);
  return LEVELS[i];
}


// ---------------------------------------------------------------- hjälp ---
const clean = (v) => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s === '' ? null : s;
};
const UNIT_MAP = { EA: 'ST', PCS: 'ST', PC: 'ST', STK: 'ST', STYCK: 'ST', ST: 'ST', 'ST.': 'ST', PCE: 'ST' };
const normUnit = (u) => {
  const s = clean(u)?.toUpperCase();
  return s ? (UNIT_MAP[s] ?? s) : 'ST';
};
const isIsoDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const round3 = (n) => Math.round(n * 1000) / 1000;

/** ISO-vecka som "2027-W05". */
export function isoWeekKey(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
const mondayOfIsoWeek = (year, week) => {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (week - 1) * 7);
  return monday.toISOString().slice(0, 10);
};

// Excel-datum som "11/20/26 0:00" (amerikanskt M/D/YY) när cellen är text.
function parseAnyDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = XLSX.SSF.parse_date_code(v);
    return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  const s = String(v).trim();
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(\s|$)/);
  if (us) {
    const y = us[3].length === 2 ? `20${us[3]}` : us[3];
    return `${y}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  }
  const d = parseDate(v);
  return isIsoDate(d) ? d : null;
}

// ------------------------------------------------------------------ XML ---
const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  removeNSPrefix: true,
  isArray: (name) => ['Forecast', 'Part', 'Row', 'Article', 'Item', 'Line', 'Period', 'Schedule'].includes(name),
});
const arr = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const txt = (v) => (v && typeof v === 'object' ? v['#text'] ?? null : v ?? null);
const pick = (node, ...keys) => {
  if (!node || typeof node !== 'object') return null;
  for (const k of keys) if (node[k] !== undefined) return clean(txt(node[k]));
  return null;
};

export function looksLikeForecastXml(text) {
  return /<\s*(?:\w+:)?(FORECAST\d*|Forecast|DeliverySchedule|Leveransplan|Prognos)\b/i.test(text.slice(0, 4000));
}

export function parseForecastXml(text) {
  const doc = xmlParser.parse(text);
  const rootKey = Object.keys(doc).find((k) => !k.startsWith('?'));
  const root = doc[rootKey] ?? {};
  const forecasts = arr(root.Forecast ?? root.DeliverySchedule ?? root.Prognos ?? root);
  const result = [];
  for (const f of forecasts) {
    const head = f.Head ?? f.Header ?? f;
    const buyer = head.Buyer ?? head.Customer ?? {};
    const supplier = head.Supplier ?? {};
    const refs = head.References ?? {};
    const rowsNode = head.Rows ?? f.Rows ?? head.Lines ?? f;
    const parts = arr(rowsNode.Part ?? rowsNode.Article ?? rowsNode.Item);
    const lines = [];
    for (const p of parts) {
      const sku = pick(p, 'PartNumber', 'ArticleNumber', 'ItemNumber', 'Artikelnummer');
      const base = {
        sku,
        supplierSku: pick(p, 'SuppliersPartNumber', 'SupplierPartNumber'),
        description: pick(p, 'PartDescription', 'Description', 'Benamning', 'Benämning'),
        unit: pick(p, 'Unit', 'Enhet'),
      };
      for (const r of arr(p.Row ?? p.Line ?? p.Period ?? p.Schedule)) {
        lines.push({
          ...base,
          date: pick(r, 'DeliveryDate', 'Date', 'Leveransdatum'),
          quantity: pick(r, 'Quantity', 'Qty', 'Antal'),
          prevQuantity: pick(r, 'PreviousQuantity', 'PrevQuantity'),
          type: pick(r, 'Type', 'RowType') ?? 'Prognos',
          ref: pick(r, 'RowId', 'Reference', 'OrderNumber'),
        });
      }
    }
    result.push({
      planNumber: pick(f, 'ForecastNumber', 'Number') ?? pick(head, 'ForecastNumber'),
      forecastDate: pick(f, 'ForecastDate', 'Date') ?? pick(head, 'ForecastDate'),
      customer: pick(buyer, 'Name', 'Namn'),
      customerNumber: pick(buyer, 'BuyerCode', 'CustomerNumber', 'Code', 'Id'),
      supplierNumber: pick(supplier, 'SuplierCode', 'SupplierCode', 'Code', 'Id'),
      buyerReference: pick(refs, 'BuyerReference'),
      supplierReference: pick(refs, 'SupplierReference'),
      software: [root.SoftwareManufacturer, root.SoftwareName].filter(Boolean).join(' ') || null,
      lines,
    });
  }
  return result.filter((f) => f.lines.length);
}

// ---------------------------------------------------------- Excel / CSV ---
const COLS = {
  sku: ['product id', 'productid', 'artikelnummer', 'artikelnr', 'art nr', 'artnr', 'artikel', 'part number', 'partnumber', 'part no', 'item', 'item no', 'item number', 'material', 'sku', 'kundens artikelnummer'],
  supplierSku: ["supplier's product id", 'suppliers product id', 'supplier product id', 'lev art nr', 'levartnr', 'leverantörens artikelnummer', 'vårt artikelnummer', 'supplier part number'],
  description: ['description', 'benämning', 'beskrivning', 'prod descr', 'product description', 'item description', 'text'],
  date: ['shipment time', 'delivery date', 'leveransdatum', 'lev datum', 'levdatum', 'need date', 'due date', 'behovsdatum', 'datum', 'date', 'ship date', 'confirm horizon date'],
  quantity: ['dmd qty', 'demand qty', 'demand quantity', 'forecast qty', 'prognos', 'quantity', 'qty', 'antal', 'kvantitet', 'kvant'],
  prevQuantity: ['prev dmd qty', 'previous qty', 'prev qty', 'previous demand', 'föregående', 'föregående antal', 'tidigare antal'],
  unit: ['unit', 'enhet', 'uom'],
  site: ['site name', 'sitename', 'site', 'plant', 'fabrik', 'mottagare', 'leveransadress', 'ship to'],
  siteId: ['site id', 'siteid', 'plant id'],
  forecastDate: ['forecast date', 'prognosdatum', 'utskriftsdatum', 'plan date', 'last update'],
  supplierNumber: ['supplier id', 'supplierid', 'leverantörsnummer', 'leverantörsnr', 'supplier number', 'vendor'],
  customer: ['customer', 'kund', 'kundnamn', 'buyer', 'customer name'],
  customerNumber: ['customer number', 'kundnummer', 'kundnr', 'customer id'],
  type: ['typ av krav', 'kravtyp', 'type', 'typ', 'requirement type', 'status'],
  ref: ['order', 'ordernr', 'row', 'pos', 'line id', 'schedule line'],
};
const COL_KEYS = Object.fromEntries(Object.entries(COLS).map(([f, list]) => [f, list.map(normKey)]));

/** Hitta kolumn per fält – första träffen i listans ordning vinner. */
function mapColumns(header) {
  const keys = header.map((h) => normKey(h));
  const map = {};
  const used = new Set();
  for (const [field, aliases] of Object.entries(COL_KEYS)) {
    for (const a of aliases) {
      const idx = keys.findIndex((k, i) => k === a && !used.has(i));
      if (idx > -1) { map[field] = idx; used.add(idx); break; }
    }
  }
  return map;
}

// Rubriker som ser ut som perioder i en "bred" prognos.
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, maj: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dec: 12 };
function periodFromHeader(h, fallbackYear) {
  if (h instanceof Date) return parseDate(h);
  if (typeof h === 'number' && h > 20000 && h < 80000) return parseAnyDate(h);
  const s = String(h ?? '').trim().toLowerCase();
  let m = s.match(/^(?:(\d{4})[-\s]?)?(?:v|w|vecka|week|wk)\.?\s*(\d{1,2})(?:[-\s/](\d{2,4}))?$/);
  if (m) {
    const year = Number(m[1] ?? (m[3] ? (m[3].length === 2 ? `20${m[3]}` : m[3]) : fallbackYear));
    return mondayOfIsoWeek(year, Number(m[2]));
  }
  m = s.match(/^(\d{4})-w(\d{1,2})$/);
  if (m) return mondayOfIsoWeek(Number(m[1]), Number(m[2]));
  m = s.match(/^(\d{4})[-/](\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-01`;
  m = s.match(/^([a-zåäö]{3})[a-zåäö]*\.?[\s-]*(\d{2,4})?$/);
  if (m && MONTHS[m[1]]) {
    const y = m[2] ? (m[2].length === 2 ? `20${m[2]}` : m[2]) : fallbackYear;
    return `${y}-${String(MONTHS[m[1]]).padStart(2, '0')}-01`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return null;
}

const FORECAST_MARKERS = ['dmdqty', 'prevdmdqty', 'forecastdate', 'prognosdatum', 'demandqty', 'forecastqty', 'shipmenttime', 'typavkrav'];

/** Returnerar prognoser om arbetsboken ser ut som en prognos, annars null. */
export function parseForecastWorkbook(wb, { sheetHint = false } = {}) {
  const out = [];
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: false });
    const hint = sheetHint || /forecast|prognos|leveransplan|schedule|behov/i.test(name);
    const f = parseForecastRows(rows, { hint });
    if (f) out.push(...f);
  }
  return out.length ? out : null;
}

export function parseForecastRows(rows, { hint = false } = {}) {
  for (let h = 0; h < Math.min(rows.length, 30); h++) {
    const header = rows[h] ?? [];
    const keys = header.map((c) => normKey(c));
    const map = mapColumns(header);
    const marker = keys.some((k) => FORECAST_MARKERS.includes(k));
    const hasOrderCol = keys.some((k) => ['ordernummer', 'ordernr', 'ordernumber', 'orderno', 'ponumber', 'inköpsorder'].includes(k));

    // Lång tabell: artikel + datum + antal på varje rad
    if (map.sku !== undefined && map.date !== undefined && map.quantity !== undefined && (marker || (hint && !hasOrderCol))) {
      return longTable(rows.slice(h + 1), map, rows.slice(0, h));
    }

    // Bred tabell: artikel + minst tre periodkolumner
    if (map.sku !== undefined) {
      const meta = metaAbove(rows.slice(0, h));
      const baseYear = Number((parseAnyDate(meta.forecastDate) ?? new Date().toISOString()).slice(0, 4));
      // Rubriker utan år ("v49", "v50", "v1" ...): öka året när perioderna börjar om
      let year = baseYear;
      let prev = null;
      const periods = header.map((c, i) => {
        if (i === map.sku || i === map.description) return null;
        let p = periodFromHeader(c, year);
        if (p && prev && p < prev && !/\d{4}/.test(String(c))) { year++; p = periodFromHeader(c, year); }
        if (p) prev = p;
        return p;
      });
      const periodCols = periods.map((p, i) => (p ? i : -1)).filter((i) => i > -1);
      if (periodCols.length >= 3 && (hint || marker || !hasOrderCol)) {
        return wideTable(rows.slice(h + 1), map, periods, periodCols, rows.slice(0, h));
      }
    }
  }
  return null;
}

/** Nyckel/värde ovanför tabellen, t.ex. "Kund: X", "Prognosdatum: ...". */
function metaAbove(rows) {
  const meta = {};
  for (const row of rows) {
    const cells = row.filter((c) => c !== null && c !== '');
    for (let i = 0; i < cells.length; i++) {
      const m = String(cells[i]).match(/^([^:]+):\s*(.*)$/);
      const [label, inline] = m ? [m[1], m[2]] : [cells[i], null];
      const field = Object.entries(COL_KEYS).find(([, a]) => a.includes(normKey(label)))?.[0];
      if (!field) continue;
      const value = inline || cells[i + 1];
      if (value !== undefined && value !== null && value !== '') meta[field] = value;
    }
  }
  return meta;
}

function longTable(rows, map, above) {
  const meta = metaAbove(above);
  const get = (row, f) => (map[f] === undefined ? null : row[map[f]]);
  const groups = new Map();
  for (const row of rows) {
    const sku = clean(get(row, 'sku'));
    const qty = get(row, 'quantity');
    if (!sku && (qty === null || qty === '')) continue;
    const forecastDate = parseAnyDate(get(row, 'forecastDate')) ?? parseAnyDate(meta.forecastDate);
    const supplierNumber = clean(get(row, 'supplierNumber')) ?? clean(meta.supplierNumber);
    const customer = clean(get(row, 'customer')) ?? clean(meta.customer);
    const customerNumber = clean(get(row, 'customerNumber')) ?? clean(meta.customerNumber);
    const key = [customer, customerNumber, supplierNumber].join('|');
    if (!groups.has(key)) groups.set(key, { customer, customerNumber, supplierNumber, dates: new Set(), lines: [] });
    const g = groups.get(key);
    if (forecastDate) g.dates.add(forecastDate);
    const siteName = clean(get(row, 'site'));
    const siteId = clean(get(row, 'siteId'));
    g.lines.push({
      sku,
      supplierSku: clean(get(row, 'supplierSku')),
      description: clean(get(row, 'description')),
      unit: get(row, 'unit'),
      site: siteName && siteId ? `${siteId} · ${siteName}` : siteName ?? siteId,
      date: get(row, 'date'),
      quantity: qty,
      prevQuantity: get(row, 'prevQuantity'),
      type: clean(get(row, 'type')) ?? 'Prognos',
      ref: null,
      forecastDate,
    });
  }
  return [...groups.values()].map((g) => ({
    customer: g.customer,
    customerNumber: g.customerNumber,
    supplierNumber: g.supplierNumber,
    forecastDate: [...g.dates].sort().at(-1) ?? null,
    forecastDates: [...g.dates].sort(),
    lines: g.lines,
  }));
}

function wideTable(rows, map, periods, periodCols, above) {
  const meta = metaAbove(above);
  const lines = [];
  for (const row of rows) {
    const sku = clean(row[map.sku]);
    if (!sku || /^(summa|totalt|total)$/i.test(sku)) continue;
    for (const i of periodCols) {
      const q = parseNumber(row[i]);
      if (q === null || q === 0) continue;
      lines.push({
        sku,
        supplierSku: map.supplierSku !== undefined ? clean(row[map.supplierSku]) : null,
        description: map.description !== undefined ? clean(row[map.description]) : null,
        unit: map.unit !== undefined ? row[map.unit] : null,
        site: map.site !== undefined ? clean(row[map.site]) : null,
        date: periods[i],
        quantity: q,
        type: 'Prognos',
      });
    }
  }
  return [{
    customer: clean(meta.customer),
    customerNumber: clean(meta.customerNumber),
    supplierNumber: clean(meta.supplierNumber),
    forecastDate: parseAnyDate(meta.forecastDate),
    lines,
  }];
}

// ------------------------------------------------------------ PDF / text ---
const TYPE_RE = /^(Prognos|Prognosorder|Fast order|Fast|Order|Avrop|Bekräftad|Planerad|Forecast|Firm|Planned)$/i;
// Bara prognosrader läses in. Order, fasta avrop och redan gjorda leveranser hoppas över.
export const FORECAST_TYPE_RE = /^(Prognos|Prognosorder|Planerad|Forecast|Planned)$/i;
export const ORDER_TYPE_RE = /^(Fast order|Fast|Order|Avrop|Bekräftad|Firm)$/i;
// Avsnittet med redan levererat (t.ex. "Senaste leveranserna" med Ankomstdatum)
const DELIVERED_RE = /^(Senaste(\s+leveranserna)?|leveranserna|Levererat|Leveranser|Ankomstdatum:?)$/i;
const ROW_RE = /^(\d{4}-\d{2}-\d{2})\s+(-?\d{1,3}(?:[  ]\d{3})*(?:,\d+)?|-?\d+(?:[.,]\d+)?)\s+([A-Za-zÅÄÖåäö]{1,5})\b\s*(.*)$/;
const ART_RE = /^([A-Z0-9][A-Z0-9\-./]{1,})\s+(\S.*)$/;
const SUM_RE = /^(Prognos|Fast order|Fast|Order|Avrop|Totalt|Forecast|Firm)\s+(-?\d{1,3}(?:[  ]\d{3})*(?:,\d+)?)\s+([A-Za-zÅÄÖåäö]{1,5})$/i;

export function looksLikeForecastText(text) {
  const rows = text.split('\n').filter((l) => ROW_RE.test(l.trim())).length;
  return rows >= 3 && /(leveransplan|prognos|forecast|delivery schedule|behovsplan)/i.test(text);
}

export function parseForecastText(text) {
  const lines = text.split('\n').map((l) => l.trim());
  const at = (re) => lines.findIndex((l) => re.test(l));
  const after = (re, n = 1) => { const i = at(re); return i > -1 ? lines[i + n] ?? null : null; };

  const planNumber = text.match(/Leveransplan\s+(\S+)/i)?.[1] ?? text.match(/(?:Delivery schedule|Forecast)\s+(?:no\.?\s*)?(\d\S*)/i)?.[1] ?? null;
  const supplierNumber = after(/^Leveransplan\b.*Leverantörsnummer/i)?.split(/\s+/)[0]
    ?? text.match(/Leverantörsnummer[:\s]+(\d+)/i)?.[1] ?? null;
  const forecastDate = parseAnyDate(after(/^Utskriftsdatum$/i) ?? text.match(/(?:Utskriftsdatum|Prognosdatum|Datum)[:\s]+(\d{4}-\d{2}-\d{2})/i)?.[1]);
  const kundLine = after(/Vårt kundnr/i);
  const customerNumber = kundLine?.split(/\s+/).find((t) => /^\d{3,}$/.test(t)) ?? text.match(/(?:Vårt kundnr|Kundnummer)[:\s]+(\d+)/i)?.[1] ?? null;
  const customer = clean(after(/^Leveransadress\s+Postadress$/i)) ?? clean(after(/^Postadress\s+Besöksadress/i));

  const out = [];
  const sums = {};
  const skipped = { order: 0, delivered: 0 };
  let current = null;
  let type = 'Prognos';
  let inSums = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l) continue;
    if (/^Artikelsummor$/i.test(l)) { inSums = true; continue; }
    if (inSums) {
      const s = l.match(SUM_RE);
      if (s && current) {
        // Bara prognossumman jämförs med raderna; ordersumman hör till rader som inte läses in
        if (FORECAST_TYPE_RE.test(s[1])) sums[current.sku] = (sums[current.sku] ?? 0) + parseNumber(s[2]);
        continue;
      }
      inSums = false;
    }
    if (TYPE_RE.test(l)) { type = l; continue; }
    if (DELIVERED_RE.test(l)) { type = 'Levererat'; continue; }
    const r = l.match(ROW_RE);
    if (r && current && !FORECAST_TYPE_RE.test(type)) {
      if (type === 'Levererat') skipped.delivered++; else skipped.order++;
      continue;
    }
    if (/^Ankomstdatum\b/i.test(l)) { skipped.delivered++; continue; }
    if (r && current) {
      const rest = r[4].split(/\s+/).filter(Boolean);
      out.push({
        ...current,
        date: r[1],
        quantity: parseNumber(r[2]),
        unit: r[3],
        type,
        ref: rest.find((t) => t.startsWith('#')) ?? null,
        supplierSku: current.supplierSku ?? rest.find((t) => !t.startsWith('#') && /\d/.test(t)) ?? null,
      });
      continue;
    }
    // Artikelrubrik: följs av en typrad eller en datumrad
    const a = l.match(ART_RE);
    const next = lines.slice(i + 1, i + 3).find(Boolean) ?? '';
    if (a && !/^\d{4}-\d{2}-\d{2}/.test(l) && (TYPE_RE.test(next) || ROW_RE.test(next))) {
      current = { sku: a[1], description: clean(a[2]), supplierSku: null };
      type = 'Prognos';
    }
  }
  return [{ planNumber, customer, customerNumber, supplierNumber, forecastDate, lines: out, articleSums: sums, skipped }];
}

// ------------------------------------------------------------ normalisering ---
const warn = (severity, message) => ({ severity, message });

/** Städar en prognos och sätter avvikelser inom filen. */
export function finalizeForecast(raw, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const R = FORECAST_RULES;
  const warnings = [];
  const forecastDate = parseAnyDate(raw.forecastDate);
  // Rader av ordertyp (fast order, avrop) i Excel, CSV och XML hoppas också över
  const skippedOrder = (raw.skipped?.order ?? 0) + (raw.lines ?? []).filter((l) => ORDER_TYPE_RE.test(String(l.type ?? '').trim())).length;
  const skippedDelivered = raw.skipped?.delivered ?? 0;
  const lines = (raw.lines ?? []).filter((l) => !ORDER_TYPE_RE.test(String(l.type ?? '').trim())).map((l) => {
    const quantity = typeof l.quantity === 'number' ? l.quantity : parseNumber(l.quantity);
    const prev = l.prevQuantity === undefined || l.prevQuantity === null || l.prevQuantity === '' ? null : parseNumber(l.prevQuantity);
    return {
      sku: clean(l.sku),
      supplierSku: clean(l.supplierSku),
      description: clean(l.description),
      unit: normUnit(l.unit),
      site: clean(l.site),
      date: parseAnyDate(l.date),
      quantity: quantity === null ? null : round3(quantity),
      prevQuantity: prev === null ? null : round3(prev),
      type: clean(l.type) ?? 'Prognos',
      ref: clean(l.ref),
      flags: [],
    };
  })
    .filter((l) => l.sku || l.quantity !== null)
    .sort((a, b) => (a.sku ?? '').localeCompare(b.sku ?? '') || (a.site ?? '').localeCompare(b.site ?? '') || (a.date ?? '').localeCompare(b.date ?? ''))
    .map((l, i) => ({ lineNo: i + 1, ...l }));

  const f = {
    kind: 'forecast',
    planNumber: clean(raw.planNumber),
    customer: clean(raw.customer),
    customerNumber: clean(raw.customerNumber),
    supplierNumber: clean(raw.supplierNumber),
    forecastDate,
    buyerReference: clean(raw.buyerReference),
    supplierReference: clean(raw.supplierReference),
    sites: [...new Set(lines.map((l) => l.site).filter(Boolean))],
    lines,
  };

  // --- kontroller per rad
  const seen = new Map();
  const base = forecastDate ?? today;
  for (const l of lines) {
    if (!l.sku) l.flags.push('Art.nr saknas');
    if (l.quantity === null) l.flags.push('Antal saknas');
    else if (l.quantity < 0) l.flags.push('Negativt antal');
    if (!l.date) l.flags.push('Ogiltigt datum');
    else {
      const d = daysBetween(base, l.date);
      if (d < 0) l.flags.push('Datum passerat');
      else if (d < R.shortNoticeDays) l.flags.push('Kort varsel');
    }
    if (l.unit !== 'ST') l.flags.push(`Enhet ${l.unit}`);
    const key = `${l.sku}|${l.site}|${l.date}|${l.type}`;
    if (seen.has(key)) l.flags.push('Dubblettrad');
    seen.set(key, true);

    // Ändring mot föregående prognos när filen själv har det (Prev Dmd Qty)
    if (l.prevQuantity !== null && l.quantity !== null && l.prevQuantity !== l.quantity) {
      const diff = round3(l.quantity - l.prevQuantity);
      l.change = diff;
      if (l.prevQuantity === 0) l.flags.push('Ny rad');
      else if (l.quantity === 0) l.flags.push('Borttagen');
      else l.flags.push(diff > 0 ? `Ökad +${diff}` : `Minskad ${diff}`);
    }
  }

  const count = (pred) => lines.filter(pred).length;
  const hasFlag = (flag) => (l) => l.flags.some((x) => x === flag || x.startsWith(flag));

  if (!f.customer && !f.customerNumber) {
    warnings.push(warn('high', f.supplierNumber
      ? `Kund framgår inte av filen (vårt lev.nr hos kunden: ${f.supplierNumber}) – välj kund vid import`
      : 'Kund kunde inte identifieras'));
  }
  if (!forecastDate) warnings.push(warn('medium', 'Prognosdatum saknas – dagens datum används för kontrollerna'));
  if (!lines.length) warnings.push(warn('high', 'Inga prognosrader hittades'));
  if (count(hasFlag('Antal saknas'))) warnings.push(warn('high', `Antal saknas på ${count(hasFlag('Antal saknas'))} rader`));
  if (count(hasFlag('Ogiltigt datum'))) warnings.push(warn('high', `Ogiltigt leveransdatum på ${count(hasFlag('Ogiltigt datum'))} rader`));
  if (count(hasFlag('Art.nr saknas'))) warnings.push(warn('high', `Artikelnummer saknas på ${count(hasFlag('Art.nr saknas'))} rader`));
  if (count(hasFlag('Negativt antal'))) warnings.push(warn('high', `Negativt antal på ${count(hasFlag('Negativt antal'))} rader`));
  if (count(hasFlag('Datum passerat'))) warnings.push(warn('high', `${count(hasFlag('Datum passerat'))} rader har leveransdatum före prognosdatum (försenade)`));
  if (count(hasFlag('Kort varsel'))) warnings.push(warn('medium', `${count(hasFlag('Kort varsel'))} rader med kort varsel (< ${R.shortNoticeDays} dagar)`));
  if (count(hasFlag('Dubblettrad'))) warnings.push(warn('medium', `${count(hasFlag('Dubblettrad'))} dubblettrader (samma artikel, datum och mottagare)`));
  const otherUnits = [...new Set(lines.filter((l) => l.unit !== 'ST').map((l) => l.unit))];
  if (otherUnits.length) warnings.push(warn('low', `Annan enhet än styck: ${otherUnits.join(', ')} (${count((l) => l.unit !== 'ST')} rader)`));

  if (skippedOrder || skippedDelivered) {
    const parts = [
      skippedOrder && `${skippedOrder} ${skippedOrder === 1 ? 'orderrad' : 'orderrader'}`,
      skippedDelivered && `${skippedDelivered} ${skippedDelivered === 1 ? 'rad med redan gjord leverans' : 'rader med redan gjorda leveranser'}`,
    ].filter(Boolean);
    warnings.push(warn('low', `${parts.join(' och ')} lästes inte in – bara prognosrader räknas`));
  }

  // Artikelsummor i PDF ska stämma med raderna
  for (const [sku, sum] of Object.entries(raw.articleSums ?? {})) {
    const rowsSum = round3(lines.filter((l) => l.sku === sku).reduce((n, l) => n + (l.quantity ?? 0), 0));
    if (Math.abs(rowsSum - sum) > 0.001) warnings.push(warn('high', `Artikelsumma stämmer inte för ${sku}: ${sum} i filen, ${rowsSum} i raderna`));
  }

  // Ändringar som filen själv redovisar (föregående antal)
  const changed = lines.filter((l) => l.change !== undefined);
  if (changed.length) {
    // Nivå per rad efter gränserna i Inställningar; nära i tiden höjs ett steg
    const byLevel = { low: 0, medium: 0, high: 0 };
    for (const l of changed) {
      if (!(l.prevQuantity > 0) || Math.abs(l.change) < R.minAbsChange) continue;
      const near = Boolean(l.date && daysBetween(base, l.date) < R.frozenDays);
      const level = changeLevel(Math.round(l.change / l.prevQuantity * 100), near);
      if (level) byLevel[level]++;
    }
    const added = count(hasFlag('Ny rad'));
    const removed = count(hasFlag('Borttagen'));
    const up = changed.filter((l) => l.prevQuantity > 0 && l.change > 0 && l.quantity > 0).length;
    const down = changed.filter((l) => l.prevQuantity > 0 && l.change < 0 && l.quantity > 0).length;
    for (const level of ['high', 'medium', 'low']) {
      if (byLevel[level]) warnings.push(warn(level, `${byLevel[level]} rader ändrade mot föregående prognos i filen – nivå ${LEVEL_LABEL[level]}`));
    }
    warnings.push(warn('low', `Mot föregående prognos i filen: ${added} nya, ${up} ökade, ${down} minskade, ${removed} borttagna rader`));
  }

  const qtySum = round3(lines.reduce((n, l) => n + (l.quantity ?? 0), 0));
  const dates = lines.map((l) => l.date).filter(Boolean).sort();
  f.totals = {
    articles: new Set(lines.map((l) => l.sku)).size,
    rows: lines.length,
    quantity: qtySum,
    from: dates[0] ?? null,
    to: dates.at(-1) ?? null,
    forecastDates: raw.forecastDates?.length > 1 ? raw.forecastDates : undefined,
  };
  f.warnings = dedupe(warnings);
  f.status = statusFor(f.warnings);
  return f;
}

export const statusFor = (warnings) => (warnings.some((w) => w.severity !== 'low') ? 'deviation' : 'parsed');

function dedupe(list) {
  const seen = new Set();
  return list.filter((w) => !seen.has(w.message) && seen.add(w.message));
}

/** Nyckel som identifierar kunden mellan prognoser. */
export function customerKey(f) {
  if (f.customerNumber) return `kund:${f.customerNumber}`;
  if (f.supplierNumber) return `lev:${f.supplierNumber}`;
  if (f.customer) return `namn:${normKey(f.customer)}`;
  return null;
}

/** Fingeravtryck för att känna igen samma prognos i olika format (PDF/XML). */
export function forecastFingerprint(lines) {
  return lines
    .map((l) => `${l.sku}|${l.date}|${l.quantity}`)
    .sort()
    .join(';');
}

/**
 * Jämför en ny prognos med kundens förra prognos per artikel och månad.
 * Returnerar avvikelser och sätter flaggor på raderna i `current`.
 */
export function compareWithPrevious(current, previous) {
  const R = FORECAST_RULES;
  const month = (d) => d?.slice(0, 7);
  const sumBy = (lines) => {
    const m = new Map();
    for (const l of lines) {
      if (!l.sku || !l.date || l.quantity === null) continue;
      const k = `${l.sku}|${month(l.date)}`;
      m.set(k, (m.get(k) ?? 0) + l.quantity);
    }
    return m;
  };
  // Jämför bara den tid som båda prognoserna täcker: från det senaste av
  // prognosdatumen och första leveransdatumen, till och med månaden för det
  // tidigaste sista leveransdatumet. Redan levererade rader som inte lästs in
  // i den nya prognosen, och månader bortom den kortare horisonten, räknas då
  // inte som att antalet gått till noll.
  const datesOf = (lines) => lines.map((l) => l.date).filter(Boolean).sort();
  const prevDates = datesOf(previous.lines);
  const curDates = datesOf(current.lines);
  const fromDate = [previous.forecastDate, current.forecastDate, prevDates[0], curDates[0]].filter(Boolean).sort().at(-1);
  const toDate = [prevDates.at(-1), curDates.at(-1)].filter(Boolean).sort()[0];
  const to = month(toDate);
  // Nära i tiden räknas från prognosdatumet, som tidigare
  const near = month([previous.forecastDate, current.forecastDate].filter(Boolean).sort().at(-1) ?? fromDate);
  const inRange = (d) => (!fromDate || d >= fromDate) && (!to || month(d) <= to);
  const shared = (lines) => lines.filter((l) => l.date && inRange(l.date));

  const a = sumBy(shared(previous.lines));
  const b = sumBy(shared(current.lines));
  const prevSkus = new Set(previous.lines.map((l) => l.sku));
  const curSkus = new Set(current.lines.map((l) => l.sku));
  const newSkus = [...curSkus].filter((s) => !prevSkus.has(s));
  const goneSkus = [...prevSkus].filter((s) => !curSkus.has(s));

  const changes = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const [sku, m] = k.split('|');
    if (!prevSkus.has(sku) || !curSkus.has(sku)) continue;
    const was = a.get(k) ?? 0;
    const now = b.get(k) ?? 0;
    const diff = round3(now - was);
    if (!diff || Math.abs(diff) < R.minAbsChange) continue;
    const pct = was ? Math.round((diff / was) * 100) : null;
    // De närmaste två månaderna räknas som nära i tiden
    const level = changeLevel(pct, Boolean(near && m <= addMonths(near, 1)));
    if (level) changes.push({ sku, month: m, was, now, diff, pct, level });
  }
  changes.sort((x, y) => x.month.localeCompare(y.month) || Math.abs(y.diff) - Math.abs(x.diff));

  for (const l of current.lines) {
    if (newSkus.includes(l.sku) && !l.flags.includes('Ny artikel')) l.flags.push('Ny artikel');
    const c = changes.find((x) => x.sku === l.sku && x.month === month(l.date));
    if (c && !l.flags.some((f) => f.startsWith('Månad'))) l.flags.push(`Månad ${c.diff > 0 ? '+' : ''}${c.diff}${c.pct !== null ? ` (${c.pct > 0 ? '+' : ''}${c.pct} %)` : ''}`);
  }

  const totalWas = round3(shared(previous.lines).reduce((n, l) => n + (l.quantity ?? 0), 0));
  const totalNow = round3(shared(current.lines).reduce((n, l) => n + (l.quantity ?? 0), 0));
  const warnings = [];
  for (const level of ['high', 'medium', 'low']) {
    const n = changes.filter((c) => c.level === level).length;
    if (n) warnings.push(warn(level, `${n} artikel/månader ändrade mot förra prognosen – nivå ${LEVEL_LABEL[level]}`));
  }
  if (goneSkus.length) warnings.push(warn('medium', `${goneSkus.length} artiklar finns inte längre med: ${goneSkus.slice(0, 5).join(', ')}${goneSkus.length > 5 ? ' …' : ''}`));
  if (newSkus.length) warnings.push(warn('low', `${newSkus.length} nya artiklar: ${newSkus.slice(0, 5).join(', ')}${newSkus.length > 5 ? ' …' : ''}`));
  const pctTotal = totalWas ? Math.round(((totalNow - totalWas) / totalWas) * 100) : null;
  warnings.push(warn('low', `Mot prognos ${previous.forecastDate ?? ''} (${previous.fileName ?? ''}): total volym ${pctTotal === null ? '–' : `${pctTotal > 0 ? '+' : ''}${pctTotal} %`} i jämförbara månader`));

  return { warnings, changes, newSkus, goneSkus, previousId: previous.id ?? null };
}

function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
