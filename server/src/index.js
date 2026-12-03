import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { createDb } from './db/index.js';
import { createApiRouter } from './routes/api.js';
import { buildInfo } from '../../scripts/version.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true });

const app = express();
const db = createDb();
// I utvecklingsläge (--dev) körs API:et alltid på API_PORT/3001 så att det inte krockar med Vite.
const DEV = process.argv.includes('--dev');
const PORT = Number((DEV ? process.env.API_PORT : process.env.PORT) || 3001);

app.disable('x-powered-by');

// Valfritt lösenordsskydd för testmiljön (Basic Auth). Sätt BASIC_AUTH_USER och BASIC_AUTH_PASSWORD.
const { BASIC_AUTH_USER: AUTH_USER, BASIC_AUTH_PASSWORD: AUTH_PASS } = process.env;
if (AUTH_USER && AUTH_PASS) {
  const expected = `Basic ${Buffer.from(`${AUTH_USER}:${AUTH_PASS}`).toString('base64')}`;
  app.use((req, res, next) => {
    if (req.path === '/api/health' || req.headers.authorization === expected) return next();
    res.set('WWW-Authenticate', 'Basic realm="Orderflode test", charset="UTF-8"').status(401).send('Inloggning krävs');
  });
}

const dist = path.join(ROOT, 'client/dist');

// Vilken version som körs: serverns byggnummer, commit och starttid, och
// klientbyggets byggnummer, commit och byggtid (dist/version.json från Vite).
const serverVersion = { ...buildInfo(), startedAt: new Date().toISOString() };
function version() {
  let client = null;
  try { client = JSON.parse(fs.readFileSync(path.join(dist, 'version.json'), 'utf8')); } catch { /* inte byggd */ }
  return { server: serverVersion, client };
}

app.use('/api', createApiRouter(db, { clientBuilt: () => fs.existsSync(path.join(dist, 'index.html')), version }));

// Exempelfiler för knappen "Prova med exempelfiler"
app.use('/samples', express.static(path.join(ROOT, 'samples'), { index: false }));
app.get('/api/samples', (_req, res) => {
  const dir = path.join(ROOT, 'samples');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => !f.startsWith('.') && f !== 'README.md') : [];
  res.json(files);
});

// Produktion: servera den byggda React-appen
if (fs.existsSync(dist)) {
  // index.html och version.json får aldrig cachas, annars kan webbläsaren
  // fortsätta köra ett gammalt bygge efter en driftsättning. Filerna i assets/
  // har innehållshash i namnet och kan cachas länge.
  const noCache = (res) => res.set('Cache-Control', 'no-cache');
  app.use(express.static(dist, {
    index: false,
    maxAge: '1h',
    setHeaders: (res, file) => {
      if (file.includes(`${path.sep}assets${path.sep}`)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
      else noCache(res);
    },
  }));
  app.get(/^\/(?!api\/).*/, (_req, res) => { noCache(res); res.sendFile(path.join(dist, 'index.html')); });
}

// Express 5 anropar callbacken även när servern inte kunde starta (t.ex. upptagen
// port). Skriv då ett tydligt fel och avsluta med felkod i stället för att
// låtsas att API:t kör.
app.listen(PORT, (err) => {
  if (err) {
    const busy = err.code === 'EADDRINUSE';
    console.error(busy
      ? `Kunde inte starta Prognosflöde API: port ${PORT} används redan av ett annat program. Stäng det eller välj en annan port med ${DEV ? 'API_PORT' : 'PORT'}=<port>.`
      : `Kunde inte starta Prognosflöde API på port ${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Prognosflöde API på http://localhost:${PORT}  ·  datalager: ${db.info.label} (${db.info.location})`);
});
