import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Eget, tomt datalager för testet (måste sättas innan local.js läses in)
process.env.LOCAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'prognos-ordning-'));
const { localDb } = await import('../src/db/local.js');
const { createApiRouter } = await import('../src/routes/api.js');

async function upload(base, file) {
  const fd = new FormData();
  fd.append('files', new Blob([fs.readFileSync(path.join(ROOT, 'samples', file))]), file);
  return (await (await fetch(`${base}/imports`, { method: 'POST', body: fd })).json()).results[0];
}

// Jämförelsen som den nyaste prognosen får, utan id:n som skiljer mellan körningar
async function newestComparison(base) {
  const list = await (await fetch(`${base}/forecasts`)).json();
  const newest = await (await fetch(`${base}/forecasts/${list[0].id}`)).json();
  const f = newest.forecast ?? newest;
  const { previousId, ...comparison } = f.totals.comparison ?? {};
  return {
    forecastDate: f.forecastDate,
    previousDate: comparison.previousDate,
    status: f.status,
    warnings: f.warnings.map((w) => w.message).filter((m) => !/^Samma prognos/.test(m)).sort(),
    changes: comparison.changes,
    flags: f.lines.map((l) => `${l.sku} ${l.date} ${l.flags.join(',')}`),
  };
}

test('Prognoser kan läsas in i valfri ordning: den nyare jämförs alltid mot den äldre', async () => {
  const app = express();
  app.use('/api', createApiRouter(localDb));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    // Rätt ordning: äldst först
    await upload(base, 'Prognos_4711_20261113.xml');
    await upload(base, 'Prognos_4711_20261120.xml');
    const right = await newestComparison(base);
    assert.equal(right.previousDate, '2026-11-13');
    assert.ok(right.changes.length > 0);

    await localDb.reset();

    // Omvänd ordning: den nyare först, sedan den äldre
    const first = await upload(base, 'Prognos_4711_20261120.xml');
    assert.equal(first.forecasts[0].totals.comparison, undefined);
    const second = await upload(base, 'Prognos_4711_20261113.xml');
    assert.equal(second.saved, true);
    assert.deepEqual(second.recompared.map((x) => [x.forecastDate, x.previousDate]), [['2026-11-20', '2026-11-13']]);
    assert.deepEqual(await newestComparison(base), right);
  } finally {
    server.close();
  }
});
