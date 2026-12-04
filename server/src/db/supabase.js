// Supabase (Postgres). Tabellerna skapas med supabase/schema.sql och har
// prefixet oi_ så att de inte krockar med annat i ett befintligt projekt.
// Nyckeln (service role / secret key) används ENDAST på servern.
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';

// Node 20 saknar inbyggd WebSocket, som supabase-js kräver vid start.
// Hostinger kör Node 20 som standard – då används paketet ws i stället.
export const supabaseOptions = {
  auth: { persistSession: false, autoRefreshToken: false },
  ...(globalThis.WebSocket ? {} : { realtime: { transport: WebSocket } }),
};

const T = {
  imports: 'oi_imports',
  orders: 'oi_orders',
  lines: 'oi_order_lines',
  forecasts: 'oi_forecasts',
  fcLines: 'oi_forecast_lines',
  links: 'oi_customer_links',
  settings: 'oi_settings',
};

const forecastToRow = (f, importId) => ({
  import_id: importId,
  customer_key: f.customerKey ?? null,
  customer: f.customer,
  customer_number: f.customerNumber,
  supplier_number: f.supplierNumber,
  plan_number: f.planNumber,
  forecast_date: f.forecastDate,
  status: f.status,
  warnings: f.warnings ?? [],
  totals: f.totals ?? {},
  sites: f.sites ?? [],
  fingerprint: f.fingerprint ?? null,
  previous_id: f.previousId ?? null,
  source: f.source,
  file_name: f.fileName,
});
const rowToForecast = (r) => ({
  id: r.id,
  importId: r.import_id,
  customerKey: r.customer_key,
  customer: r.customer,
  customerNumber: r.customer_number,
  supplierNumber: r.supplier_number,
  planNumber: r.plan_number,
  forecastDate: r.forecast_date,
  status: r.status,
  warnings: r.warnings ?? [],
  totals: r.totals ?? {},
  sites: r.sites ?? [],
  fingerprint: r.fingerprint,
  previousId: r.previous_id,
  source: r.source,
  fileName: r.file_name,
  createdAt: r.created_at,
});
const fcLineToRow = (l, forecastId) => ({
  forecast_id: forecastId,
  line_no: l.lineNo,
  sku: l.sku,
  supplier_sku: l.supplierSku,
  description: l.description,
  unit: l.unit,
  site: l.site,
  delivery_date: l.date,
  quantity: l.quantity,
  prev_quantity: l.prevQuantity,
  kind: l.type,
  ref: l.ref,
  flags: l.flags ?? [],
});
const num = (v) => (v === null || v === undefined ? null : Number(v));
const rowToFcLine = (r) => ({
  id: r.id,
  forecastId: r.forecast_id,
  lineNo: r.line_no,
  sku: r.sku,
  supplierSku: r.supplier_sku,
  description: r.description,
  unit: r.unit,
  site: r.site,
  date: r.delivery_date,
  quantity: num(r.quantity),
  prevQuantity: num(r.prev_quantity),
  type: r.kind,
  ref: r.ref,
  flags: r.flags ?? [],
});
const FC_PATCH = { status: 'status', customer: 'customer', warnings: 'warnings', totals: 'totals', previousId: 'previous_id' };

// --- mappning mellan databasens snake_case och API:ets camelCase ---------
const importToRow = (r) => ({
  file_name: r.fileName,
  format: r.format,
  kind: r.kind ?? 'forecast',
  forecast_count: r.forecasts?.length ?? 0,
  file_size: r.size,
  status: r.status,
  failed_step: r.failedStep,
  message: r.message,
  steps: { ...r.steps, ...(r.fileHash ? { fileHash: r.fileHash } : {}) },
  order_count: r.orders.length,
  line_count: [...r.orders, ...(r.forecasts ?? [])].reduce((n, o) => n + o.lines.length, 0),
  warning_count: [...r.orders, ...(r.forecasts ?? [])].reduce((n, o) => n + o.warnings.length, 0),
  raw_preview: r.rawPreview,
});
const rowToImport = (r) => ({
  id: r.id,
  fileName: r.file_name,
  format: r.format,
  kind: r.kind ?? 'order',
  forecastCount: r.forecast_count ?? 0,
  fileSize: r.file_size,
  status: r.status,
  failedStep: r.failed_step,
  message: r.message,
  steps: r.steps,
  orderCount: r.order_count,
  lineCount: r.line_count,
  warningCount: r.warning_count,
  createdAt: r.created_at,
});
const orderToRow = (o, importId) => ({
  import_id: importId,
  order_number: o.orderNumber,
  customer: o.customer,
  customer_number: o.customerNumber,
  order_date: o.orderDate,
  delivery_date: o.deliveryDate,
  currency: o.currency,
  reference: o.reference,
  total: o.total,
  status: o.status,
  warnings: o.warnings,
  source: o.source,
  file_name: o.fileName,
});
const rowToOrder = (r) => ({
  id: r.id,
  importId: r.import_id,
  orderNumber: r.order_number,
  customer: r.customer,
  customerNumber: r.customer_number,
  orderDate: r.order_date,
  deliveryDate: r.delivery_date,
  currency: r.currency,
  reference: r.reference,
  total: Number(r.total),
  status: r.status,
  warnings: r.warnings ?? [],
  source: r.source,
  fileName: r.file_name,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  lineCount: r.lines?.[0]?.count ?? r.lines?.length ?? 0,
});
const lineToRow = (l, orderId) => ({
  order_id: orderId,
  line_no: l.lineNo,
  sku: l.sku,
  description: l.description,
  quantity: l.quantity,
  unit_price: l.unitPrice,
  line_total: l.lineTotal,
  delivery_date: l.deliveryDate,
  flags: l.flags ?? [],
});
const rowToLine = (r) => ({
  id: r.id,
  lineNo: r.line_no,
  sku: r.sku,
  description: r.description,
  quantity: r.quantity === null ? null : Number(r.quantity),
  unitPrice: r.unit_price === null ? null : Number(r.unit_price),
  lineTotal: r.line_total === null ? null : Number(r.line_total),
  deliveryDate: r.delivery_date,
  flags: r.flags ?? [],
});
const PATCH_MAP = { status: 'status', customer: 'customer', orderNumber: 'order_number', deliveryDate: 'delivery_date', reference: 'reference', warnings: 'warnings' };

const check = ({ data, error }) => {
  if (error) throw new Error(`Supabase: ${error.message}`);
  return data;
};

export function createSupabaseDb({ url, key }) {
  const sb = createClient(url, key, supabaseOptions);

  async function insertOrder(order, importId) {
    const row = check(await sb.from(T.orders).insert(orderToRow(order, importId)).select().single());
    if (order.lines?.length) {
      check(await sb.from(T.lines).insert(order.lines.map((l) => lineToRow(l, row.id))));
    }
    return row;
  }

  async function insertForecast(f, importId) {
    const row = check(await sb.from(T.forecasts).insert(forecastToRow(f, importId)).select('id').single());
    const lines = (f.lines ?? []).map((l) => fcLineToRow(l, row.id));
    for (let i = 0; i < lines.length; i += 1000) check(await sb.from(T.fcLines).insert(lines.slice(i, i + 1000)));
    return row.id;
  }

  return {
    info: { provider: 'supabase', label: 'Supabase', location: new URL(url).host },

    async ping() {
      check(await sb.from(T.imports).select('id', { head: true, count: 'exact' }).limit(1));
      return true;
    },

    async saveImport(result, { saveOrders = true } = {}) {
      const imp = check(await sb.from(T.imports).insert(importToRow(result)).select().single());
      const orderIds = [];
      const forecastIds = [];
      if (saveOrders) {
        for (const o of result.orders) orderIds.push((await insertOrder(o, imp.id)).id);
        for (const f of result.forecasts ?? []) forecastIds.push(await insertForecast(f, imp.id));
      }
      return { import: rowToImport(imp), orderIds, forecastIds };
    },

    // ---- prognoser
    async listForecasts({ customerKey } = {}) {
      let q = sb.from(T.forecasts).select('*').order('forecast_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(1000);
      if (customerKey) q = q.eq('customer_key', customerKey);
      return check(await q).map(rowToForecast);
    },

    async forecastLines(ids) {
      if (!ids.length) return [];
      // Supabase ger högst 1000 rader per anrop – hämta i sidor
      const out = [];
      for (let from = 0; ; from += 1000) {
        const rows = check(await sb.from(T.fcLines).select('*').in('forecast_id', ids).order('forecast_id').order('line_no').range(from, from + 999));
        out.push(...rows.map(rowToFcLine));
        if (rows.length < 1000) break;
      }
      return out;
    },

    async getForecast(id) {
      const { data, error } = await sb.from(T.forecasts).select('*').eq('id', id).maybeSingle();
      if (error) throw new Error(`Supabase: ${error.message}`);
      if (!data) return null;
      return { ...rowToForecast(data), lines: await this.forecastLines([id]) };
    },

    async updateForecast(id, patch) {
      const row = {};
      for (const [k, v] of Object.entries(patch)) if (FC_PATCH[k]) row[FC_PATCH[k]] = v;
      if (Object.keys(row).length) check(await sb.from(T.forecasts).update(row).eq('id', id));
      return this.getForecast(id);
    },

    async updateForecastLineFlags(forecastId, changes) {
      for (const c of changes) check(await sb.from(T.fcLines).update({ flags: c.flags }).eq('id', c.id).eq('forecast_id', forecastId));
    },

    async deleteForecast(id) {
      const data = check(await sb.from(T.forecasts).delete().eq('id', id).select('id'));
      return data.length > 0;
    },

    // ---- kundkopplingar
    async listCustomerLinks() {
      const { data, error } = await sb.from(T.links).select('*').order('customer');
      if (error) {
        // Tabellen saknas tills supabase/schema.sql har körts igen
        if (error.code === '42P01' || error.code === 'PGRST205' || /oi_customer_links/.test(error.message)) {
          const e = new Error('Tabellen för kundkopplingar saknas. Kör supabase/schema.sql i Supabase (SQL Editor).');
          e.missingTable = true;
          throw e;
        }
        throw new Error(`Supabase: ${error.message}`);
      }
      return data.map((r) => ({ key: r.customer_key, customer: r.customer, updatedAt: r.updated_at }));
    },

    async saveCustomerLink(key, customer) {
      check(await sb.from(T.links).upsert({ customer_key: key, customer, updated_at: new Date().toISOString() }));
    },

    async deleteCustomerLink(key) {
      const data = check(await sb.from(T.links).delete().eq('customer_key', key).select('customer_key'));
      return data.length > 0;
    },

    // ---- inställningar
    async getSetting(key) {
      const { data, error } = await sb.from(T.settings).select('value').eq('key', key).maybeSingle();
      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205' || /oi_settings/.test(error.message)) {
          const e = new Error('Tabellen för inställningar saknas. Kör supabase/schema.sql i Supabase (SQL Editor).');
          e.missingTable = true;
          throw e;
        }
        throw new Error(`Supabase: ${error.message}`);
      }
      return data?.value ?? null;
    },

    async saveSetting(key, value) {
      const { error } = await sb.from(T.settings).upsert({ key, value, updated_at: new Date().toISOString() });
      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205' || /oi_settings/.test(error.message)) {
          const e = new Error('Tabellen för inställningar saknas. Kör supabase/schema.sql i Supabase (SQL Editor) och spara igen.');
          e.missingTable = true;
          throw e;
        }
        throw new Error(`Supabase: ${error.message}`);
      }
    },

    async listImports({ limit = 50 } = {}) {
      const rows = check(await sb.from(T.imports).select('id,file_name,format,file_size,status,failed_step,message,steps,order_count,line_count,warning_count,created_at').order('created_at', { ascending: false }).limit(limit));
      return rows.map(rowToImport);
    },

    async listOrders({ status, q, limit = 1000 } = {}) {
      let query = sb.from(T.orders).select(`*, lines:${T.lines}(count)`).order('created_at', { ascending: false }).limit(limit);
      if (status) query = query.eq('status', status);
      if (q) {
        const s = q.replace(/[%,()]/g, ' ').trim();
        query = query.or(`order_number.ilike.%${s}%,customer.ilike.%${s}%,file_name.ilike.%${s}%,reference.ilike.%${s}%`);
      }
      return check(await query).map(rowToOrder);
    },

    async getOrder(id) {
      const { data, error } = await sb.from(T.orders).select(`*, lines:${T.lines}(*)`).eq('id', id).maybeSingle();
      if (error) throw new Error(`Supabase: ${error.message}`);
      if (!data) return null;
      const lines = data.lines.map(rowToLine).sort((a, b) => a.lineNo - b.lineNo);
      return { ...rowToOrder({ ...data, lines }), lines };
    },

    async createOrder(order) {
      const row = await insertOrder(order, null);
      return this.getOrder(row.id);
    },

    async updateOrder(id, patch) {
      const row = { updated_at: new Date().toISOString() };
      for (const [k, v] of Object.entries(patch)) if (PATCH_MAP[k]) row[PATCH_MAP[k]] = v;
      check(await sb.from(T.orders).update(row).eq('id', id));
      return this.getOrder(id);
    },

    async deleteOrder(id) {
      const data = check(await sb.from(T.orders).delete().eq('id', id).select('id'));
      return data.length > 0;
    },

    async existingOrderNumbers(numbers) {
      const wanted = [...new Set(numbers.filter(Boolean))];
      if (!wanted.length) return new Set();
      const rows = check(await sb.from(T.orders).select('order_number').in('order_number', wanted));
      return new Set(rows.map((r) => r.order_number));
    },

    async reset() {
      check(await sb.from(T.forecasts).delete().not('id', 'is', null));
      check(await sb.from(T.imports).delete().not('id', 'is', null));
      check(await sb.from(T.orders).delete().not('id', 'is', null));
    },
  };
}
