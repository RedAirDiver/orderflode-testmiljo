// Väljer datalager. DATA_PROVIDER=supabase|local styr explicit; annars
// används Supabase om SUPABASE_URL och nyckel finns, i övrigt lokal JSON.
import { localDb } from './local.js';
import { createSupabaseDb } from './supabase.js';

export function createDb(env = process.env) {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  const wanted = (env.DATA_PROVIDER || (url && key ? 'supabase' : 'local')).toLowerCase();

  if (wanted === 'supabase') {
    if (!url || !key) {
      throw new Error('DATA_PROVIDER=supabase kräver SUPABASE_URL och SUPABASE_SECRET_KEY (eller SUPABASE_SERVICE_ROLE_KEY).');
    }
    return createSupabaseDb({ url, key });
  }
  return localDb;
}
