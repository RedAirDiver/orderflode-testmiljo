# Prognosflöde – testmiljö

Testmiljö för att läsa in **kundprognoser (leveransplaner)** från **PDF, Excel (XLS/XLSX), CSV, XML, EDIFACT och textfiler**. Varje ny prognos jämförs med kundens förra version, prognoserna sammanställs per artikel och vecka eller månad, och avvikelser flaggas. Det går också att **klistra in XML eller ren text** i ett formulär. Byggd med React (Vite) och Node.js (Express). Den grafiska designen följer skissen *Prognosflöde IP*.

Gränssnittet visar bara prognoser: Översikt, Filimport, Avvikelser, Prognoser och Kunder. Servern kan fortfarande tolka ordrar (`/api/orders`), men ordersidorna är dolda tills ordrar ska läsas in.

```
┌──────────────┐  fil / text   ┌──────────────────────────────────────────┐    ┌───────────────┐
│ React (Vite) │ ────────────▶ │ Node.js / Express                        │ ─▶ │ Supabase      │
│ Översikt     │               │ Läser → Format → Extraherar → Matchar →  │    │ (eller lokal  │
│ Filimport    │ ◀──────────── │ Jämför med förra prognosen               │ ◀─ │  JSON-fil)    │
└──────────────┘   resultat    └──────────────────────────────────────────┘    └───────────────┘
```

## Kom igång lokalt

Kräver Node.js 20 eller senare.

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm run dev
```

- Webb: http://localhost:5173 (Vite, proxar `/api` till servern)
- API: http://localhost:3001/api/health

Utan Supabase-nycklar sparas allt i `server/data/db.json`. Gå till **Filimport** och klicka på **Prova med exempelfiler**.

Andra kommandon:

| Kommando | Gör |
|---|---|
| `npm test` | Kör tolkningstesterna (node:test) |
| `npm run samples` | Skapar om exempelfilerna i `samples/` |
| `npm run build` | Bygger React-appen till `client/dist` |
| `npm start` | Produktionsläge: Express serverar API och den byggda appen på `PORT` |

## Supabase eller Google Spreadsheet?

**Rekommendation: Supabase (ert befintliga konto).**

| | Supabase | Google Sheets |
|---|---|---|
| Datamodell | Riktiga tabeller: order → orderrader med relationer och index | Platta flikar. Orderrader blir svåra att relatera |
| Samtidighet | Transaktionssäkert | Risk för krockar vid samtidiga skrivningar, API-kvoter |
| Status, sök, filter | SQL | Måste läsa hela arket |
| Väg till produktion | Samma lösning kan växa vidare | Måste byggas om |
| Fördel | | Lätt för icke-tekniker att titta i datan |

Google Sheets passar bättre som *export* eller rapport än som databas. Det går att lägga till ett Sheets-adapter i `server/src/db/` senare. Gränssnittet är samma som för `local.js` och `supabase.js`.

### Koppla mot Supabase

1. Öppna projektet i Supabase → **SQL Editor** → klistra in [`supabase/schema.sql`](supabase/schema.sql) → **Run**. Kör om hela filen när den har ändrats. Den kan köras flera gånger. Tabellerna får prefixet `oi_` och krockar därför inte med befintliga tabeller.
2. **Project Settings → API**: kopiera *Project URL* och *secret key* (`sb_secret_…`, eller den äldre `service_role`).
3. Lägg dem i `.env`:
   ```
   DATA_PROVIDER=supabase
   SUPABASE_URL=https://xxxx.supabase.co
   SUPABASE_SECRET_KEY=sb_secret_...
   ```
4. Kontrollera kopplingen med `npm run db:check`.
5. Starta om servern. Under **Inställningar** ska det stå *Supabase · Anslutning OK*.

RLS är påslaget utan policys. Webbläsaren pratar aldrig direkt med Supabase, utan bara servern med secret-nyckeln. Lägg aldrig nyckeln i React-koden.

## Så tolkas filerna

Tolkningen sker på servern i två steg.

**1. Text och struktur tas ut ur filen** – [`server/src/parsers/`](server/src/parsers/)

| Format | Bibliotek | Kommentar |
|---|---|---|
| PDF | `pdf-parse` | Läser textlagret. En skannad PDF (bild) stoppas vid *Extraherar*, eftersom OCR behövs |
| XLS / XLSX / ODS | SheetJS (`xlsx`) | Alla flikar. Orderhuvud ovanför tabellen läses också |
| CSV / TSV | SheetJS | `;` `,` eller tab. Svenska decimaler (`1 234,50`) |
| XML | `fast-xml-parser` | Valfri struktur. Fält känns igen på elementnamn |
| EDIFACT | egen läsare | ORDERS (BGM, DTM, NAD, LIN, IMD, QTY, PRI) |
| Text / inklistrat | egen läsare | `Ordernummer: …` + rader som `IP-10432  Svetsad konsol  22 st  1 250,00` |

Formatet avgörs av filens innehåll (magiska bytes, `<?xml`, `UNA/UNB`, avgränsare) och inte bara av filändelsen.

**2. Mappning och kontroll** – [`normalize.js`](server/src/parsers/normalize.js)

- **Fältnamn:** kolumnrubriker och elementnamn matchas mot en synonymlista på svenska och engelska. Till exempel blir *Artikelnr / Art.nr / SKU / Item no* fältet `sku`. Lägg till egna synonymer i `RAW_ALIASES`.
- **Tal och datum:** normaliseras, och radsumma räknas ut om den saknas.
- **Kontroller:** varje kontroll ger en avvikelse med prioritet:
  - **Hög:** saknat ordernummer, inga rader, saknat antal eller leveransdatum före orderdatum.
  - **Medel:** saknad kund, saknat artikelnummer eller saknat pris.
  - **Låg:** möjlig dubblett av en tidigare order.
- **Status:** ordrar utan avvikelser blir *Tolkad*, övriga blir *Avvikelse*.

Testerna i [`server/test/`](server/test/parsers.test.js) kör alla exempelfiler.

## Kundprognoser

En fil som ser ut som en prognos känns igen automatiskt. Det går också att välja **Dokumenttyp → Prognos** vid import. Tolkningen finns i [`forecast.js`](server/src/parsers/forecast.js).

| Layout | Känns igen på |
|---|---|
| XML, Monitor ERP `FORECAST401` | `Forecast` → `Part` (artikel) → `Row` (DeliveryDate, Quantity). Kund = `Buyer`, vårt lev.nr = `Supplier` |
| Excel/CSV, lång tabell | Kolumner som *Product Id, Shipment Time, Dmd Qty, Prev Dmd Qty, Site Name, Forecast Date*, eller svenska motsvarigheter |
| Excel/CSV, bred tabell | Artikel per rad och en kolumn per vecka (`v49`, `W05`, `2027-W05`) eller månad (`jan 27`, `2027-01`) |
| PDF/text, leveransplan | Artikelrubrik, typ (*Prognos*), rader `ÅÅÅÅ-MM-DD antal enhet #ref` och *Artikelsummor* |

**Avvikelser i en prognos**

- **Hög:**
  - kund saknas
  - artikelsumma i PDF stämmer inte
  - leveransdatum före prognosdatum
  - ändringar inom 8 veckor
  - ändring ≥ 30 % de närmaste två månaderna mot förra prognosen
- **Medel:**
  - kort varsel (< 14 dagar)
  - dubblettrader
  - ändring > 50 % mot föregående antal i filen
  - artiklar som försvunnit sedan förra prognosen
- **Låg:**
  - annan enhet än styck
  - nya artiklar
  - samma prognos redan inläst, t.ex. PDF och XML av samma plan

Gränserna ändras i `FORECAST_RULES`.

**Jämförelse:** varje kund identifieras med kundnummer, annars med vårt leverantörsnummer hos kunden. En ny prognos jämförs per artikel och månad med kundens förra prognos. Under **Prognoser** visas den senaste prognosen per kund, summerad per artikel och månad eller vecka.

Riktiga kundfiler läggs i `kundfiler/`. Mappen ignoreras av git, och testet för den mappen körs bara lokalt.

### Nästa steg för tolkningen

- **AI-tolkning** (t.ex. Claude) som reserv när reglerna inte hittar rader, för PDF:er med fri layout. Lägg till den i `parseFile()` efter steget *Extraherar*.
- **OCR** för skannade PDF:er.
- **Matchning mot artikelregister, avtalspriser och lagersaldo** i steget *Matchar*, när affärssystemet kopplas in.
- Spara originalfilen i Supabase Storage.

## API

| Metod | Sökväg | Beskrivning |
|---|---|---|
| GET | `/api/health` | Status, datalager och vilken version som körs (`version.client` och `version.server`: byggnummer, commit och tid) |
| GET | `/api/stats` | Nyckeltal för översikten |
| POST | `/api/imports` | `multipart/form-data` med fältet `files` (flera). Valfritt: `mode=review\|dryrun`, `format`, `customer`, `duplicates=ask\|import`. Varje fil tolkas som prognos, aldrig som order. En fil utan prognosrader stoppas. En prognosfil som redan lästs in (samma filinnehåll, samma kund och prognosdatum eller samma rader) sparas inte, utan svaret får `duplicate`. Med `duplicates=import` sparas den ändå |
| POST | `/api/imports/text` | JSON `{ content, name?, format?: auto\|xml\|edifact\|csv\|text, mode?, customer? }` |
| GET | `/api/imports` | Importlogg |
| GET | `/api/forecasts` | Inlästa prognoser |
| GET | `/api/forecasts/summary?group=month\|week` | Sammanställning: senaste prognosen per kund, per artikel och period, med förra versionen (`prevPeriods`, `periodTotals`, `change`) och gränserna (`rules`) |
| GET/PATCH/DELETE | `/api/forecasts/:id` | Prognos med rader, godkänn (`status`) eller ta bort |
| GET | `/api/orders?status=&q=` | Lista ordrar (dolt i gränssnittet) |
| GET/PATCH/DELETE | `/api/orders/:id` | Läs, ändra status/fält, ta bort |
| POST | `/api/orders` | Spara order (från torrkörning) |
| POST | `/api/reset` | Töm testdata (kräver `ALLOW_RESET=true`) |

Exempel:

```bash
curl -F "files=@samples/Order_40-2186_Lindo.xml" http://localhost:3001/api/imports
```

## GitHub

```bash
git init -b main
```

```bash
git add . && git commit -m "Orderflöde testmiljö: grundkod"
```

```bash
gh repo create orderflode-test --private --source . --push
```

`.env` och `server/data/` ignoreras av git. CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) kör tester och bygge vid varje push.

## Driftsätta på Hostinger

Appen är **en** Node.js-process. Express serverar både API:et och den byggda React-appen, så det behövs Node.js-stöd. Vanligt webbhotell med bara PHP räcker inte.

### Alternativ A – Hostinger Node.js Web App (Business/Cloud, hPanel)

1. hPanel → **Websites → Add website → Node.js Apps** → **Import Git repository** → välj GitHub-repot.
2. Inställningar:
   - Node-version: 22
   - Install: `npm install` (standard)
   - Build command: `npm run build`
   - Entry file / start: `server/src/index.js` (eller `npm start`)
3. **Environment variables**: lägg in värdena från `.env.example` (`DATA_PROVIDER`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `BASIC_AUTH_USER`, `BASIC_AUTH_PASSWORD`). Hostinger sätter `PORT` själv.
4. Deploy. Varje push till `main` kan sedan driftsättas automatiskt från hPanel.
5. Kontrollera versionen i sidomenyn ("Build 42 · 3 dec 2026 10:15") eller i `/api/health`. Byggnumret är antalet commits och kräver att bygget har tillgång till `.git`. Annars kan `BUILD_NUMBER` och `COMMIT_SHA` sättas som miljövariabler.

> Använd Supabase i Hostinger. Den lokala JSON-filen kan skrivas över vid ny deploy.

### Alternativ B – Hostinger VPS

Engångsinstallation på servern: Node 22, `pm2`, `git clone`, `.env` och en nginx-proxy till `PORT`. Därefter uppdaterar [`.github/workflows/deploy-vps.yml`](.github/workflows/deploy-vps.yml) servern via SSH. Den kräver repo-secrets `VPS_HOST`, `VPS_USER` och `VPS_SSH_KEY`, och eventuellt `VPS_APP_DIR`.

### Skydda testmiljön

Sätt `BASIC_AUTH_USER` och `BASIC_AUTH_PASSWORD`. Då kräver hela sajten inloggning, utom `/api/health`. Sidan har även `noindex`.

## Struktur

```
client/                 React + Vite
  src/pages/            Översikt, Filimport, Avvikelser, Prognoser, Kunder, Inställningar (Ordrar och Orderdetalj är dolda)
  src/components/       Delade komponenter och ikoner
  src/styles.css        Designtokens och layout (färger från skissen)
server/
  src/parsers/          Tolkning per format + normalisering
  src/db/               Datalager: supabase.js / local.js
  src/routes/api.js     REST-API
  test/                 Tester
supabase/schema.sql     Tabeller för Supabase
samples/                Exempelfiler (testdata)
scripts/                Skapar exempelfiler
```
