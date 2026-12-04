import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// Eget, tomt datalager för testet (måste sättas innan local.js läses in)
process.env.LOCAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'prognos-kundkoppling-'));
const { localDb } = await import('../src/db/local.js');
const { createApiRouter } = await import('../src/routes/api.js');

// Prognos utan kundnamn, bara vårt leverantörsnummer hos kunden
const csv = (date, qty) => [
  'Leverantörsnummer;Prognosdatum;Artikelnummer;Benämning;Leveransdatum;Antal;Enhet',
  `100086;${date};A-100;Fläns;2027-02-01;${qty};ST`,
  `100086;${date};A-100;Fläns;2027-03-01;${qty};ST`,
  `100086;${date};B-200;Konsol;2027-02-15;${qty * 2};ST`,
].join('\n');

test('Kundkoppling under Inställningar sätts på befintliga prognoser och matchar nästa import', async () => {
  const app = express();
  app.use('/api', createApiRouter(localDb));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (p, opts = {}) => {
    const res = await fetch(`${base}${p}`, { ...opts, headers: opts.body ? { 'Content-Type': 'application/json' } : undefined });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const importCsv = async (name, date, qty) => (await call('/imports/text', { method: 'POST', body: JSON.stringify({ content: csv(date, qty), name, format: 'csv' }) })).body.results[0];
  try {
    const first = await importCsv('prognos_v49.csv', '2026-12-01', 100);
    assert.equal(first.saved, true);
    const f1 = first.forecasts[0];
    assert.equal(f1.customer ?? null, null);
    assert.equal(f1.customerKey, 'lev:100086');

    // Listan visar numret som okänt
    let links = (await call('/customer-links')).body;
    assert.equal(links.ready, true);
    const item = links.items.find((i) => i.key === 'lev:100086');
    assert.equal(item.unknown, 1);
    assert.equal(item.linked, null);
    assert.equal(item.value, '100086');

    // Felaktiga anrop
    assert.equal((await call('/customer-links', { method: 'PUT', body: JSON.stringify({ key: 'lev:100086', customer: ' ' }) })).status, 400);
    assert.equal((await call('/customer-links', { method: 'PUT', body: JSON.stringify({ key: 'x', customer: 'Y' }) })).status, 400);

    // Koppla numret till ett företag – den befintliga prognosen får kunden
    const saved = await call('/customer-links', { method: 'PUT', body: JSON.stringify({ key: 'lev:100086', customer: 'Sjövik Industri AB' }) });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.updated, 1);
    const after = await localDb.getForecast(f1.id);
    assert.equal(after.customer, 'Sjövik Industri AB');
    assert.ok(!after.warnings.some((w) => w.message.startsWith('Kund framgår inte')));

    links = (await call('/customer-links')).body;
    assert.equal(links.items.find((i) => i.key === 'lev:100086').linked, 'Sjövik Industri AB');
    assert.equal(links.items.find((i) => i.key === 'lev:100086').unknown, 0);

    // Nästa prognos med samma nummer matchas automatiskt
    const second = await importCsv('prognos_v50.csv', '2026-12-08', 150);
    assert.equal(second.forecasts[0].customer, 'Sjövik Industri AB');
    assert.ok(!second.forecasts[0].warnings.some((w) => w.message.startsWith('Kund framgår inte')));

    // Byter man namn på kopplingen ändras alla prognoser med numret
    const renamed = await call('/customer-links', { method: 'PUT', body: JSON.stringify({ key: 'lev:100086', customer: 'Sjövik AB' }) });
    assert.equal(renamed.body.updated, 2);

    // "Töm testdata" behåller kopplingarna
    await localDb.reset();
    assert.equal((await localDb.listCustomerLinks()).length, 1);

    // Ta bort koppling
    assert.equal((await call(`/customer-links/${encodeURIComponent('lev:100086')}`, { method: 'DELETE' })).status, 204);
    assert.equal((await localDb.listCustomerLinks()).length, 0);
  } finally {
    server.close();
  }
});

test('Kund vald på prognossidan sparas som kundkoppling', async () => {
  await localDb.reset();
  const app = express();
  app.use('/api', createApiRouter(localDb));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const imp = await (await fetch(`${base}/imports/text`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: csv('2026-12-01', 10).replaceAll('100086', '200123'), name: 'a.csv', format: 'csv' }) })).json();
    const id = imp.results[0].forecasts[0].id;
    const res = await fetch(`${base}/forecasts/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer: 'Bruksgjuteriet' }) });
    assert.equal((await res.json()).customer, 'Bruksgjuteriet');
    const links = await localDb.listCustomerLinks();
    assert.deepEqual(links.map((l) => [l.key, l.customer]), [['lev:200123', 'Bruksgjuteriet']]);
  } finally {
    server.close();
  }
});
