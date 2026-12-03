import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NO_FORECAST, parseFile, parseTextInput } from '../src/parsers/index.js';
import { finalizeOrder, parseNumber, parseDate } from '../src/parsers/normalize.js';
import { parseXml } from '../src/parsers/xml.js';
import { parseText } from '../src/parsers/text.js';
import { parseSpreadsheet } from '../src/parsers/spreadsheet.js';
import { parseEdifact } from '../src/parsers/edifact.js';

const SAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../samples');
const load = (name) => parseFile({ fileName: name, buffer: fs.readFileSync(path.join(SAMPLES, name)) });
const hasSamples = fs.existsSync(path.join(SAMPLES, 'Order_40-2186_Lindo.xml'));

test('parseNumber hanterar svenska och engelska format', () => {
  assert.equal(parseNumber('1 234,50'), 1234.5);
  assert.equal(parseNumber('1,234.50'), 1234.5);
  assert.equal(parseNumber('89,50 kr'), 89.5);
  assert.equal(parseNumber('22 st'), 22);
  assert.equal(parseNumber(''), null);
});

test('parseDate normaliserar till ÅÅÅÅ-MM-DD', () => {
  assert.equal(parseDate('2026-11-24'), '2026-11-24');
  assert.equal(parseDate('24/11/2026'), '2026-11-24');
  assert.equal(parseDate('20261124'), '2026-11-24');
  assert.equal(parseDate(new Date(Date.UTC(2026, 10, 25))), '2026-11-25');
});

// Orderparsarna finns kvar för serverns orderstöd, men används inte i importen
const order = (raw) => finalizeOrder(raw);

test('orderparsarna: XML, fritext och CSV', () => {
  const x = order(parseXml('<Order><Ordernummer>1</Ordernummer><Kund>Test AB</Kund><Rad><Artikelnr>A-100</Artikelnr><Antal>2</Antal><Pris>10</Pris></Rad></Order>')[0]);
  assert.equal(x.customer, 'Test AB');
  assert.equal(x.total, 20);
  const t = order(parseText('Ordernummer: 55\nKund: Fri Text AB\nABC-1  Skruv M8  10 st  2,50\n')[0]);
  assert.equal(t.orderNumber, '55');
  assert.equal(t.lines[0].unitPrice, 2.5);
  const c = order(parseSpreadsheet('Ordernr;Kund;Artikelnr;Antal;Pris\n9;CSV AB;X-1;3;1,5\n', { type: 'string' })[0]);
  assert.equal(c.total, 4.5);
});

test('orderparsarna läser exempelfilernas ordrar', { skip: !hasSamples && 'kör npm run samples först' }, () => {
  const read = (n) => fs.readFileSync(path.join(SAMPLES, n));
  assert.equal(parseXml(read('Order_40-2186_Lindo.xml').toString('utf8'))[0].orderNumber, '40-2186');
  assert.equal(parseEdifact(read('ORDERS_D96A_2611.edi').toString('utf8'))[0].orderNumber, '40-2195');
  assert.deepEqual(parseSpreadsheet(read('Orderlista_Kvarnby.xls')).map((o) => o.orderNumber), ['40-2188', '40-2194']);
});

test('importen tolkar bara prognoser: orderfiler och andra filer stoppas', { skip: !hasSamples && 'kör npm run samples först' }, async (t) => {
  const cases = [
    ['Beställning 40-2191 Ståhlbergs.pdf', 'pdf', 'match'],
    ['Avrop_december_Nordverk.xlsx', 'excel', 'match'],
    ['Ordrar_Vanerns_Plat.csv', 'csv', 'match'],
    ['Order_40-2186_Lindo.xml', 'xml', 'match'],
    ['ORDERS_D96A_2611.edi', 'edifact', 'extract'],
    ['Order_40-2190_Bergsmek.txt', 'text', 'match'],
    ['Orderlista_Kvarnby.xls', 'excel', 'match'],
    ['Prislista_ritning_rev3.dwg', null, 'format'],
  ];
  for (const [file, format, step] of cases) {
    await t.test(file, async () => {
      const r = await load(file);
      assert.equal(r.kind, 'forecast');
      assert.equal(r.format, format);
      assert.equal(r.status, 'stopped');
      assert.equal(r.failedStep, step);
      assert.ok(r.message);
      assert.deepEqual(r.orders, []);
      assert.deepEqual(r.forecasts, []);
    });
  }
});

test('inklistrad text utan prognosrader stoppas med förklaring', async () => {
  const r = await parseTextInput({ content: 'Ordernummer: 55\nKund: Fri Text AB\nABC-1  Skruv M8  10 st  2,50\n' });
  assert.equal(r.status, 'stopped');
  assert.equal(r.message, NO_FORECAST);
});
