import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createApiRouter } from '../src/routes/api.js';

// Enkel test-db: bara det som /health och /reset använder
function fakeDb() {
  const db = { resets: 0, info: { provider: 'test', label: 'Test' } };
  db.ping = async () => {};
  db.reset = async () => { db.resets += 1; };
  return db;
}

async function withServer(db, fn) {
  const app = express();
  app.use('/api', createApiRouter(db));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  try {
    await fn(`http://127.0.0.1:${server.address().port}/api`);
  } finally {
    server.close();
  }
}

test('Återställning: health talar om om den är tillåten, reset svarar med förklaring', async () => {
  const before = process.env.ALLOW_RESET;
  const db = fakeDb();
  try {
    process.env.ALLOW_RESET = 'false';
    await withServer(db, async (base) => {
      assert.equal((await (await fetch(`${base}/health`)).json()).allowReset, false);
      const res = await fetch(`${base}/reset`, { method: 'POST' });
      assert.equal(res.status, 403);
      assert.match((await res.json()).error, /ALLOW_RESET=true/);
      assert.equal(db.resets, 0);
    });
    process.env.ALLOW_RESET = 'true';
    await withServer(db, async (base) => {
      assert.equal((await (await fetch(`${base}/health`)).json()).allowReset, true);
      const res = await fetch(`${base}/reset`, { method: 'POST' });
      assert.equal(res.status, 200);
      assert.equal(db.resets, 1);
    });
  } finally {
    if (before === undefined) delete process.env.ALLOW_RESET;
    else process.env.ALLOW_RESET = before;
  }
});

test('Health visar vilken version som körs', async () => {
  const app = express();
  const version = { server: { sha: 'abc1234', startedAt: '2026-12-03T08:00:00.000Z' }, client: { sha: 'abc1234', builtAt: '2026-12-03T07:59:00.000Z' } };
  app.use('/api', createApiRouter(fakeDb(), { version: () => version }));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  try {
    const health = await (await fetch(`http://127.0.0.1:${server.address().port}/api/health`)).json();
    assert.deepEqual(health.version, version);
  } finally {
    server.close();
  }
});

test('Byggnummer: från git, eller från BUILD_NUMBER och COMMIT_SHA när git saknas', async () => {
  const { buildInfo } = await import('../../scripts/version.mjs');
  const fromGit = buildInfo({});
  assert.ok(Number.isInteger(fromGit.build) && fromGit.build > 0);
  assert.match(fromGit.sha, /^[0-9a-f]{7,}$/);
  const fromEnv = buildInfo({ BUILD_NUMBER: '42', COMMIT_SHA: 'abcdef1234567' });
  assert.deepEqual(fromEnv, { build: 42, sha: 'abcdef1' });
  // Ogiltigt BUILD_NUMBER ignoreras, värdena är aldrig undefined
  const bad = buildInfo({ BUILD_NUMBER: 'x' });
  assert.notEqual(bad.build, undefined);
  assert.notEqual(bad.sha, undefined);
});
