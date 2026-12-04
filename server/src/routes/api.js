import { createHash } from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { parseFile, parseTextInput, FORMATS } from '../parsers/index.js';
import { STATUSES } from '../parsers/normalize.js';
import { buildStats } from '../stats.js';
import { customerKey, forecastFingerprint, compareWithPrevious, statusFor, DEFAULT_RULES, FORECAST_RULES, setForecastRules, validateRules } from '../parsers/forecast.js';
import { buildForecastSummary } from '../forecastSummary.js';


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
// replace=confirm: användaren har bekräftat att kundens äldsta prognos tas bort
const replaceOf = (v) => (v === 'confirm' ? 'confirm' : 'ask');
/** Så många prognoser sparas per kund: den nya och den förra. */
export const KEEP_PER_CUSTOMER = 2;
const newestFirst = (a, b) => (b.forecastDate ?? '').localeCompare(a.forecastDate ?? '') || (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
const brief = (x) => ({ id: x.id ?? null, fileName: x.fileName, forecastDate: x.forecastDate, createdAt: x.createdAt ?? null, rows: x.totals?.rows ?? x.lines?.length ?? null, status: x.status });

/**
 * Bara kundens två senaste prognoser sparas. Ger vilka befintliga prognoser
 * som tas bort när den nya läses in, och om den nya är äldre än de som finns.
 */
/** Förra prognosen: kundens senaste med tidigare (eller samma) prognosdatum och annat innehåll. */
export function previousOf(f, history) {
  return history
    .filter((x) => x.id !== f.id && x.customerKey === f.customerKey && x.fingerprint !== f.fingerprint && (!f.forecastDate || !x.forecastDate || x.forecastDate <= f.forecastDate))
    .sort((a, b) => (b.forecastDate ?? '').localeCompare(a.forecastDate ?? '') || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0] ?? null;
}

// Varningar och radflaggor som jämförelsen mot förra prognosen ger
const COMPARISON_WARNING = /^\d+ artikel\/månader ändrade mot förra prognosen|^\d+ artiklar finns inte längre med|^\d+ nya artiklar:|^Mot prognos /;
const COMPARISON_FLAG = /^Månad |^Ny artikel$/;

export function replacementPlan(forecast, history, keep = KEEP_PER_CUSTOMER) {
  const NEW = Symbol('ny');
  const all = [...history, { ...forecast, createdAt: '9999', [NEW]: true }].sort(newestFirst);
  const kept = all.slice(0, keep);
  const outdated = !kept.some((x) => x[NEW]);
  const remove = outdated ? [] : all.slice(keep).filter((x) => !x[NEW]);
  return { outdated, keep: kept.filter((x) => !x[NEW]).map(brief), remove: remove.map(brief) };
}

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

/** Samma fil i importloggen, även filer som stoppades och aldrig blev prognoser. */
export function findImportDuplicate(fileHash, imports) {
  const same = fileHash ? imports.filter((i) => i.steps?.fileHash === fileHash) : [];
  const first = [...same].sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))[0];
  return first ? { reason: 'file', forecastId: null, fileName: first.fileName, customer: null, forecastDate: null, createdAt: first.createdAt, status: first.status } : null;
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
   *       customer = valfri kund som sätts om filen saknar kund,
   *       duplicates = ask | import (läs in även om filen redan finns),
   *       replace = ask | confirm (ta bort kundens äldsta prognos; bara två sparas per kund).
   * Varje fil tolkas som prognos. Ordrar tolkas inte i importen.
   */
  r.post('/imports', upload.array('files'), wrap(async (req, res) => {
    const mode = req.body.mode === 'dryrun' ? 'dryrun' : 'review';
    const forceFormat = req.body.format && req.body.format !== 'auto' ? req.body.format : null;
    const customer = req.body.customer?.trim() || null;
    const duplicates = duplicatesOf(req.body.duplicates);
    const replace = replaceOf(req.body.replace);
    if (!req.files?.length) return res.status(400).json({ error: 'Inga filer skickades.' });
    await loadRules();

    const results = [];
    for (const file of req.files) {
      const fileName = fixName(file.originalname);
      const result = await parseFile({ fileName, buffer: file.buffer, forceFormat });
      results.push(await finish(result, { mode, customer, duplicates, replace, fileHash: sha256(file.buffer) }));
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
    await loadRules();
    const result = await parseTextInput({ content, name: name?.trim() || 'Inklistrad text', forceFormat: format });
    const fileHash = sha256(String(content));
    res.status(mode === 'dryrun' ? 200 : 201).json({ mode, results: [await finish(result, { mode, customer, duplicates: duplicatesOf(req.body.duplicates), replace: replaceOf(req.body.replace), fileHash })] });
  }));

  /** Efter tolkning: kundval, dubblettkontroll, jämförelse och sparande. */
  const finish = (result, opts) => finishForecasts(result, opts);

  /** Läser avvikelsegränserna från Inställningar (standard om inget sparats). */
  async function loadRules() {
    try { return { rules: setForecastRules(await db.getSetting('rules')), ready: true }; } catch (e) {
      if (!e.missingTable) throw e;
      return { rules: setForecastRules(null), ready: false, message: e.message };
    }
  }

  // ---- avvikelsegränser
  r.get('/settings/rules', wrap(async (_req, res) => {
    const { rules, ready, message } = await loadRules();
    res.json({ rules: { ...rules }, defaults: DEFAULT_RULES, ready, message: message ?? null });
  }));

  r.put('/settings/rules', express.json(), wrap(async (req, res) => {
    const { rules, error } = validateRules(req.body ?? {});
    if (error) return res.status(400).json({ error });
    try { await db.saveSetting('rules', rules); } catch (e) {
      if (e.missingTable) return res.status(409).json({ error: e.message });
      throw e;
    }
    res.json({ rules: { ...setForecastRules(rules) }, defaults: DEFAULT_RULES, ready: true, message: null });
  }));

  /** Kundkopplingar som karta nyckel → kund. Tom om tabellen saknas. */
  async function linkMap() {
    try { return new Map((await db.listCustomerLinks()).map((l) => [l.key, l.customer])); } catch (e) {
      if (e.missingTable) return new Map();
      throw e;
    }
  }

  /** Prognoser: kund, dubblett och jämförelse mot kundens förra prognos. */
  async function finishForecasts(result, { mode, customer, duplicates = 'ask', replace = 'ask', fileHash = null }) {
    const [all, imports, links] = await Promise.all([db.listForecasts(), db.listImports({ limit: 1000 }), linkMap()]);
    let duplicate = null;
    result.fileHash = fileHash;
    const plans = [];
    for (const f of result.forecasts) {
      f.customerKey = customerKey(f) ?? (customer ? customerKey({ customer }) : null);
      const history = all.filter((x) => x.customerKey && x.customerKey === f.customerKey);
      // Kundnamn: från importvalet, annars kundkopplingen under Inställningar
      // (gäller även om filen har ett eget namn), annars tidigare prognoser med samma nyckel
      const linked = f.customerKey ? links.get(f.customerKey) : null;
      const known = customer || linked || (!f.customer ? history.find((x) => x.customer)?.customer : null);
      if (known && (!f.customer || linked)) {
        f.customer = known;
        f.warnings = f.warnings.filter((w) => !w.message.startsWith('Kund framgår inte') && w.message !== 'Kund kunde inte identifieras');
      }
      f.fingerprint = forecastFingerprint(f.lines);
      duplicate ??= findDuplicate(f, fileHash, all);
      const same = history.find((x) => x.fingerprint === f.fingerprint);
      if (same) f.warnings.push({ severity: 'low', message: `Samma prognos finns redan inläst (${same.fileName}, ${same.source})` });

      // Förra prognosen: senaste med tidigare prognosdatum och annat innehåll
      const previous = previousOf(f, history);
      if (previous) {
        const prev = { ...previous, lines: await db.forecastLines([previous.id]) };
        const cmp = compareWithPrevious(f, prev);
        f.previousId = previous.id;
        f.totals = { ...f.totals, comparison: { previousId: previous.id, previousDate: previous.forecastDate, previousFile: previous.fileName, changes: cmp.changes.slice(0, 200), newSkus: cmp.newSkus, goneSkus: cmp.goneSkus } };
        f.warnings.push(...cmp.warnings);
      }
      f.status = statusFor(f.warnings);
      f.totals = { ...f.totals, fileHash };
      if (f.customerKey) {
        const plan = replacementPlan(f, history);
        if (plan.outdated || plan.remove.length) plans.push({ customer: f.customer, customerKey: f.customerKey, forecast: brief({ ...f, id: null }), ...plan });
      }
    }
    duplicate ??= findImportDuplicate(fileHash, imports);
    const replacement = plans.length ? plans : null;
    // Redan inläst: spara inte förrän användaren valt att läsa in filen igen.
    // En stoppad fil loggas inte heller en gång till.
    if (duplicate && mode !== 'dryrun' && duplicates !== 'import') {
      return { ...result, duplicate, replacement, importId: null, saved: false, rawPreview: undefined };
    }
    // Äldre än kundens två aktuella prognoser: sparas inte
    const outdated = plans.filter((p) => p.outdated);
    if (outdated.length && mode !== 'dryrun') {
      const k = outdated[0].keep;
      return {
        ...result, duplicate, replacement, importId: null, saved: false, rawPreview: undefined, status: 'stopped', failedStep: 'validate',
        message: `Prognosen är äldre än kundens två aktuella prognoser (${k.map((x) => x.forecastDate ?? x.fileName).join(' och ')}) och lästes inte in.`,
      };
    }
    // Kundens äldsta prognos tas bort: vänta tills användaren bekräftat
    if (replacement && mode !== 'dryrun' && replace !== 'confirm') {
      return { ...result, duplicate, replacement, importId: null, saved: false, rawPreview: undefined };
    }
    const saved = mode === 'dryrun' ? null : await db.saveImport(result, { saveOrders: true });
    result.forecasts.forEach((f, i) => { f.id = saved?.forecastIds[i] ?? null; });
    const removed = [];
    if (saved && replacement) {
      for (const p of replacement) for (const x of p.remove) if (x.id && await db.deleteForecast(x.id)) removed.push(x);
    }
    // Filerna kan läsas in i valfri ordning: en nyare prognos för samma kund
    // jämförs om mot den här om den här nu är dess förra version.
    const recompared = saved ? await recompareNewer(result.forecasts) : [];
    return { ...result, duplicate, replacement, removed, recompared, importId: saved?.import.id ?? null, saved: Boolean(saved), rawPreview: undefined };
  }

  /** Jämför kundens nyare prognoser om när en äldre prognos lästs in efter dem. */
  async function recompareNewer(forecasts) {
    const done = [];
    const keys = new Set(forecasts.filter((f) => f.customerKey && f.forecastDate).map((f) => f.customerKey));
    for (const key of keys) {
      const own = await db.listForecasts({ customerKey: key });
      const added = forecasts.filter((f) => f.customerKey === key);
      const oldestAdded = added.map((f) => f.forecastDate).sort()[0];
      for (const target of own.filter((x) => x.forecastDate && x.forecastDate > oldestAdded && !added.some((f) => f.id === x.id))) {
        const previous = previousOf(target, own);
        if (!previous || previous.id === target.previousId) continue;
        await refreshComparison(target, previous);
        done.push({ id: target.id, fileName: target.fileName, forecastDate: target.forecastDate, previousDate: previous.forecastDate });
      }
    }
    return done;
  }

  /** Räknar om jämförelsen för en sparad prognos mot en annan förra version. */
  async function refreshComparison(target, previous) {
    const lines = (await db.forecastLines([target.id])).map((l) => ({ ...l, flags: (l.flags ?? []).filter((x) => !COMPARISON_FLAG.test(x)) }));
    const before = new Map((await db.forecastLines([target.id])).map((l) => [l.id, JSON.stringify(l.flags ?? [])]));
    const cur = { ...target, lines };
    const prev = { ...previous, lines: await db.forecastLines([previous.id]) };
    const cmp = compareWithPrevious(cur, prev);
    const warnings = [...(target.warnings ?? []).filter((w) => !COMPARISON_WARNING.test(w.message)), ...cmp.warnings];
    const { comparison, ...totals } = target.totals ?? {};
    await db.updateForecast(target.id, {
      warnings,
      previousId: previous.id,
      totals: { ...totals, comparison: { previousId: previous.id, previousDate: previous.forecastDate, previousFile: previous.fileName, changes: cmp.changes.slice(0, 200), newSkus: cmp.newSkus, goneSkus: cmp.goneSkus } },
      // En godkänd prognos förblir godkänd
      ...(target.status === 'approved' ? {} : { status: statusFor(warnings) }),
    });
    const changed = lines.filter((l) => before.get(l.id) !== JSON.stringify(l.flags)).map((l) => ({ id: l.id, flags: l.flags }));
    if (changed.length) await db.updateForecastLineFlags(target.id, changed);
  }

  // ---- prognoser
  r.get('/forecasts', wrap(async (req, res) => {
    res.json(await db.listForecasts({ customerKey: req.query.customer || undefined }));
  }));

  r.get('/forecasts/summary', wrap(async (req, res) => {
    await loadRules();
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
    // Kund vald på prognosen: spara som kundkoppling så att nästa prognos matchas automatiskt
    if (patch.customer && f.customerKey) {
      try { await db.saveCustomerLink(f.customerKey, patch.customer); } catch (e) { if (!e.missingTable) throw e; }
      await applyCustomer(f.customerKey, patch.customer);
    }
    res.json(f);
  }));

  /** Sätter kundnamnet på alla prognoser med nyckeln. Ger antalet ändrade. */
  async function applyCustomer(key, customer) {
    let changed = 0;
    for (const x of await db.listForecasts({ customerKey: key })) {
      if (x.customer === customer) continue;
      const warnings = x.warnings.filter((w) => !w.message.startsWith('Kund framgår inte') && w.message !== 'Kund kunde inte identifieras');
      const status = x.status === 'approved' || x.status === 'replaced' ? x.status : statusFor(warnings);
      await db.updateForecast(x.id, { customer, warnings, status });
      changed++;
    }
    return changed;
  }

  /** Visningsnamn för en kundnyckel. */
  const keyLabel = (key) => {
    const [kind, ...rest] = key.split(':');
    const v = rest.join(':');
    return kind === 'kund' ? { kind: 'Kundnummer', value: v } : kind === 'lev' ? { kind: 'Vårt lev.nr hos kunden', value: v } : { kind: 'Namn i filen', value: v };
  };

  // ---- kundkopplingar
  // Alla kundnycklar som finns i prognoserna eller som har en koppling
  r.get('/customer-links', wrap(async (req, res) => {
    let links = []; let ready = true; let message = null;
    try { links = await db.listCustomerLinks(); } catch (e) {
      if (!e.missingTable) throw e;
      ready = false; message = e.message;
    }
    const byKey = new Map(links.map((l) => [l.key, { key: l.key, linked: l.customer, updatedAt: l.updatedAt, forecasts: 0, unknown: 0, names: new Set(), latest: null }]));
    for (const f of await db.listForecasts()) {
      if (!f.customerKey) continue;
      let e = byKey.get(f.customerKey);
      if (!e) byKey.set(f.customerKey, e = { key: f.customerKey, linked: null, updatedAt: null, forecasts: 0, unknown: 0, names: new Set(), latest: null });
      e.forecasts++;
      if (f.customer) e.names.add(f.customer); else e.unknown++;
      if (!e.latest || (f.createdAt ?? '') > (e.latest.createdAt ?? '')) e.latest = { id: f.id, fileName: f.fileName, forecastDate: f.forecastDate, createdAt: f.createdAt };
    }
    const items = [...byKey.values()].map((e) => ({ ...e, ...keyLabel(e.key), names: [...e.names] }))
      .sort((a, b) => (b.unknown > 0) - (a.unknown > 0) || (a.linked ?? a.names[0] ?? '~').localeCompare(b.linked ?? b.names[0] ?? '~', 'sv'));
    res.json({ ready, message, items });
  }));

  // Spara koppling och sätt kunden på alla befintliga prognoser med nyckeln
  r.put('/customer-links', express.json(), wrap(async (req, res) => {
    const key = String(req.body?.key ?? '').trim();
    const customer = String(req.body?.customer ?? '').trim();
    if (!/^(kund|lev|namn):./.test(key)) return res.status(400).json({ error: 'Ogiltig kundnyckel.' });
    if (!customer) return res.status(400).json({ error: 'Ange kundens namn.' });
    // Saknas tabellen sätts kunden ändå på prognoserna; nästa import hittar
    // då namnet via tidigare prognoser med samma nummer.
    let stored = true;
    try { await db.saveCustomerLink(key, customer); } catch (e) {
      if (!e.missingTable) throw e;
      stored = false;
    }
    res.json({ key, customer, stored, updated: await applyCustomer(key, customer) });
  }));

  // Ta bort koppling. Prognoserna behåller sitt kundnamn.
  r.delete('/customer-links/:key', wrap(async (req, res) => {
    try { res.status((await db.deleteCustomerLink(req.params.key)) ? 204 : 404).end(); } catch (e) {
      if (e.missingTable) return res.status(409).json({ error: e.message });
      throw e;
    }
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
