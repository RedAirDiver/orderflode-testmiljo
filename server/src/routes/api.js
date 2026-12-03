import { createHash } from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { parseFile, parseTextInput, FORMATS } from '../parsers/index.js';
import { STATUSES } from '../parsers/normalize.js';
import { buildStats } from '../stats.js';
import { customerKey, forecastFingerprint, compareWithPrevious, statusFor } from '../parsers/forecast.js';
import { buildForecastSummary } from '../forecastSummary.js';

const KINDS = ['auto', 'order', 'forecast'];
const kindOf = (v) => (KINDS.includes(v) ? v : 'auto');

const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 15);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 20 } });

// Multer läser filnamn som latin1 – gör om till UTF-8 så att å/ä/ö blir rätt.
const fixName = (name) => {
  const utf8 = Buffer.from(name, 'latin1').toString('utf8');
  return utf8.includes('�') ? name : utf8;
};

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
// duplicates=import läser in filen även om den redan finns; annars stoppas dubbletter så att användaren får välja
const duplicatesOf = (v) => (v === 'import' ? 'import' : 'ask');

/**
 * Har samma prognos redan lästs in? I tur och ordning: samma fil (hash av
 * filinnehållet), samma kund med samma prognosdatum, eller samma kund med
 * exakt samma prognosrader (t.ex. samma prognos i ett annat format).
 * Ger den tidigaste träffen, eller null.
 */
export function findDuplicate(forecast, fileHash, existing) {
  const oldest = (list) => [...list].sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))[0];
  const asDup = (reason, x) => ({ reason, forecastId: x.id, fileName: x.fileName, customer: x.customer, forecastDate: x.forecastDate, createdAt: x.createdAt, status: x.status });
  const sameFile = fileHash ? existing.filter((x) => x.totals?.fileHash === fileHash) : [];
  if (sameFile.length) return asDup('file', oldest(sameFile));
  const sameDate = forecast.customerKey && forecast.forecastDate
    ? existing.filter((x) => x.customerKey === forecast.customerKey && x.forecastDate === forecast.forecastDate)
    : [];
  if (sameDate.length) return asDup('date', oldest(sameDate));
  const sameLines = forecast.customerKey && forecast.fingerprint
    ? existing.filter((x) => x.customerKey === forecast.customerKey && x.fingerprint === forecast.fingerprint)
    : [];
  if (sameLines.length) return asDup('content', oldest(sameLines));
  return null;
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function createApiRouter(db, { clientBuilt = () => false, version = () => null } = {}) {
  const r = express.Router();

  r.get('/health', wrap(async (_req, res) => {
    let connected = true;
    let error = null;
    try { await db.ping(); } catch (e) { connected = false; error = e.message; }
    res.json({ ok: connected, provider: db.info, error, clientBuilt: clientBuilt(), node: process.version, maxUploadMb: MAX_MB, formats: FORMATS, allowReset: process.env.ALLOW_RESET === 'true', version: version() });
  }));

  r.get('/stats', wrap(async (_req, res) => {
    const orders = await db.listOrders({ limit: 5000 });
    res.json(buildStats(orders));
  }));

  /**
   * POST /api/imports  (multipart, fält "files")
   * Fält: mode = review | dryrun, format = auto | pdf | excel | csv | xml | edifact | text,
   *       customer = valfri kund som sätts om filen saknar kund.
   */
  r.post('/imports', upload.array('files'), wrap(async (req, res) => {
    const mode = req.body.mode === 'dryrun' ? 'dryrun' : 'review';
    const forceFormat = req.body.format && req.body.format !== 'auto' ? req.body.format : null;
    const customer = req.body.customer?.trim() || null;
    const kind = kindOf(req.body.kind);
    const duplicates = duplicatesOf(req.body.duplicates);
    if (!req.files?.length) return res.status(400).json({ error: 'Inga filer skickades.' });

    const results = [];
    for (const file of req.files) {
      const fileName = fixName(file.originalname);
      const result = await parseFile({ fileName, buffer: file.buffer, forceFormat, kind });
      results.push(await finish(result, { mode, customer, duplicates, fileHash: sha256(file.buffer) }));
    }
    res.status(mode === 'dryrun' ? 200 : 201).json({ mode, results });
  }));

  /**
   * POST /api/imports/text  (JSON)
   * { content, name?, format?: auto|xml|edifact|csv|text, mode?, customer? }
   * Tolkar text som klistrats in i formuläret – XML, EDIFACT, CSV eller fritext.
   */
  r.post('/imports/text', express.json({ limit: `${MAX_MB}mb` }), wrap(async (req, res) => {
    const { content, name, format } = req.body ?? {};
    if (!content || !String(content).trim()) return res.status(400).json({ error: 'Ingen text att tolka.' });
    const mode = req.body.mode === 'dryrun' ? 'dryrun' : 'review';
    const customer = req.body.customer?.trim() || null;
    const result = await parseTextInput({ content, name: name?.trim() || 'Inklistrad text', forceFormat: format, kind: kindOf(req.body.kind) });
    const fileHash = sha256(String(content));
    res.status(mode === 'dryrun' ? 200 : 201).json({ mode, results: [await finish(result, { mode, customer, duplicates: duplicatesOf(req.body.duplicates), fileHash })] });
  }));

  /** Gemensamt efter tolkning: kundval, dubblettkontroll och sparande. */
  async function finish(result, { mode, customer, duplicates = 'ask', fileHash = null }) {
    if (result.kind === 'forecast') return finishForecasts(result, { mode, customer, duplicates, fileHash });
    if (customer) {
      for (const o of result.orders) {
        if (!o.customer) {
          o.customer = customer;
          o.warnings = o.warnings.filter((w) => w.message !== 'Kund kunde inte identifieras');
        }
      }
    }
    // Dubblettkontroll mot redan inlästa ordrar
    const existing = await db.existingOrderNumbers(result.orders.map((o) => o.orderNumber));
    for (const o of result.orders) {
      if (existing.has(o.orderNumber)) o.warnings.push({ severity: 'low', message: 'Möjlig dubblett av tidigare order' });
      o.status = o.warnings.length ? 'deviation' : 'parsed';
    }

    const saved = mode === 'dryrun' ? null : await db.saveImport(result, { saveOrders: true });
    result.orders.forEach((o, i) => { o.id = saved?.orderIds[i] ?? null; });
    return { ...result, importId: saved?.import.id ?? null, saved: Boolean(saved), rawPreview: undefined };
  }

  /** Prognoser: kund, dubblett och jämförelse mot kundens förra prognos. */
  async function finishForecasts(result, { mode, customer, duplicates, fileHash }) {
    const all = await db.listForecasts();
    let duplicate = null;
    for (const f of result.forecasts) {
      f.customerKey = customerKey(f) ?? (customer ? customerKey({ customer }) : null);
      const history = all.filter((x) => x.customerKey && x.customerKey === f.customerKey);
      // Kundnamn: från importvalet, annars från tidigare prognoser med samma nyckel
      const known = customer || (!f.customer ? history.find((x) => x.customer)?.customer : null);
      if (!f.customer && known) {
        f.customer = known;
        f.warnings = f.warnings.filter((w) => !w.message.startsWith('Kund framgår inte') && w.message !== 'Kund kunde inte identifieras');
      }
      f.fingerprint = forecastFingerprint(f.lines);
      duplicate ??= findDuplicate(f, fileHash, all);
      const same = history.find((x) => x.fingerprint === f.fingerprint);
      if (same) f.warnings.push({ severity: 'low', message: `Samma prognos finns redan inläst (${same.fileName}, ${same.source})` });

      // Förra prognosen: senaste med tidigare prognosdatum och annat innehåll
      const previous = history
        .filter((x) => x.fingerprint !== f.fingerprint && (!f.forecastDate || !x.forecastDate || x.forecastDate <= f.forecastDate))
        .sort((a, b) => (b.forecastDate ?? '').localeCompare(a.forecastDate ?? '') || b.createdAt.localeCompare(a.createdAt))[0];
      if (previous) {
        const prev = { ...previous, lines: await db.forecastLines([previous.id]) };
        const cmp = compareWithPrevious(f, prev);
        f.previousId = previous.id;
        f.totals = { ...f.totals, comparison: { previousId: previous.id, previousDate: previous.forecastDate, previousFile: previous.fileName, changes: cmp.changes.slice(0, 200), newSkus: cmp.newSkus, goneSkus: cmp.goneSkus } };
        f.warnings.push(...cmp.warnings);
      }
      f.status = statusFor(f.warnings);
      f.totals = { ...f.totals, fileHash };
    }
    // Redan inläst: spara inte förrän användaren valt att läsa in filen igen
    if (duplicate && mode !== 'dryrun' && duplicates !== 'import') {
      return { ...result, duplicate, importId: null, saved: false, rawPreview: undefined };
    }
    const saved = mode === 'dryrun' ? null : await db.saveImport(result, { saveOrders: true });
    result.forecasts.forEach((f, i) => { f.id = saved?.forecastIds[i] ?? null; });
    return { ...result, duplicate, importId: saved?.import.id ?? null, saved: Boolean(saved), rawPreview: undefined };
  }

  // ---- prognoser
  r.get('/forecasts', wrap(async (req, res) => {
    res.json(await db.listForecasts({ customerKey: req.query.customer || undefined }));
  }));

  r.get('/forecasts/summary', wrap(async (req, res) => {
    const heads = await db.listForecasts();
    res.json(await buildForecastSummary(heads, (ids) => db.forecastLines(ids), { group: req.query.group === 'week' ? 'week' : 'month' }));
  }));

  r.get('/forecasts/:id', wrap(async (req, res) => {
    const f = await db.getForecast(req.params.id);
    if (!f) return res.status(404).json({ error: 'Prognosen finns inte.' });
    res.json(f);
  }));

  r.patch('/forecasts/:id', express.json(), wrap(async (req, res) => {
    const allowed = ['status', 'customer'];
    const patch = Object.fromEntries(Object.entries(req.body ?? {}).filter(([k]) => allowed.includes(k)));
    if (patch.status && !['parsed', 'deviation', 'approved', 'replaced'].includes(patch.status)) return res.status(400).json({ error: `Okänd status: ${patch.status}` });
    if (patch.customer !== undefined) {
      patch.customer = String(patch.customer).trim() || null;
      const cur = await db.getForecast(req.params.id);
      if (!cur) return res.status(404).json({ error: 'Prognosen finns inte.' });
      if (patch.customer) {
        patch.warnings = cur.warnings.filter((w) => !w.message.startsWith('Kund framgår inte') && w.message !== 'Kund kunde inte identifieras');
        if (!patch.status && cur.status !== 'approved') patch.status = statusFor(patch.warnings);
      }
    }
    const f = await db.updateForecast(req.params.id, patch);
    if (!f) return res.status(404).json({ error: 'Prognosen finns inte.' });
    res.json(f);
  }));

  r.delete('/forecasts/:id', wrap(async (req, res) => {
    const ok = await db.deleteForecast(req.params.id);
    res.status(ok ? 204 : 404).end();
  }));

  r.get('/imports', wrap(async (req, res) => {
    res.json(await db.listImports({ limit: Number(req.query.limit) || 50 }));
  }));

  r.get('/orders', wrap(async (req, res) => {
    const { status, q } = req.query;
    res.json(await db.listOrders({ status: status || undefined, q: q || undefined, limit: Number(req.query.limit) || 1000 }));
  }));

  r.get('/orders/:id', wrap(async (req, res) => {
    const order = await db.getOrder(req.params.id);
    if (!order) return res.status(404).json({ error: 'Ordern finns inte.' });
    res.json(order);
  }));

  // Spara en order från en torrkörning ("Skapa order")
  r.post('/orders', express.json({ limit: '2mb' }), wrap(async (req, res) => {
    const o = req.body;
    if (!o || !Array.isArray(o.lines)) return res.status(400).json({ error: 'Ogiltig order.' });
    const order = await db.createOrder({ ...o, id: undefined, status: STATUSES.includes(o.status) ? o.status : 'parsed' });
    res.status(201).json(order);
  }));

  r.patch('/orders/:id', express.json(), wrap(async (req, res) => {
    const allowed = ['status', 'customer', 'orderNumber', 'deliveryDate', 'reference', 'warnings'];
    const patch = Object.fromEntries(Object.entries(req.body ?? {}).filter(([k]) => allowed.includes(k)));
    if (patch.status && !STATUSES.includes(patch.status)) return res.status(400).json({ error: `Okänd status: ${patch.status}` });
    const order = await db.updateOrder(req.params.id, patch);
    if (!order) return res.status(404).json({ error: 'Ordern finns inte.' });
    res.json(order);
  }));

  r.delete('/orders/:id', wrap(async (req, res) => {
    const ok = await db.deleteOrder(req.params.id);
    res.status(ok ? 204 : 404).end();
  }));

  // Töm testdata (endast när ALLOW_RESET=true)
  r.post('/reset', wrap(async (_req, res) => {
    if (process.env.ALLOW_RESET !== 'true') return res.status(403).json({ error: 'Återställning är avstängd. Sätt miljövariabeln ALLOW_RESET=true på servern och starta om appen.' });
    await db.reset();
    res.json({ ok: true });
  }));

  r.use((err, _req, res, _next) => {
    const status = err instanceof multer.MulterError ? 413 : 500;
    console.error(err);
    res.status(status).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `Filen är större än ${MAX_MB} MB.` : err.message });
  });

  return r;
}
