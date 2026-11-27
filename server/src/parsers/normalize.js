// Gemensam normalisering: alla parsers producerar samma orderformat.
//
// {
//   orderNumber, customer, orderDate, deliveryDate, currency, reference,
//   lines: [{ lineNo, sku, description, quantity, unitPrice, lineTotal }],
//   total, warnings: [string]
// }

/** Gör en rubrik/nyckel jämförbar: gemener, utan mellanslag och skiljetecken. */
export function normKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^a-z0-9åäö]/g, '');
}

// Svenska och engelska synonymer för fält som brukar förekomma i orderfiler.
const RAW_ALIASES = {
  orderNumber: ['ordernummer', 'ordernr', 'order nr', 'order number', 'order no', 'order_no', 'orderno', 'order id', 'orderid', 'po', 'po number', 'ponumber', 'inköpsorder', 'inköpsordernr', 'beställningsnummer', 'beställning'],
  customer: ['kund', 'kundnamn', 'customer', 'customer name', 'customername', 'buyer', 'köpare', 'beställare', 'company', 'företag', 'bill to'],
  customerNumber: ['kundnummer', 'kundnr', 'customer number', 'customer no', 'customerid', 'customer id'],
  orderDate: ['orderdatum', 'datum', 'date', 'order date', 'beställningsdatum', 'created'],
  deliveryDate: ['leveransdatum', 'önskat leveransdatum', 'delivery date', 'deliverydate', 'ship date', 'leverans', 'lev datum', 'levdatum', 'lev'],
  currency: ['valuta', 'currency', 'cur'],
  reference: ['referens', 'er referens', 'vår referens', 'reference', 'ref', 'godsmärkning'],
  sku: ['artikelnummer', 'artikelnr', 'art nr', 'artnr', 'art', 'sku', 'item', 'item no', 'itemno', 'item number', 'product code', 'productcode', 'produktkod', 'partnumber', 'part no'],
  description: ['benämning', 'beskrivning', 'description', 'produkt', 'product', 'produktnamn', 'artikel', 'artikelnamn', 'text', 'name'],
  quantity: ['antal', 'kvantitet', 'qty', 'quantity', 'antal st', 'st', 'pcs', 'count'],
  unitPrice: ['á-pris', 'a-pris', 'apris', 'à-pris', 'pris', 'price', 'unit price', 'unitprice', 'styckpris', 'pris/st'],
  lineTotal: ['summa', 'belopp', 'radsumma', 'line total', 'linetotal', 'amount', 'totalt', 'total'],
};

export const ALIASES = Object.fromEntries(
  Object.entries(RAW_ALIASES).map(([field, list]) => [field, new Set(list.map(normKey))]),
);

export const HEADER_FIELDS = ['orderNumber', 'customer', 'customerNumber', 'orderDate', 'deliveryDate', 'currency', 'reference'];
export const LINE_FIELDS = ['sku', 'description', 'quantity', 'unitPrice', 'lineTotal', 'deliveryDate'];

/** Returnerar vilket fält en rubrik motsvarar, eller null. */
export function fieldFor(label, allowed = Object.keys(ALIASES)) {
  const key = normKey(label);
  if (!key) return null;
  for (const field of allowed) {
    if (ALIASES[field].has(key)) return field;
  }
  return null;
}

/** Tolkar tal i både svenskt (1 234,50) och engelskt (1,234.50) format. */
export function parseNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let s = String(value).replace(/[\s ]/g, '').replace(/(sek|kr|eur|usd|st|pcs|:-)$/i, '');
  if (!/[0-9]/.test(s)) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma > -1) {
    s = s.replace(',', '.');
  }
  const n = Number(s.replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Försöker göra om datum till ÅÅÅÅ-MM-DD, annars returneras originalet. */
export function parseDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    // Excel-datum kommer som UTC-midnatt, andra som lokal midnatt
    const utc = value.getUTCHours() === 0 && value.getUTCMinutes() === 0;
    const [y, m, d] = utc
      ? [value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate()]
      : [value.getFullYear(), value.getMonth() + 1, value.getDate()];
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const s = String(value).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return s;
}

const clean = (v) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};

const round2 = (n) => Math.round(n * 100) / 100;

export const STATUSES = ['received', 'parsed', 'deviation', 'confirmed', 'in_production', 'picking', 'shipped', 'rejected'];

const warn = (severity, message) => ({ severity, message });

/** Städar en order, räknar ut summor och sätter avvikelser (high/medium/low). */
export function finalizeOrder(raw) {
  const warnings = [...(raw.warnings ?? [])];
  const lines = (raw.lines ?? [])
    .map((l) => {
      const quantity = parseNumber(l.quantity);
      const unitPrice = parseNumber(l.unitPrice);
      let lineTotal = parseNumber(l.lineTotal);
      if (lineTotal === null && quantity !== null && unitPrice !== null) lineTotal = round2(quantity * unitPrice);
      return {
        sku: clean(l.sku),
        description: clean(l.description),
        quantity,
        unitPrice,
        lineTotal,
        deliveryDate: parseDate(l.deliveryDate),
      };
    })
    .filter((l) => l.sku || l.description || l.quantity !== null)
    .map((l, i) => ({ lineNo: i + 1, ...l }));

  const order = {
    orderNumber: clean(raw.orderNumber),
    customer: clean(raw.customer),
    customerNumber: clean(raw.customerNumber),
    orderDate: parseDate(raw.orderDate),
    deliveryDate: parseDate(raw.deliveryDate),
    currency: clean(raw.currency)?.toUpperCase() ?? 'SEK',
    reference: clean(raw.reference),
    lines,
  };
  order.total = round2(lines.reduce((sum, l) => sum + (l.lineTotal ?? 0), 0));

  if (!order.orderNumber) warnings.push(warn('high', 'Ordernummer saknas'));
  if (!order.customer) warnings.push(warn('medium', 'Kund kunde inte identifieras'));
  if (lines.length === 0) warnings.push(warn('high', 'Inga orderrader hittades'));
  for (const l of lines) {
    l.flags = [];
    if (!l.sku) l.flags.push('Art.nr saknas');
    if (l.quantity === null) l.flags.push('Antal saknas');
    if (l.unitPrice === null) l.flags.push('Pris saknas');
  }
  const missing = (flag) => lines.filter((l) => l.flags.includes(flag)).length;
  if (missing('Antal saknas')) warnings.push(warn('high', `Antal saknas på ${missing('Antal saknas')} rader`));
  if (missing('Art.nr saknas')) warnings.push(warn('medium', `Artikelnummer saknas på ${missing('Art.nr saknas')} rader`));
  if (missing('Pris saknas')) warnings.push(warn('medium', `Pris saknas på ${missing('Pris saknas')} rader`));
  if (order.orderDate && order.deliveryDate && order.deliveryDate < order.orderDate) {
    warnings.push(warn('high', 'Leveransdatum före orderdatum'));
  }

  order.warnings = dedupe(warnings);
  order.status = order.warnings.length ? 'deviation' : 'parsed';
  return order;
}

function dedupe(list) {
  const seen = new Set();
  return list.filter((w) => !seen.has(w.message) && seen.add(w.message));
}
