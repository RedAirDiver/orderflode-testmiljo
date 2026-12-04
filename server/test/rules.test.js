import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

process.env.LOCAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'prognos-granser-'));
const { localDb } = await import('../src/db/local.js');
const { createApiRouter } = await import('../src/routes/api.js');
const { changeLevel, validateRules, setForecastRules, DEFAULT_RULES } = await import('../src/parsers/forecast.js');

test('changeLevel följer gränserna och höjer ändringar nära i tiden', () => {
  const R = { ...DEFAULT_RULES, lowPct: 10, mediumPct: 25, highPct: 60, nearBump: true };
  assert.equal(changeLevel(9, false, R), null);
  assert.equal(changeLevel(-10, false, R), 'low');
  assert.equal(changeLevel(24, false, R), 'low');
  assert.equal(changeLevel(25, false, R), 'medium');
  assert.equal(changeLevel(-60, false, R), 'high');
  assert.equal(changeLevel(12, true, R), 'medium');
  assert.equal(changeLevel(70, true, R), 'high');
  assert.equal(changeLevel(12, true, { ...R, nearBump: false }), 'low');
  assert.equal(changeLevel(null, false, R), 'medium');
});

test('validateRules kräver ökande heltal', () => {
  assert.ok(validateRules({ lowPct: 10, mediumPct: 20, highPct: 30 }).rules);
  assert.match(validateRules({ lowPct: 30, mediumPct: 20, highPct: 40 }).error, /öka/);
  assert.match(validateRules({ lowPct: 1.5 }).error, /heltal/);
  assert.match(validateRules({ minAbsChange: -1 }).error, /heltal/);
});

const csv = (date, qty) => [
  'Kundnummer;Kund;Prognosdatum;Artikelnummer;Leveransdatum;Antal;Enhet',
  `888;Gränskund AB;${date};A-1;2027-09-01;${qty};ST`,
].join('\n');

test('Sparade gränser används vid nästa import', async () => {
  const app = express();
  app.use('/api', createApiRouter(localDb));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const json = async (p, opts = {}) => (await fetch(`${base}${p}`, { ...opts, headers: { 'Content-Type': 'application/json' } })).json();
  const imp = (name, date, qty) => json('/imports/text', { method: 'POST', body: JSON.stringify({ content: csv(date, qty), name, format: 'csv' }) }).then((r) => r.results[0]);
  try {
    assert.equal((await json('/settings/rules')).rules.lowPct, DEFAULT_RULES.lowPct);
    const bad = await fetch(`${base}/settings/rules`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lowPct: 50, mediumPct: 40, highPct: 60 }) });
    assert.equal(bad.status, 400);

    await imp('a.csv', '2026-10-01', 100);
    // +20 % långt fram: Låg med standardgränserna (15/30/50)
    const b = await imp('b.csv', '2026-11-01', 120);
    assert.deepEqual(b.forecasts[0].totals.comparison.changes.map((c) => c.level), ['low']);
    assert.ok(b.forecasts[0].warnings.some((w) => w.severity === 'low' && /nivå Låg/.test(w.message)));
    assert.equal(b.forecasts[0].status, 'parsed');

    // Snävare gränser: +20 % blir Hög
    const saved = await json('/settings/rules', { method: 'PUT', body: JSON.stringify({ lowPct: 5, mediumPct: 10, highPct: 20, minAbsChange: 1, nearBump: false }) });
    assert.equal(saved.rules.highPct, 20);
    assert.equal((await localDb.getSetting('rules')).highPct, 20);
    // Tredje prognosen ersätter den äldsta (bekräftad med OK)
    const cc = await json('/imports/text', { method: 'POST', body: JSON.stringify({ content: csv('2026-12-01', 144), name: 'c.csv', format: 'csv', replace: 'confirm' }) }).then((r) => r.results[0]);
    assert.equal(cc.saved, true);
    assert.deepEqual(cc.forecasts[0].totals.comparison.changes.map((x) => x.level), ['high']);
    assert.equal(cc.forecasts[0].status, 'deviation');
  } finally {
    setForecastRules(null);
    server.close();
  }
});
