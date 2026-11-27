// Skapar exempelfiler med testdata i ./samples
//   npm run samples
// Företagsnamn och artiklar är påhittade testdata.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');
const PDFDocument = require('pdfkit');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'samples');
fs.mkdirSync(OUT, { recursive: true });
const write = (name, data) => {
  fs.writeFileSync(path.join(OUT, name), data);
  console.log('  ✓', name);
};

// ---------------------------------------------------------------- PDF
await new Promise((resolve) => {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: 'Beställning 40-2191' } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  doc.on('end', () => { write('Beställning 40-2191 Ståhlbergs.pdf', Buffer.concat(chunks)); resolve(); });

  doc.font('Helvetica-Bold').fontSize(18).text('BESTÄLLNING');
  doc.moveDown(0.5).font('Helvetica').fontSize(10);
  [
    'Ordernummer: 40-2191',
    'Kund: Ståhlbergs Mekaniska AB',
    'Kundnummer: 10488',
    'Orderdatum: 2026-11-24',
    'Leveransdatum: 2026-12-11',
    'Er referens: PO-92658',
  ].forEach((l) => doc.text(l));
  doc.moveDown();
  doc.font('Helvetica-Bold').text('Rad  Artikelnr  Benämning  Antal  Á-pris  Summa');
  doc.font('Helvetica');
  [
    '1  IP-10432  Svetsad konsol S355  22 st  1 250,00  27 500,00',
    '2  IP-22815  Laserskuren bottenplatta 8 mm  56 st  480,00  26 880,00',
    '3  IP-30977  Bockad plåtkåpa rostfri  90 st  395,50  35 595,00',
    '4  IP-41260  Fräst lagerhus  34 st  1 120,00  38 080,00',
    '5  IP-15508  Gängad distans M12  68 st',
    '6  IP-27341  Kantpressad profil 3 m  12 st  865,00  10 380,00',
  ].forEach((l) => doc.text(l));
  doc.moveDown().text('Betalningsvillkor 30 dagar netto. Leverans fritt vårt lager.');
  doc.end();
});

// ---------------------------------------------------------------- XLSX (en order, huvud ovanför tabellen)
{
  const rows = [
    ['Avrop december'],
    ['Ordernummer', '40-2193'],
    ['Kund', 'Nordverk AB'],
    ['Orderdatum', new Date('2026-11-25')],
    ['Önskat leveransdatum', new Date('2026-12-08')],
    [],
    ['Artikelnr', 'Benämning', 'Antal', 'Á-pris', 'Summa'],
    ['IP-10432', 'Svetsad konsol, S355', 40, 1250, 50000],
    ['IP-20118', 'Plåtbricka 3 mm', 500, 12.5, 6250],
    ['IP-22815', 'Laserskuren bottenplatta 8 mm', 24, 480, 11520],
    ['IP-33410', 'Rörböj 90° DN50', 60, 145, 8700],
    ['IP-41260', 'Fräst lagerhus', 10, 1120, 11200],
    [],
    ['', 'Totalt', '', '', 87670],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows, { cellDates: true }), 'Avrop');
  write('Avrop_december_Nordverk.xlsx', XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

// ---------------------------------------------------------------- XLS (äldre format, flera ordrar i en tabell)
{
  const rows = [
    ['Ordernr', 'Kund', 'Datum', 'Leveransdatum', 'Art.nr', 'Beskrivning', 'Antal', 'Pris'],
    ['40-2188', 'Kvarnby Hydraulik', '2026-11-23', '2026-12-04', 'IP-50120', 'Hydraulfäste HF-20', 12, 640],
    ['40-2188', 'Kvarnby Hydraulik', '2026-11-23', '2026-12-04', 'IP-50133', 'Cylinderlock Ø80', 8, 1890],
    ['40-2188', 'Kvarnby Hydraulik', '2026-11-23', '2026-12-04', 'IP-99999', 'Specialbussning (okänd)', 4, ''],
    ['40-2194', 'Kvarnby Hydraulik', '2026-11-26', '2026-12-14', 'IP-50120', 'Hydraulfäste HF-20', 30, 640],
    ['40-2194', 'Kvarnby Hydraulik', '2026-11-26', '2026-12-14', 'IP-27341', 'Kantpressad profil, 3 m', 6, 865],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Ordrar');
  write('Orderlista_Kvarnby.xls', XLSX.write(wb, { type: 'buffer', bookType: 'biff8' }));
}

// ---------------------------------------------------------------- CSV (semikolon, svenska decimaler)
write('Ordrar_Vanerns_Plat.csv', [
  'Ordernummer;Kund;Orderdatum;Leveransdatum;Artikelnummer;Benämning;Antal;Á-pris',
  '40-2189;Vänerns Plåt AB;2026-11-20;2026-12-15;IP-60010;Plåtpanel 1250x2500;40;1 845,00',
  '40-2189;Vänerns Plåt AB;2026-11-20;2026-12-15;IP-60022;Hörnlist aluminium 2 m;120;89,50',
  '40-2189;Vänerns Plåt AB;2026-11-20;2026-12-15;IP-30977;Bockad plåtkåpa, rostfri;25;395,50',
  '',
].join('\r\n'));

// ---------------------------------------------------------------- XML
write('Order_40-2186_Lindo.xml', `<?xml version="1.0" encoding="UTF-8"?>
<Orders>
  <Order>
    <OrderNumber>40-2186</OrderNumber>
    <OrderDate>2026-11-19</OrderDate>
    <DeliveryDate>2026-12-02</DeliveryDate>
    <Currency>SEK</Currency>
    <Customer>
      <Number>10512</Number>
      <Name>Lindö Verkstad AB</Name>
    </Customer>
    <Lines>
      <Line><ItemNo>IP-41260</ItemNo><Description>Fräst lagerhus</Description><Quantity>18</Quantity><UnitPrice>1120.00</UnitPrice></Line>
      <Line><ItemNo>IP-10432</ItemNo><Description>Svetsad konsol, S355</Description><Quantity>30</Quantity><UnitPrice>1250.00</UnitPrice></Line>
      <Line><ItemNo>IP-70801</ItemNo><Description>Distansrör 40 mm</Description><Quantity>200</Quantity><UnitPrice>18.75</UnitPrice></Line>
    </Lines>
  </Order>
</Orders>
`);

// ---------------------------------------------------------------- EDIFACT ORDERS D96A
write('ORDERS_D96A_2611.edi', [
  "UNA:+.? '",
  "UNB+UNOC:3+7300000000001:14+7310000000002:14+261126:0830+2611'",
  "UNH+1+ORDERS:D:96A:UN:EAN008'",
  "BGM+220+40-2195+9'",
  "DTM+137:20261126:102'",
  "DTM+2:20261210:102'",
  "RFF+CR:AVR-4471'",
  "NAD+BY+10377::9++Bergsmek AB'",
  "CUX+2:SEK:9'",
  "LIN+1++IP-10432:IN'",
  "IMD+F++:::Svetsad konsol S355'",
  "QTY+21:16'",
  "PRI+AAA:1250'",
  "LIN+2++IP-33410:IN'",
  "IMD+F++:::Rörböj 90 DN50'",
  "QTY+21:48'",
  "PRI+AAA:145'",
  "LIN+3++IP-60022:IN'",
  "IMD+F++:::Hörnlist aluminium 2 m'",
  "QTY+21:80'",
  "PRI+AAA:89.5'",
  "UNS+S'",
  "UNT+20+1'",
  "UNZ+1+2611'",
].join('\n'));

// ---------------------------------------------------------------- Text (e-postbeställning)
write('Order_40-2190_Bergsmek.txt', `Hej!

Vi vill beställa enligt nedan.

Ordernummer: 40-2190
Kund: Bergsmek AB
Orderdatum: 2026-11-26
Leveransdatum: 2026-11-20
Referens: Anna Berg

IP-10432   Svetsad konsol S355          6 st   1 250,00
IP-22815   Laserskuren bottenplatta 8 mm  12 st   480,00
IP-15508   Gängad distans M12          100 st   22,40

Med vänlig hälsning
Anna Berg, Bergsmek AB
`);

// ================================================================ PROGNOSER
// Påhittade kunder och artiklar i samma layouter som riktiga kundprognoser.

// ---- Monitor ERP FORECAST401 (XML), två versioner för att visa jämförelse
function monitorXml({ date, parts }) {
  const rows = parts.map(([pn, desc, unit, rows]) => `<Part PartNumber="${pn}" SuppliersPartNumber=""><PartDescription>${desc}</PartDescription><Unit>${unit}</Unit>${rows.map(([d, q]) => `<Row><DeliveryDate>${d}</DeliveryDate><Quantity>${q}</Quantity></Row>`).join('')}</Part>`).join('');
  return '﻿<?xml version="1.0" encoding="utf-8"?>'
    + '<FORECAST401 SoftwareManufacturer="Monitor ERP System AB" SoftwareName="MONITOR G5" SoftwareVersion="26.6.0">'
    + `<Forecast ForecastDate="${date}" ForecastType="1"><Head>`
    + '<Buyer BuyerCode="4711"><Name>Ekdahls Maskin AB</Name><StreetBox1>Industrigatan 4</StreetBox1><StreetBox2 /><ZipCity1>59100 TESTSTAD</ZipCity1><ZipCity2 /><Country>Sverige</Country></Buyer>'
    + '<Supplier SuplierCode="20455"><Name>IP Industriprodukter (test)</Name><StreetBox1 /><StreetBox2 /><ZipCity1 /><ZipCity2 /><Country>Sverige</Country></Supplier>'
    + '<References><BuyerReference>Inköp Test</BuyerReference><SupplierReference /></References>'
    + `<Rows>${rows}</Rows></Head></Forecast></FORECAST401>`;
}
const ekdahlV1 = [
  ['EM-1001', 'GUMMIBUFFERT 40', 'ST', [['2026-12-09', 100], ['2027-01-13', 100], ['2027-03-10', 100], ['2027-05-12', 100]]],
  ['EM-1002', 'MEDBRINGARE', 'ST', [['2026-12-02', 116], ['2027-02-03', 116], ['2027-04-07', 232]]],
  ['EM-1003', 'SNÖRÖKSSKYDD', 'ST', [['2027-01-20', 12], ['2027-06-16', 12]]],
  ['SH-20011', 'CYLINDERFÄSTE', 'ST', [['2027-02-17', 30], ['2027-05-19', 30]]],
];
const ekdahlV2 = [
  ['EM-1001', 'GUMMIBUFFERT 40', 'ST', [['2026-12-09', 200], ['2027-01-13', 100], ['2027-03-10', 100], ['2027-05-12', 100], ['2027-08-11', 100]]],
  ['EM-1002', 'MEDBRINGARE', 'ST', [['2026-11-30', 116], ['2027-02-03', 116], ['2027-04-07', 232]]],
  ['EM-1004', 'GUMMIBUFFERT 60', 'ST', [['2027-03-03', 50]]],
  ['SH-20011', 'CYLINDERFÄSTE', 'ST', [['2027-02-17', 30], ['2027-05-19', 10]]],
];
write('Prognos_4711_20261113.xml', monitorXml({ date: '2026-11-13', parts: ekdahlV1 }));
write('Prognos_4711_20261120.xml', monitorXml({ date: '2026-11-20', parts: ekdahlV2 }));

// ---- Leveransplan (PDF) med artikelrubrik, typ och datumrader
await new Promise((resolve) => {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: 'Leveransplan 90017' } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  doc.on('end', () => { write('Leveransplan_90017_Sjovik.pdf', Buffer.concat(chunks)); resolve(); });
  doc.font('Helvetica').fontSize(10);
  const head = [
    'Leveransplan 90017 Leverantörsnummer Sida', '3301 1/1', 'Utskriftsdatum', '2026-11-24',
    'Ert momsreg.nr Vårt kundnr Vår referens', 'SE556000000001 5150',
    'Leveransadress Postadress', 'Sjövik Hydraulik AB', 'Hamnvägen 2', '12345 Teststad',
    'Leveransvillkor', 'EXW (Ex Works)',
    'Artikel Lev.datum Kvant. Order Lev. art.nr\tTyp av krav Benämning Pos. Rev.',
  ];
  head.forEach((l) => doc.text(l));
  const arts = [
    ['SH-20011 Cylinderfäste', [['2026-12-14', '40,00'], ['2027-02-01', '40,00'], ['2027-04-05', '40,00']], '120,00'],
    ['SH-20015 Slangklämma 32', [['2026-11-20', '100,00'], ['2027-01-11', '100,00'], ['2027-03-15', '1 100,00']], '1 300,00'],
    // Artikelsumman stämmer medvetet inte → hög avvikelse
    ['SH-20019 Dämpare 50 sh', [['2027-01-25', '25,00'], ['2027-05-24', '25,00']], '75,00'],
  ];
  let n = 70001;
  for (const [title, rows, sum] of arts) {
    doc.moveDown(0.5).text(title).text('Prognos');
    rows.forEach(([d, q]) => doc.text(`${d} ${q} ST #${n++}`));
    doc.text('Artikelsummor').text(`Prognos ${sum} ST`);
  }
  doc.moveDown().text('Postadress Besöksadress Org.nr: 556000-0001').text('Sjövik Hydraulik AB');
  doc.end();
});

// ---- Excel-export (lång tabell) med föregående antal och flera mottagare
{
  const header = ['Row', 'Site Id', 'Site Name', 'Supplier Id', 'Supplier Name', 'Forecast Date', 'Product Id', "Supplier's Product Id", 'Description', 'Shipment Time', 'Receipt Time', 'Prev Dmd Qty', 'Dmd Qty', 'Unit', 'Last Update', 'Confirm Horizon Date', 'Prod Descr'];
  const d = (s) => new Date(`${s}T00:00:00Z`);
  const data = [
    ['S10', 'Montering Teststad', '2026-11-20', 'SH-20011', '', 'Cylinderfäste', '2026-12-04', 0, 60, 'EA'],
    ['S10', 'Montering Teststad', '2026-11-20', 'SH-20011', '', 'Cylinderfäste', '2027-01-15', 60, 90, 'EA'],
    ['S10', 'Montering Teststad', '2026-11-20', 'SH-20011', '', 'Cylinderfäste', '2027-03-12', 60, 60, 'EA'],
    ['S10', 'Montering Teststad', '2026-11-20', 'XR-5501', 'IP-5501', 'Tätningslist', '2026-12-18', 200, 120, 'M'],
    ['S10', 'Montering Teststad', '2026-11-20', 'XR-5501', 'IP-5501', 'Tätningslist', '2027-02-19', 200, 200, 'M'],
    ['S20', 'Reservdelslager Teststad', '2026-11-22', 'XR-7710', '', '', '2027-01-08', 40, 40, 'EA'],
    ['S20', 'Reservdelslager Teststad', '2026-11-22', 'XR-7710', '', '', '2027-04-09', 0, 40, 'EA'],
    ['S20', 'Reservdelslager Teststad', '2026-11-22', 'XR-7720', '', 'Gummimatta', '2027-01-29', 10, 25, 'EA'],
    ['S20', 'Reservdelslager Teststad', '2026-11-22', 'XR-7720', '', 'Gummimatta', '2027-06-25', 10, 10, 'EA'],
  ].map((r, i) => [i + 1, r[0], r[1], '700123', 'IP Industriprodukter (test)*', d(r[2]), r[3], r[4], r[5], d(r[6]), '', r[7], r[8], r[9], d(r[2]), d(r[6]), '']);
  const ws = XLSX.utils.aoa_to_sheet([header, ...data], { cellDates: true });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Forecast');
  write('Forecast_export_700123.xlsx', XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

// ---- Bred prognos: en kolumn per vecka, år byts efter v52
{
  const weeks = ['v49', 'v50', 'v51', 'v52', 'v1', 'v2', 'v3', 'v4'];
  const rows = [
    ['Prognos'],
    ['Kund', 'Bruksgjuteriet AB'],
    ['Kundnummer', '6020'],
    ['Prognosdatum', '2026-11-23'],
    [],
    ['Artikelnummer', 'Benämning', 'Enhet', ...weeks],
    ['BG-300', 'Formsand-ram', 'st', 20, 20, 0, 0, 25, 25, 25, 25],
    ['BG-310', 'Kärnlåda liten', 'st', 0, 5, 0, 0, 0, 5, 0, 5],
    ['SH-20015', 'Slangklämma 32', 'st', 50, 0, 50, 0, 50, 0, 50, 0],
    ['Summa', '', '', 70, 25, 50, 0, 75, 30, 75, 30],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Prognos');
  write('Prognos_veckor_Bruksgjuteriet.xlsx', XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

// ---------------------------------------------------------------- Okänt format (ska stoppas)
write('Prislista_ritning_rev3.dwg', Buffer.concat([Buffer.from('AC1032'), Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 256))]));

fs.writeFileSync(path.join(OUT, 'README.md'), `# Exempelfiler (testdata)

Skapas med \`npm run samples\`. Alla namn och artiklar är påhittade.

| Fil | Format | Visar |
|---|---|---|
| Beställning 40-2191 Ståhlbergs.pdf | PDF | Orderhuvud + 6 rader, en rad saknar pris → avvikelse |
| Avrop_december_Nordverk.xlsx | Excel | Huvud ovanför tabellen, summeringsrad ignoreras |
| Orderlista_Kvarnby.xls | Excel (äldre .xls) | Två ordrar i samma tabell, en rad saknar pris |
| Ordrar_Vanerns_Plat.csv | CSV | Semikolon och svenska decimaler |
| Order_40-2186_Lindo.xml | XML | Nästlad kund och rader |
| ORDERS_D96A_2611.edi | EDIFACT | ORDERS D96A |
| Order_40-2190_Bergsmek.txt | Text | E-postbeställning, leveransdatum före orderdatum → hög avvikelse |
| Prislista_ritning_rev3.dwg | Okänt | Stoppas vid steget Format |
| Prognos_4711_20261113.xml | Prognos, XML (Monitor FORECAST401) | Första prognosen från kund 4711 |
| Prognos_4711_20261120.xml | Prognos, XML | Nästa version: ökning, ny och borttagen artikel, försenad rad → jämförelse |
| Leveransplan_90017_Sjovik.pdf | Prognos, PDF | Leveransplan med artikelsummor, en summa stämmer inte, en rad försenad |
| Forecast_export_700123.xlsx | Prognos, Excel | Lång tabell med föregående antal, två mottagare, kund saknas i filen |
| Prognos_veckor_Bruksgjuteriet.xlsx | Prognos, Excel | En kolumn per vecka, årsskifte efter v52 |
`);
console.log('Klart →', path.relative(process.cwd(), OUT) || OUT);
