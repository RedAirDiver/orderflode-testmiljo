import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFile, parseTextInput } from '../src/parsers/index.js';
import { compareWithPrevious, customerKey, forecastFingerprint } from '../src/parsers/forecast.js';
import { buildForecastSummary } from '../src/forecastSummary.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sample = (name) => parseFile({ fileName: name, buffer: fs.readFileSync(path.join(ROOT, 'samples', name)) });
const msgs = (f) => f.warnings.map((w) => w.message).join(' | ');

test('Monitor FORECAST401 (XML) tolkas som prognos', async () => {
  const r = await sample('Prognos_4711_20261113.xml');
  assert.equal(r.kind, 'forecast');
  assert.equal(r.status, 'done');
  const [f] = r.forecasts;
  assert.equal(f.customer, 'Ekdahls Maskin AB');
  assert.equal(f.customerNumber, '4711');
  assert.equal(f.supplierNumber, '20455');
  assert.equal(f.forecastDate, '2026-11-13');
  assert.equal(f.totals.articles, 4);
  assert.equal(f.totals.rows, 11);
  assert.equal(f.lines.find((l) => l.sku === 'EM-1002' && l.date === '2027-04-07').quantity, 232);
  assert.equal(customerKey(f), 'kund:4711');
});

test('Leveransplan (PDF): rader, artikelsummor och försenad rad', async () => {
  const [f] = (await sample('Leveransplan_90017_Sjovik.pdf')).forecasts;
  assert.equal(f.customer, 'Sjövik Hydraulik AB');
  assert.equal(f.customerNumber, '5150');
  assert.equal(f.supplierNumber, '3301');
  assert.equal(f.planNumber, '90017');
  assert.equal(f.forecastDate, '2026-11-24');
  assert.equal(f.totals.rows, 8);
  assert.equal(f.lines.find((l) => l.sku === 'SH-20015' && l.date === '2027-03-15').quantity, 1100);
  assert.equal(f.lines[0].ref?.startsWith('#'), true);
  assert.match(msgs(f), /Artikelsumma stämmer inte för SH-20019/);
  assert.doesNotMatch(msgs(f), /SH-20015/); // 1 300,00 stämmer
  assert.match(msgs(f), /före prognosdatum/);
  assert.equal(f.status, 'deviation');
});

test('Excel-export (lång tabell) med föregående antal och mottagare', async () => {
  const [f] = (await sample('Forecast_export_700123.xlsx')).forecasts;
  assert.equal(f.customer, null);
  assert.equal(f.supplierNumber, '700123');
  assert.equal(customerKey(f), 'lev:700123');
  assert.equal(f.forecastDate, '2026-11-22');
  assert.equal(f.sites.length, 2);
  assert.equal(f.totals.rows, 9);
  const l = f.lines.find((x) => x.sku === 'SH-20011' && x.date === '2027-01-15');
  assert.equal(l.prevQuantity, 60);
  assert.equal(l.quantity, 90);
  assert.ok(l.flags.includes('Ökad +30'));
  assert.equal(f.lines.find((x) => x.sku === 'XR-5501').unit, 'M');
  assert.equal(f.lines.find((x) => x.sku === 'XR-7710').unit, 'ST'); // EA → ST
  assert.match(msgs(f), /Kund framgår inte av filen/);
  assert.match(msgs(f), /Annan enhet än styck: M/);
});

test('Bred prognos: veckokolumner och årsskifte', async () => {
  const [f] = (await sample('Prognos_veckor_Bruksgjuteriet.xlsx')).forecasts;
  assert.equal(f.customer, 'Bruksgjuteriet AB');
  assert.equal(f.forecastDate, '2026-11-23');
  const bg = f.lines.filter((l) => l.sku === 'BG-300').map((l) => l.date);
  assert.deepEqual(bg, ['2026-11-30', '2026-12-07', '2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
  assert.ok(!f.lines.some((l) => l.sku === 'Summa'));
  assert.equal(f.totals.quantity, 355);
});

test('Jämförelse mot förra prognosen: ändring, ny och borttagen artikel', async () => {
  const [v1] = (await sample('Prognos_4711_20261113.xml')).forecasts;
  const [v2] = (await sample('Prognos_4711_20261120.xml')).forecasts;
  const cmp = compareWithPrevious(v2, { ...v1, fileName: 'v1' });
  assert.deepEqual(cmp.newSkus, ['EM-1004']);
  assert.deepEqual(cmp.goneSkus, ['EM-1003']);
  const dec = cmp.changes.find((c) => c.sku === 'EM-1001' && c.month === '2026-12');
  assert.equal(dec.diff, 100);
  assert.equal(dec.pct, 100);
  assert.ok(cmp.changes.some((c) => c.sku === 'SH-20011' && c.diff === -20));
  assert.ok(cmp.warnings.some((w) => w.severity === 'high')); // ändring inom två månader
  assert.ok(v2.lines.some((l) => l.flags.includes('Ny artikel')));
});

test('Jämförelse: redan levererade månader och månader bortom horisonten räknas inte som noll', () => {
  const line = (sku, date, quantity) => ({ sku, date, quantity, unit: 'ST', flags: [] });
  // Förra planen har leveranser i november. Den nya är daterad i november men
  // de raderna är redan levererade, så den börjar i december och slutar en vecka tidigare.
  const previous = { forecastDate: '2026-10-10', fileName: 'Leveransplan.pdf', lines: [
    line('A', '2026-11-04', 250), line('B', '2026-11-18', 116),
    line('A', '2026-12-09', 100), line('B', '2027-01-13', 116), line('A', '2027-02-10', 100),
  ] };
  const current = { forecastDate: '2026-11-10', lines: [
    line('A', '2026-12-09', 100), line('B', '2027-01-13', 116), line('A', '2027-02-03', 150),
  ] };
  const cmp = compareWithPrevious(current, previous);
  assert.ok(!cmp.changes.some((c) => c.month === '2026-11'), 'november ska inte jämföras');
  assert.deepEqual(cmp.changes.map((c) => [c.sku, c.month, c.was, c.now]), [['A', '2027-02', 100, 150]]);
  assert.ok(cmp.warnings.some((w) => /total volym \+16 %/.test(w.message)));
});

test('Samma prognos i olika format ger samma fingeravtryck', async () => {
  const xml = `<?xml version="1.0"?><FORECAST401><Forecast ForecastDate="2026-11-18"><Head><Buyer BuyerCode="1"><Name>A</Name></Buyer><Rows>
    <Part PartNumber="X1"><PartDescription>Test</PartDescription><Unit>ST</Unit><Row><DeliveryDate>2027-01-04</DeliveryDate><Quantity>10</Quantity></Row></Part>
  </Rows></Head></Forecast></FORECAST401>`;
  const text = 'Leveransplan 1 Leverantörsnummer Sida\n9 1/1\nUtskriftsdatum\n2026-11-18\nX1 Test\nPrognos\n2027-01-04 10,00 ST #1\n2027-01-04 0,00 ST #2\n';
  const a = (await parseTextInput({ content: xml })).forecasts[0];
  const b = (await parseTextInput({ content: text.replace('2027-01-04 0,00 ST #2\n', '') })).forecasts[0];
  assert.equal(forecastFingerprint(a.lines), forecastFingerprint(b.lines));
});

test('En order tolkas inte i importen utan stoppas', async () => {
  const r = await sample('Order_40-2186_Lindo.xml');
  assert.equal(r.status, 'stopped');
  assert.equal(r.orders.length, 0);
});

test('Sammanställning: senaste prognos per kund, per månad', async () => {
  const [v1] = (await sample('Prognos_4711_20261113.xml')).forecasts;
  const [v2] = (await sample('Prognos_4711_20261120.xml')).forecasts;
  const [pdf] = (await sample('Leveransplan_90017_Sjovik.pdf')).forecasts;
  const heads = [v2, v1, pdf].map((f, i) => ({ ...f, id: `f${i}`, customerKey: customerKey(f) }));
  const lines = Object.fromEntries(heads.map((h) => [h.id, h.lines.map((l) => ({ ...l, forecastId: h.id }))]));
  const s = await buildForecastSummary(heads, async (ids) => ids.flatMap((id) => lines[id]));
  assert.equal(s.totals.customers, 2);
  assert.equal(s.customers.find((c) => c.name === 'Ekdahls Maskin AB').forecastDate, '2026-11-20');
  const shared = s.articles.find((a) => a.sku === 'SH-20011');
  assert.equal(shared.customerCount, 2);
  assert.equal(shared.periods['2027-02'], 70);
  assert.ok(s.periods.includes('2027-01'));
  // Förra versionen följer med för jämförelse
  const ekdahl = s.customers.find((c) => c.name === 'Ekdahls Maskin AB');
  assert.equal(ekdahl.previous.id, 'f1');
  assert.ok(Object.keys(ekdahl.prevPeriods).length > 0);
  assert.ok(ekdahl.change && typeof ekdahl.change.prev === 'number' && ekdahl.change.prev > 0);
  assert.equal(s.customers.find((c) => c.name !== 'Ekdahls Maskin AB').previous, null);
  const sumPrev = Object.values(s.periodTotals).reduce((n, t) => n + t.prev, 0);
  assert.ok(sumPrev > 0);
  assert.equal(s.rules.monthChangePct, s.rules.lowPct);
  assert.equal(s.rules.highPct, 50);
});

// Riktiga kundfiler ligger bara lokalt (kundfiler/ är git-ignorerad) – hoppas över i CI.
const KUND = path.join(ROOT, 'kundfiler');
test('Riktiga kundfiler tolkas utan fel (endast lokalt)', { skip: !fs.existsSync(KUND) }, async () => {
  const files = fs.readdirSync(KUND).filter((f) => !f.startsWith('.'));
  for (const name of files) {
    const r = await parseFile({ fileName: name, buffer: fs.readFileSync(path.join(KUND, name)) });
    assert.equal(r.status, 'done', `${name}: ${r.message}`);
    assert.equal(r.kind, 'forecast', name);
    assert.ok(r.forecasts[0].lines.length > 0, name);
  }
});

test('Leveransplan: bara Prognos-avsnittet läses in, inte Order eller Senaste leveranserna', async () => {
  const { parseForecastText, finalizeForecast } = await import('../src/parsers/forecast.js');
  const text = [
    'Leveransplan 6545 Leverantörsnummer Sida',
    '901171 3/29',
    'Utskriftsdatum',
    '2026-01-28',
    'Ert momsreg.nr Vårt kundnr Vår referens',
    'SE556587918501 50817',
    '3128001316 Rubber cloth',
    'Order',
    '2026-02-24 8,00 ST 336394 10 3',
    'Prognos',
    '2026-04-14 8,00 ST #1044866',
    '2026-06-16 8,00 ST #1044867',
    '2026-08-18 8,00 ST #1044868',
    'Senaste',
    'leveranserna',
    'Ankomstdatum: 2025-09-23 8,00 ST 330973 10',
    'Ankomstdatum: 2025-10-07 8,00 ST 332261 10',
    'Artikelsummor',
    'Order 8,00 ST',
    'Prognos 24,00 ST',
    '3128061800 GASKET',
    'Order',
    '2026-02-10 5,00 ST 336400 10 1',
    'Senaste leveranserna',
    '2026-01-20 5,00 ST 335020 10',
    'Prognos',
    '2026-05-05 5,00 ST #1044900',
  ].join('\n');
  const [raw] = parseForecastText(text);
  const f = finalizeForecast(raw, { today: '2026-01-28' });
  assert.deepEqual(f.lines.map((l) => [l.sku, l.date, l.quantity, l.ref]), [
    ['3128001316', '2026-04-14', 8, '#1044866'],
    ['3128001316', '2026-06-16', 8, '#1044867'],
    ['3128001316', '2026-08-18', 8, '#1044868'],
    ['3128061800', '2026-05-05', 5, '#1044900'],
  ]);
  assert.ok(f.lines.every((l) => l.type === 'Prognos'));
  assert.equal(f.supplierNumber, '901171');
  assert.equal(f.customerNumber, '50817');
  // Prognossumman stämmer; ordersumman jämförs inte
  assert.ok(!f.warnings.some((w) => w.message.startsWith('Artikelsumma')));
  assert.ok(f.warnings.some((w) => w.severity === 'low' && /2 orderrader och 3 rader med redan gjorda leveranser/.test(w.message)));
});

test('Rader av ordertyp i kalkylblad hoppas över', async () => {
  const { finalizeForecast } = await import('../src/parsers/forecast.js');
  const f = finalizeForecast({ forecastDate: '2026-12-01', lines: [
    { sku: 'A', date: '2027-01-10', quantity: 5, unit: 'ST', type: 'Fast order' },
    { sku: 'A', date: '2027-02-10', quantity: 6, unit: 'ST', type: 'Prognos' },
    { sku: 'B', date: '2027-02-10', quantity: 7, unit: 'ST' },
  ] }, { today: '2026-12-01' });
  assert.deepEqual(f.lines.map((l) => [l.sku, l.quantity]), [['A', 6], ['B', 7]]);
  assert.ok(f.warnings.some((w) => /1 orderrad lästes inte in/.test(w.message)));
});
