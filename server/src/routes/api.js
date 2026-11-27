import express from 'express';
import multer from 'multer';
import { parseFile, parseTextInput, FORMATS } from '../parsers/index.js';
import { STATUSES } from '../parsers/normalize.js';
import { buildStats } from '../stats.js';

const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 15);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 20 } });

// Multer läser filnamn som latin1 – gör om till UTF-8 så att å/ä/ö blir rätt.
const fixName = (name) => {
  const utf8 = Buffer.from(name, 'latin1').toString('utf8');
  return utf8.includes('�') ? name : utf8;
};

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function createApiRouter(db, { clientBuilt = () => false } = {}) {
  const r = express.Router();

  r.get('/health', wrap(async (_req, res) => {
    let connected = true;
    let error = null;
    try { await db.ping(); } catch (e) { connected = false; error = e.message; }
    res.json({ ok: connected, provider: db.info, error, clientBuilt: clientBuilt(), node: process.version, maxUploadMb: MAX_MB, formats: FORMATS });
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
    if (!req.files?.length) return res.status(400).json({ error: 'Inga filer skickades.' });

    const results = [];
    for (const file of req.files) {
      const fileName = fixName(file.originalname);
      const result = await parseFile({ fileName, buffer: file.buffer, forceFormat });
      results.push(await finish(result, { mode, customer }));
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
    const result = await parseTextInput({ content, name: name?.trim() || 'Inklistrad text', forceFormat: format });
    res.status(mode === 'dryrun' ? 200 : 201).json({ mode, results: [await finish(result, { mode, customer })] });
  }));

  /** Gemensamt efter tolkning: kundval, dubblettkontroll och sparande. */
  async function finish(result, { mode, customer }) {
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
    if (process.env.ALLOW_RESET !== 'true') return res.status(403).json({ error: 'Återställning är avstängd (ALLOW_RESET).' });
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
