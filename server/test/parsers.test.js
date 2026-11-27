import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFile, parseTextInput } from '../src/parsers/index.js';
import { parseNumber, parseDate } from '../src/parsers/normalize.js';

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

test('inklistrad XML tolkas', async () => {
  const r = await parseTextInput({ content: '<Order><Ordernummer>1</Ordernummer><Kund>Test AB</Kund><Rad><Artikelnr>A-100</Artikelnr><Antal>2</Antal><Pris>10</Pris></Rad></Order>' });
  assert.equal(r.format, 'xml');
  assert.equal(r.orders[0].customer, 'Test AB');
  assert.equal(r.orders[0].total, 20);
});

test('inklistrad fritext tolkas', async () => {
  const r = await parseTextInput({ content: 'Ordernummer: 55\nKund: Fri Text AB\nABC-1  Skruv M8  10 st  2,50\n' });
  assert.equal(r.format, 'text');
  assert.equal(r.orders[0].orderNumber, '55');
  assert.equal(r.orders[0].lines[0].unitPrice, 2.5);
});

test('inklistrad CSV känns igen', async () => {
  const r = await parseTextInput({ content: 'Ordernr;Kund;Artikelnr;Antal;Pris\n9;CSV AB;X-1;3;1,5\n' });
  assert.equal(r.format, 'csv');
  assert.equal(r.orders[0].total, 4.5);
});

test('exempelfiler tolkas', { skip: !hasSamples && 'kör npm run samples först' }, async (t) => {
  const cases = [
    ['Beställning 40-2191 Ståhlbergs.pdf', 'pdf', '40-2191', 6, 'deviation'],
    ['Avrop_december_Nordverk.xlsx', 'excel', '40-2193', 5, 'parsed'],
    ['Ordrar_Vanerns_Plat.csv', 'csv', '40-2189', 3, 'parsed'],
    ['Order_40-2186_Lindo.xml', 'xml', '40-2186', 3, 'parsed'],
    ['ORDERS_D96A_2611.edi', 'edifact', '40-2195', 3, 'parsed'],
    ['Order_40-2190_Bergsmek.txt', 'text', '40-2190', 3, 'deviation'],
  ];
  for (const [file, format, orderNumber, lines, status] of cases) {
    await t.test(file, async () => {
      const r = await load(file);
      assert.equal(r.format, format);
      assert.equal(r.orders[0].orderNumber, orderNumber);
      assert.equal(r.orders[0].lines.length, lines);
      assert.equal(r.orders[0].status, status);
    });
  }
  await t.test('.xls med två ordrar', async () => {
    const r = await load('Orderlista_Kvarnby.xls');
    assert.deepEqual(r.orders.map((o) => o.orderNumber), ['40-2188', '40-2194']);
  });
  await t.test('okänt format stoppas', async () => {
    const r = await load('Prislista_ritning_rev3.dwg');
    assert.equal(r.status, 'stopped');
    assert.equal(r.failedStep, 'format');
  });
});
