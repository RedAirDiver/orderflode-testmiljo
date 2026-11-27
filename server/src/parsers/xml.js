// XML-ordrar. Hanterar valfri struktur så länge elementnamnen liknar kända
// fält (OrderNumber, Kund, Artikelnummer, Antal ...). Varje nod som har ett
// ordernummer räknas som en order; noder med antal/artikel räknas som rader.
import { XMLParser } from 'fast-xml-parser';
import { fieldFor, HEADER_FIELDS, LINE_FIELDS } from './normalize.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseTagValue: false,
  trimValues: true,
  removeNSPrefix: true,
});

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (isObj(v) ? v['#text'] ?? null : v);

/** Mappar direkta barn i en nod till kända fält. */
function mapFields(node, allowed) {
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    const f = fieldFor(k, allowed);
    if (f && out[f] === undefined && !Array.isArray(v)) {
      const t = text(v);
      if (t !== null && !isObj(t)) out[f] = t;
    }
  }
  return out;
}

/** Hämtar nästlade värden, t.ex. <Customer><Name>..</Name></Customer>. */
function nestedHeader(node, out) {
  for (const [k, v] of Object.entries(node)) {
    if (!isObj(v)) continue;
    const f = fieldFor(k, HEADER_FIELDS);
    if (f === 'customer' && out.customer === undefined) {
      out.customer = text(v.Name ?? v.name ?? v.Namn ?? v.namn ?? v.CompanyName) ?? undefined;
      const no = v.Number ?? v.Id ?? v.ID ?? v.Kundnummer ?? v.CustomerNumber;
      if (no && out.customerNumber === undefined) out.customerNumber = text(no);
    }
  }
}

function collectLines(node, lines = []) {
  if (Array.isArray(node)) {
    node.forEach((n) => collectLines(n, lines));
  } else if (isObj(node)) {
    const fields = mapFields(node, LINE_FIELDS);
    if (fields.quantity !== undefined || (fields.sku !== undefined && Object.keys(fields).length >= 2)) {
      lines.push(fields);
    } else {
      Object.values(node).forEach((v) => collectLines(v, lines));
    }
  }
  return lines;
}

function collectOrders(node, orders = []) {
  if (Array.isArray(node)) {
    node.forEach((n) => collectOrders(n, orders));
  } else if (isObj(node)) {
    const head = mapFields(node, HEADER_FIELDS);
    if (head.orderNumber !== undefined) {
      nestedHeader(node, head);
      orders.push({ ...head, lines: collectLines(Object.fromEntries(Object.entries(node).filter(([, v]) => isObj(v) || Array.isArray(v)))) });
    } else {
      Object.values(node).forEach((v) => collectOrders(v, orders));
    }
  }
  return orders;
}

export function parseXml(content) {
  const doc = parser.parse(content);
  const orders = collectOrders(doc);
  if (orders.length) return orders;
  // Inget ordernummer hittades – returnera alla rader som en order för granskning.
  const lines = collectLines(doc);
  return lines.length ? [{ lines }] : [];
}
