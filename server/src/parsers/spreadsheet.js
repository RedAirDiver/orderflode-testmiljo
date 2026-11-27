// Excel (XLS/XLSX/ODS) och CSV/TSV via SheetJS.
//
// Strategi: hitta rubrikraden (minst två kolumner som matchar kända fält),
// läs nyckel/värde-par ovanför rubrikraden som orderhuvud, och gruppera
// raderna per ordernummer om en sådan kolumn finns.
import * as XLSX from 'xlsx';
import { fieldFor, HEADER_FIELDS, LINE_FIELDS } from './normalize.js';

const ALL_FIELDS = [...HEADER_FIELDS, ...LINE_FIELDS];
const blank = (v) => v === null || v === undefined || String(v).trim() === '';

export function parseSpreadsheet(input, { type = 'buffer' } = {}) {
  // CSV/text läses rått (raw) – annars tolkar SheetJS "89,50" som 8950.
  // Tal och datum normaliseras i stället av normalize.js.
  const wb = type === 'string'
    ? XLSX.read(input, { type, raw: true })
    : XLSX.read(input, { type, cellDates: true });
  const orders = [];
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: false });
    orders.push(...parseRows(rows));
  }
  return orders;
}

function parseRows(rows) {
  const headerIdx = rows.findIndex((row) => {
    const fields = row.map((c) => fieldFor(c, ALL_FIELDS)).filter(Boolean);
    return new Set(fields).size >= 2 && fields.some((f) => LINE_FIELDS.includes(f));
  });
  if (headerIdx === -1) return [];

  // Orderhuvud ovanför rubrikraden, t.ex. "Ordernummer | 40-2191"
  const meta = {};
  for (const row of rows.slice(0, headerIdx)) {
    for (let i = 0; i < row.length - 1; i++) {
      const f = fieldFor(String(row[i] ?? '').replace(/:$/, ''), HEADER_FIELDS);
      if (f && row[i + 1] !== null && meta[f] === undefined) meta[f] = row[i + 1];
    }
  }

  const columns = rows[headerIdx].map((c) => fieldFor(c, ALL_FIELDS));
  const byOrder = new Map();
  for (const row of rows.slice(headerIdx + 1)) {
    if (row.every((c) => c === null || String(c).trim() === '')) continue;
    const rec = {};
    columns.forEach((f, i) => { if (f && blank(rec[f]) && !blank(row[i])) rec[f] = row[i]; });
    // Hoppa över summeringsrader ("Totalt", "Summa") – de saknar artikel och antal
    if (blank(rec.sku) && blank(rec.quantity)) continue;

    const key = rec.orderNumber ?? meta.orderNumber ?? '__single__';
    if (!byOrder.has(key)) {
      const head = { ...meta };
      for (const f of HEADER_FIELDS) if (rec[f] != null) head[f] = rec[f];
      byOrder.set(key, { ...head, lines: [] });
    }
    const line = {};
    for (const f of LINE_FIELDS) line[f] = rec[f];
    byOrder.get(key).lines.push(line);
  }
  return [...byOrder.values()];
}
