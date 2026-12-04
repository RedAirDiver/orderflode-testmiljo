import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

process.env.LOCAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'prognos-tva-'));
const { localDb } = await import('../src/db/local.js');
const { createApiRouter, replacementPlan } = await import('../src/routes/api.js');

const csv = (date, qty) => [
  'Kundnummer;Kund;Prognosdatum;Artikelnummer;Leveransdatum;Antal;Enhet',
  `777;Testkund AB;${date};A-1;2027-06-01;${qty};ST`,
  `777;Testkund AB;${date};A-1;2027-07-01;${qty};ST`,
  `777;Testkund AB;${date};B-2;2027-06-15;${qty + 1};ST`,
].join('\n');

test('replacementPlan behåller de två senaste', () => {
  const h = [
    { id: 'a', forecastDate: '2026-10-01', createdAt: '1', fileName: 'a' },
    { id: 'b', forecastDate: '2026-11-01', createdAt: '2', fileName: 'b' },
  ];
  const p = replacementPlan({ forecastDate: '2026-12-01', fileName: 'c' }, h);
  assert.equal(p.outdated, false);
  assert.deepEqual(p.keep.map((x) => x.id), ['b']);
  assert.deepEqual(p.remove.map((x) => x.id), ['a']);
  assert.deepEqual(replacementPlan({ forecastDate: '2026-12-01' }, h.slice(0, 1)).remove, []);
  assert.equal(replacementPlan({ forecastDate: '2026-09-01' }, h).outdated, true);
  // Fler än två sedan tidigare: alla utom den senaste tas bort
  const p3 = replacementPlan({ forecastDate: '2026-12-01' }, [...h, { id: 'z', forecastDate: '2026-09-01', createdAt: '0' }]);
  assert.deepEqual(p3.remove.map((x) => x.id).sort(), ['a', 'z']);
});

test('Tredje prognosen för en kund väntar på OK och tar sedan bort den äldsta', async () => {
  const app = express();
  app.use('/api', createApiRouter(localDb));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const imp = async (name, date, qty, extra = {}) => (await (await fetch(`${base}/imports/text`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: csv(date, qty), name, format: 'csv', ...extra }),
  })).json()).results[0];
  try {
    const a = await imp('okt.csv', '2026-10-01', 10);
    const b = await imp('nov.csv', '2026-11-01', 20);
    assert.ok(a.saved && b.saved);
    assert.equal(b.replacement, null);

    // Tredje: sparas inte förrän användaren bekräftat
    const c = await imp('dec.csv', '2026-12-01', 30);
    assert.equal(c.saved, false);
    assert.equal(c.replacement.length, 1);
    assert.equal(c.replacement[0].customer, 'Testkund AB');
    assert.deepEqual(c.replacement[0].remove.map((x) => x.fileName), ['okt.csv']);
    assert.deepEqual(c.replacement[0].keep.map((x) => x.fileName), ['nov.csv']);
    assert.equal((await localDb.listForecasts()).length, 2);

    // Torrkörning visar planen men ändrar inget
    const dry = await imp('dec.csv', '2026-12-01', 30, { mode: 'dryrun' });
    assert.equal(dry.replacement[0].remove[0].fileName, 'okt.csv');
    assert.equal((await localDb.listForecasts()).length, 2);

    // OK: den nya sparas, den äldsta tas bort, jämförelsen görs mot november
    const ok = await imp('dec.csv', '2026-12-01', 30, { replace: 'confirm' });
    assert.equal(ok.saved, true);
    assert.deepEqual(ok.removed.map((x) => x.fileName), ['okt.csv']);
    const left = await localDb.listForecasts();
    assert.deepEqual(left.map((x) => x.fileName), ['dec.csv', 'nov.csv']);
    assert.equal(ok.forecasts[0].totals.comparison.previousFile, 'nov.csv');

    // En prognos som är äldre än de två aktuella läses inte in
    const old = await imp('sep.csv', '2026-09-01', 5, { replace: 'confirm' });
    assert.equal(old.saved, false);
    assert.equal(old.status, 'stopped');
    assert.match(old.message, /äldre än kundens två aktuella prognoser/);
    assert.equal((await localDb.listForecasts()).length, 2);
  } finally {
    server.close();
  }
});
