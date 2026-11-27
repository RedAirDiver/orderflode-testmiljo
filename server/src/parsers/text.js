// Fritext: används för .txt och för text som extraherats ur PDF.
//
// - Orderhuvud: rader som "Ordernummer: 40-2191" eller "Kund  Nordverk AB"
// - Orderrader: "IP-10432  Svetsad konsol, S355  22 st  1 250,00  27 500,00"
// - Flera ordrar i samma fil delas upp vid varje nytt ordernummer.
import { fieldFor, HEADER_FIELDS } from './normalize.js';

const NUM = String.raw`\d{1,3}(?:[  ]\d{3})*(?:[.,]\d+)?|\d+(?:[.,]\d+)?`;
const LINE_RE = new RegExp(
  String.raw`^\s*(?:(\d{1,3})[.)]?\s+)?` + // radnummer (valfritt)
    String.raw`([A-ZÅÄÖ0-9][A-ZÅÄÖ0-9\-_./]{2,})\s+` + // artikelnummer
    String.raw`(.+?)\s+` + // benämning
    `(${NUM})\\s*(?:st|pcs|ea|m|kg)?\\.?` + // antal
    `(?:\\s+(${NUM})\\s*(?:kr|sek|:-)?)?` + // á-pris
    `(?:\\s+(${NUM})\\s*(?:kr|sek|:-)?)?` + // radsumma
    String.raw`(?:\s+(?:lev\.?\s*)?(\d{4}-\d{2}-\d{2}))?\s*$`, // leveransdatum per rad
  'i',
);
const KV_RE = /^\s*([A-Za-zÅÄÖåäö][A-Za-zÅÄÖåäö .\-/]{1,30}?)\s*(?::|\t|\s{2,})\s*(.+?)\s*$/;

export function parseText(content) {
  const orders = [];
  let current = null;
  const start = () => (current = { lines: [] }, orders.push(current), current);

  for (const rawLine of String(content).split(/\r?\n/)) {
    const line = rawLine.replace(/ /g, ' ');
    if (!line.trim()) continue;

    const kv = line.match(KV_RE);
    const field = kv && fieldFor(kv[1], HEADER_FIELDS);
    if (field) {
      if (field === 'orderNumber' && (!current || current.orderNumber)) start();
      if (!current) start();
      if (current[field] === undefined) current[field] = kv[2];
      continue;
    }

    const m = line.match(LINE_RE);
    if (m && !/^(summa|totalt|total|moms)/i.test(m[2])) {
      if (!current) start();
      const [, , sku, description, quantity, unitPrice, lineTotal, deliveryDate] = m;
      current.lines.push({ sku, description, quantity, unitPrice, lineTotal, deliveryDate });
    }
  }
  return orders.filter((o) => o.orderNumber || o.lines.length);
}

/** Ser texten ut som en CSV/TSV med rubrikrad? */
export function looksDelimited(content) {
  const first = String(content).split(/\r?\n/).find((l) => l.trim());
  if (!first) return false;
  const sep = [';', '\t', ','].find((s) => first.split(s).length >= 3);
  if (!sep) return false;
  return first.split(sep).filter((c) => fieldFor(c.replace(/"/g, ''))).length >= 2;
}
