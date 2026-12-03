import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Eget, tomt datalager för testet (måste sättas innan local.js läses in)
process.env.LOCAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'prognos-dubblett-'));
const { localDb } = await import('../src/db/local.js');
const { createApiRouter, findDuplicate } = await import('../src/routes/api.js');

async function upload(base, file, extra = {}) {
  const fd = new FormData();
  fd.append('files', new Blob([fs.readFileSync(path.join(ROOT, 'samples', file))]), file);
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  const res = await fetch(`${base}/imports`, { method: 'POST', body: fd });
  return (await res.json()).results[0];
}

test('Samma prognosfil igen stoppas med varning tills användaren väljer att läsa in den', async () => {
  const app = express();
  app.use('/api', createApiRouter(localDb));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const first = await upload(base, 'Leveransplan_90017_Sjovik.pdf');
    assert.equal(first.saved, true);
    assert.equal(first.duplicate, null);
    assert.match(first.forecasts[0].totals.fileHash, /^[0-9a-f]{64}$/);

    const again = await upload(base, 'Leveransplan_90017_Sjovik.pdf');
    assert.equal(again.saved, false);
    assert.equal(again.duplicate.reason, 'file');
    assert.equal(again.duplicate.forecastId, first.forecasts[0].id);
    assert.equal(again.duplicate.fileName, 'Leveransplan_90017_Sjovik.pdf');
    assert.ok(again.duplicate.createdAt);
    assert.equal((await localDb.listForecasts()).length, 1, 'dubbletten ska inte sparas');

    // Torrkörning sparar aldrig, men talar om att filen redan finns
    const dry = await upload(base, 'Leveransplan_90017_Sjovik.pdf', { mode: 'dryrun' });
    assert.equal(dry.duplicate.reason, 'file');
    assert.equal((await localDb.listForecasts()).length, 1);

    // "Läs in igen"
    const forced = await upload(base, 'Leveransplan_90017_Sjovik.pdf', { duplicates: 'import' });
    assert.equal(forced.saved, true);
    assert.equal(forced.duplicate.reason, 'file');
    assert.equal((await localDb.listForecasts()).length, 2);

    // En fil som stoppas (här en order) känns också igen andra och tredje gången
    const stopped1 = await upload(base, 'Order_40-2186_Lindo.xml');
    assert.equal(stopped1.status, 'stopped');
    assert.equal(stopped1.duplicate, null);
    for (let i = 0; i < 2; i++) {
      const again2 = await upload(base, 'Order_40-2186_Lindo.xml');
      assert.equal(again2.status, 'stopped');
      assert.equal(again2.duplicate.reason, 'file');
      assert.equal(again2.duplicate.status, 'stopped');
      assert.equal(again2.duplicate.fileName, 'Order_40-2186_Lindo.xml');
    }
    assert.equal((await localDb.listImports()).filter((i) => i.fileName === 'Order_40-2186_Lindo.xml').length, 1, 'en stoppad dubblett loggas inte igen');

    // En annan prognosfil är ingen dubblett
    const other = await upload(base, 'Prognos_4711_20261113.xml');
    assert.equal(other.saved, true);
    assert.equal(other.duplicate, null);
  } finally {
    server.close();
  }
});

test('Dubblett: samma kund och prognosdatum, eller samma rader, även när filen skiljer sig', () => {
  const existing = [
    { id: 'a', customerKey: 'kund:1', forecastDate: '2026-11-13', fingerprint: 'fp1', fileName: 'a.xml', createdAt: '2026-12-01T08:00:00Z', totals: { fileHash: 'h1' } },
    { id: 'b', customerKey: 'kund:1', forecastDate: '2026-11-20', fingerprint: 'fp2', fileName: 'b.xml', createdAt: '2026-12-02T08:00:00Z', totals: { fileHash: 'h2' } },
  ];
  assert.equal(findDuplicate({ customerKey: 'kund:1', forecastDate: '2026-11-20', fingerprint: 'x' }, 'h9', existing).reason, 'date');
  assert.equal(findDuplicate({ customerKey: 'kund:1', forecastDate: '2026-11-20', fingerprint: 'x' }, 'h9', existing).forecastId, 'b');
  assert.equal(findDuplicate({ customerKey: 'kund:1', forecastDate: '2026-11-27', fingerprint: 'fp1' }, 'h9', existing).reason, 'content');
  assert.equal(findDuplicate({ customerKey: 'kund:2', forecastDate: '2026-11-20', fingerprint: 'fp1' }, 'h1', existing).reason, 'file');
  assert.equal(findDuplicate({ customerKey: 'kund:2', forecastDate: '2026-11-20', fingerprint: 'fp1' }, 'h9', existing), null);
  assert.equal(findDuplicate({ customerKey: 'kund:1', forecastDate: '2026-11-27', fingerprint: 'fp3' }, null, existing), null);
});
