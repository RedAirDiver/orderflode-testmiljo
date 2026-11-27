// Kontrollerar Supabase-kopplingen:  npm run db:check
// Läser .env, ansluter med secret key och verifierar att oi_-tabellerna finns.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });
const { createClient } = require('@supabase/supabase-js');
const WebSocket = require('ws');

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };

if (!url || !key) fail('SUPABASE_URL och SUPABASE_SECRET_KEY saknas i .env');
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url)) console.warn(`! SUPABASE_URL ser ovanlig ut: ${url}`);
if (key.startsWith('sb_publishable_') || /anon/.test(Buffer.from(key.split('.')[1] ?? '', 'base64').toString())) {
  fail('Nyckeln är en publik (anon/publishable) nyckel. Använd secret key (sb_secret_…) eller service_role.');
}
if (process.env.DATA_PROVIDER && process.env.DATA_PROVIDER !== 'supabase') {
  console.warn(`! DATA_PROVIDER=${process.env.DATA_PROVIDER} – sätt DATA_PROVIDER=supabase för att appen ska använda Supabase`);
}

const sb = createClient(url, key, {
  auth: { persistSession: false },
  ...(globalThis.WebSocket ? {} : { realtime: { transport: WebSocket } }),
});
console.log(`Ansluter till ${new URL(url).host} …`);
let missing = 0;
for (const table of ['oi_imports', 'oi_orders', 'oi_order_lines', 'oi_forecasts', 'oi_forecast_lines']) {
  const { count, error } = await sb.from(table).select('*', { count: 'exact' }).limit(0);
  if (error) {
    missing++;
    console.error(`✗ ${table}: ${error.message || error.code || 'okänt fel'}${error.hint ? `\n    Tips: ${error.hint}` : ''}`);
  } else {
    console.log(`✓ ${table} (${count} rader)`);
  }
}
{
  const { error } = await sb.from('oi_imports').select('kind,forecast_count').limit(0);
  if (error) { missing++; console.error(`✗ oi_imports saknar kolumnerna kind/forecast_count: ${error.message}`); }
}
if (missing) fail('Tabeller saknas eller saknar rättigheter. Kör hela supabase/schema.sql i Supabase → SQL Editor.');
console.log('Klart – Supabase är redo.');
