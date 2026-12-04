// Lokal JSON-lagring. Används när Supabase inte är konfigurerat – praktiskt
// för att köra testmiljön direkt på datorn utan några konton.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DATA_DIR = process.env.LOCAL_DATA_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data');
const FILE = path.join(DATA_DIR, 'db.json');

let cache = null;
let writing = Promise.resolve();

async function load() {
  if (cache) return cache;
  try {
    cache = JSON.parse(await fs.readFile(FILE, 'utf8'));
  } catch {
    cache = { imports: [], orders: [], lines: [] };
  }
  cache.forecasts ??= [];
  cache.forecastLines ??= [];
  cache.customerLinks ??= [];
  cache.settings ??= {};
  return cache;
}

function persist() {
  writing = writing.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${FILE}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(cache, null, 2));
    await fs.rename(tmp, FILE);
  });
  return writing;
}

const now = () => new Date().toISOString();
const withLineCount = (db) => (o) => ({ ...o, lineCount: db.lines.filter((l) => l.orderId === o.id).length });

const FC_HEAD = ['customerKey', 'customer', 'customerNumber', 'supplierNumber', 'planNumber', 'forecastDate', 'status', 'warnings', 'totals', 'sites', 'fingerprint', 'previousId', 'source', 'fileName'];

function insertForecast(db, f, importId) {
  const row = { id: randomUUID(), importId, createdAt: now() };
  for (const k of FC_HEAD) row[k] = f[k] ?? null;
  db.forecasts.push(row);
  for (const l of f.lines ?? []) {
    const { change, ...line } = l;
    db.forecastLines.push({ ...line, id: randomUUID(), forecastId: row.id });
  }
  return row;
}

function insertOrder(db, order, importId) {
  const { lines = [], ...head } = order;
  const row = { ...head, id: randomUUID(), importId, createdAt: now(), updatedAt: now() };
  db.orders.push(row);
  for (const l of lines) db.lines.push({ ...l, id: randomUUID(), orderId: row.id });
  return row;
}

export const localDb = {
  info: { provider: 'local', label: 'Lokal JSON-fil', location: FILE },

  async ping() {
    await load();
    return true;
  },

  async saveImport(result, { saveOrders = true } = {}) {
    const db = await load();
    const imp = {
      id: randomUUID(),
      fileName: result.fileName,
      format: result.format,
      fileSize: result.size,
      status: result.status,
      failedStep: result.failedStep,
      message: result.message,
      steps: { ...result.steps, ...(result.fileHash ? { fileHash: result.fileHash } : {}) },
      kind: result.kind ?? 'forecast',
      forecastCount: result.forecasts?.length ?? 0,
      orderCount: result.orders.length,
      lineCount: [...result.orders, ...(result.forecasts ?? [])].reduce((n, o) => n + o.lines.length, 0),
      warningCount: [...result.orders, ...(result.forecasts ?? [])].reduce((n, o) => n + o.warnings.length, 0),
      rawPreview: result.rawPreview,
      createdAt: now(),
    };
    db.imports.push(imp);
    const orders = saveOrders ? result.orders.map((o) => insertOrder(db, o, imp.id)) : [];
    const forecasts = saveOrders ? (result.forecasts ?? []).map((f) => insertForecast(db, f, imp.id)) : [];
    await persist();
    return { import: imp, orderIds: orders.map((o) => o.id), forecastIds: forecasts.map((f) => f.id) };
  },

  async listImports({ limit = 50 } = {}) {
    const db = await load();
    return [...db.imports].reverse().slice(0, limit).map(({ rawPreview, ...i }) => i);
  },

  async listOrders({ status, q, limit = 1000 } = {}) {
    const db = await load();
    const needle = q?.toLowerCase();
    return db.orders
      .filter((o) => !status || o.status === status)
      .filter((o) => !needle || [o.orderNumber, o.customer, o.fileName, o.reference].some((v) => v?.toLowerCase().includes(needle))
        || db.lines.some((l) => l.orderId === o.id && l.sku?.toLowerCase().includes(needle)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map(withLineCount(db));
  },

  async getOrder(id) {
    const db = await load();
    const order = db.orders.find((o) => o.id === id);
    if (!order) return null;
    const lines = db.lines.filter((l) => l.orderId === id).sort((a, b) => a.lineNo - b.lineNo);
    return { ...order, lineCount: lines.length, lines };
  },

  async createOrder(order) {
    const db = await load();
    const row = insertOrder(db, order, null);
    await persist();
    return this.getOrder(row.id);
  },

  async updateOrder(id, patch) {
    const db = await load();
    const order = db.orders.find((o) => o.id === id);
    if (!order) return null;
    Object.assign(order, patch, { updatedAt: now() });
    await persist();
    return this.getOrder(id);
  },

  async deleteOrder(id) {
    const db = await load();
    const before = db.orders.length;
    db.orders = db.orders.filter((o) => o.id !== id);
    db.lines = db.lines.filter((l) => l.orderId !== id);
    await persist();
    return db.orders.length < before;
  },

  async existingOrderNumbers(numbers) {
    const db = await load();
    const wanted = new Set(numbers.filter(Boolean));
    return new Set(db.orders.filter((o) => wanted.has(o.orderNumber)).map((o) => o.orderNumber));
  },

  // ---- prognoser
  async listForecasts({ customerKey } = {}) {
    const db = await load();
    return db.forecasts
      .filter((f) => !customerKey || f.customerKey === customerKey)
      .sort((a, b) => (b.forecastDate ?? '').localeCompare(a.forecastDate ?? '') || b.createdAt.localeCompare(a.createdAt));
  },

  async forecastLines(ids) {
    const db = await load();
    const want = new Set(ids);
    return db.forecastLines.filter((l) => want.has(l.forecastId)).sort((a, b) => a.lineNo - b.lineNo);
  },

  async getForecast(id) {
    const db = await load();
    const f = db.forecasts.find((x) => x.id === id);
    return f ? { ...f, lines: await this.forecastLines([id]) } : null;
  },

  async updateForecast(id, patch) {
    const db = await load();
    const f = db.forecasts.find((x) => x.id === id);
    if (!f) return null;
    Object.assign(f, patch);
    await persist();
    return this.getForecast(id);
  },

  async updateForecastLineFlags(forecastId, changes) {
    const db = await load();
    const flags = new Map(changes.map((c) => [c.id, c.flags]));
    for (const l of db.forecastLines) if (l.forecastId === forecastId && flags.has(l.id)) l.flags = flags.get(l.id);
    await persist();
  },

  async deleteForecast(id) {
    const db = await load();
    const before = db.forecasts.length;
    db.forecasts = db.forecasts.filter((f) => f.id !== id);
    db.forecastLines = db.forecastLines.filter((l) => l.forecastId !== id);
    await persist();
    return db.forecasts.length < before;
  },

  // ---- kundkopplingar
  async listCustomerLinks() {
    const db = await load();
    return [...db.customerLinks].sort((a, b) => a.customer.localeCompare(b.customer, 'sv'));
  },

  async saveCustomerLink(key, customer) {
    const db = await load();
    const hit = db.customerLinks.find((l) => l.key === key);
    if (hit) Object.assign(hit, { customer, updatedAt: now() });
    else db.customerLinks.push({ key, customer, updatedAt: now() });
    await persist();
  },

  async deleteCustomerLink(key) {
    const db = await load();
    const before = db.customerLinks.length;
    db.customerLinks = db.customerLinks.filter((l) => l.key !== key);
    await persist();
    return db.customerLinks.length < before;
  },

  // ---- inställningar
  async getSetting(key) {
    return (await load()).settings[key] ?? null;
  },

  async saveSetting(key, value) {
    (await load()).settings[key] = value;
    await persist();
  },

  async reset() {
    // Kundkopplingar och inställningar är inte testdata – de behålls
    const { customerLinks, settings } = await load();
    cache = { imports: [], orders: [], lines: [], forecasts: [], forecastLines: [], customerLinks, settings };
    await persist();
  },
};
