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
      steps: result.steps,
      orderCount: result.orders.length,
      lineCount: result.orders.reduce((n, o) => n + o.lines.length, 0),
      warningCount: result.orders.reduce((n, o) => n + o.warnings.length, 0),
      rawPreview: result.rawPreview,
      createdAt: now(),
    };
    db.imports.push(imp);
    const orders = saveOrders ? result.orders.map((o) => insertOrder(db, o, imp.id)) : [];
    await persist();
    return { import: imp, orderIds: orders.map((o) => o.id) };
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

  async reset() {
    cache = { imports: [], orders: [], lines: [] };
    await persist();
  },
};
