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
`);
console.log('Klart →', path.relative(process.cwd(), OUT) || OUT);
