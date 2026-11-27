// Tolkningspipeline: Läser → Format → Extraherar → Matchar → Validerar.
// Varje fil ger ett resultat med status per steg, så att gränssnittet kan
// visa exakt var en fil stannade.
import path from 'node:path';
import { PDFParse } from 'pdf-parse';
import { parseSpreadsheet } from './spreadsheet.js';
import { parseXml } from './xml.js';
import { parseText, looksDelimited } from './text.js';
import { parseEdifact, looksLikeEdifact } from './edifact.js';
import { finalizeOrder } from './normalize.js';
import * as XLSX from 'xlsx';
import {
  looksLikeForecastXml, parseForecastXml, parseForecastWorkbook, looksLikeForecastText, parseForecastText, finalizeForecast,
} from './forecast.js';

export const STEPS = ['read', 'format', 'extract', 'match', 'validate'];

export const FORMATS = {
  pdf: { label: 'PDF', exts: ['.pdf'] },
  excel: { label: 'Excel', exts: ['.xlsx', '.xls', '.xlsm', '.ods'] },
  csv: { label: 'CSV', exts: ['.csv', '.tsv'] },
  xml: { label: 'XML', exts: ['.xml'] },
  edifact: { label: 'EDIFACT', exts: ['.edi', '.edifact', '.ord'] },
  text: { label: 'Text', exts: ['.txt', '.text'] },
};

/** Avgör format utifrån filändelse och innehåll (magiska bytes). */
export function detectFormat(fileName, buffer) {
  const ext = path.extname(fileName).toLowerCase();
  const head = buffer.subarray(0, 8);
  if (head.toString('latin1', 0, 5) === '%PDF-') return 'pdf';
  if (head[0] === 0x50 && head[1] === 0x4b && FORMATS.excel.exts.includes(ext)) return 'excel'; // zip (xlsx/ods)
  if (head.readUInt32BE(0) === 0xd0cf11e0) return 'excel'; // OLE2 (.xls)
  const found = Object.entries(FORMATS).find(([, f]) => f.exts.includes(ext))?.[0];
  if (found && found !== 'pdf' && found !== 'excel') {
    const text = decode(buffer).trimStart();
    if (looksLikeEdifact(text)) return 'edifact';
    if (text.startsWith('<')) return 'xml';
    if (found === 'text' && looksDelimited(text)) return 'csv';
    return found;
  }
  if (found) return found;
  // Okänd ändelse – försök känna igen textinnehåll
  if (!isProbablyText(buffer)) return null;
  const text = decode(buffer).trimStart();
  if (looksLikeEdifact(text)) return 'edifact';
  if (text.startsWith('<?xml') || text.startsWith('<')) return 'xml';
  if (looksDelimited(text)) return 'csv';
  return 'text';
}

function isProbablyText(buffer) {
  const sample = buffer.subarray(0, 2048);
  let bad = 0;
  for (const b of sample) if (b === 0 || (b < 9) || (b > 13 && b < 32)) bad++;
  return sample.length > 0 && bad / sample.length < 0.02;
}

/** UTF-8 med fallback till Windows-1252 (vanligt i äldre svenska system). */
function decode(buffer) {
  const utf8 = buffer.toString('utf8');
  if (!utf8.includes('�')) return utf8.replace(/^﻿/, '');
  return new TextDecoder('windows-1252').decode(buffer);
}

async function extractPdfText(buffer) {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return result.text;
  } finally {
    await parser.destroy();
  }
}

/**
 * Tolkar inklistrad text (XML, EDIFACT, CSV/TSV eller fritext).
 * Formatet känns igen på innehållet om det inte anges.
 */
export function parseTextInput({ content, name = 'Inklistrad text', forceFormat = null, kind = 'auto' }) {
  const text = String(content ?? '');
  let format = forceFormat;
  if (!format || format === 'auto') {
    const t = text.trimStart();
    format = looksLikeEdifact(t) ? 'edifact' : t.startsWith('<') ? 'xml' : looksDelimited(t) ? 'csv' : 'text';
  }
  return parseFile({ fileName: name, buffer: Buffer.from(text, 'utf8'), forceFormat: format, kind });
}

/**
 * Tolkar en fil. `forceFormat` kan sättas från gränssnittet (Tolkningsmall).
 * Returnerar { format, formatLabel, status, steps, failedStep, message, orders, rawPreview }.
 */
export async function parseFile({ fileName, buffer, forceFormat = null, kind = 'auto' }) {
  const steps = Object.fromEntries(STEPS.map((s) => [s, 'pending']));
  const result = { fileName, size: buffer.length, format: null, formatLabel: 'Okänt', kind: 'order', status: 'done', steps, failedStep: null, message: null, orders: [], forecasts: [], rawPreview: null };
  const fail = (step, message) => {
    steps[step] = 'error';
    STEPS.slice(STEPS.indexOf(step) + 1).forEach((s) => (steps[s] = 'skipped'));
    return Object.assign(result, { status: 'stopped', failedStep: step, message });
  };

  if (!buffer?.length) return fail('read', 'Filen är tom.');
  steps.read = 'ok';

  const format = forceFormat && FORMATS[forceFormat] ? forceFormat : detectFormat(fileName, buffer);
  if (!format) return fail('format', 'Formatet kunde inte identifieras. Filen behöver hanteras manuellt.');
  result.format = format;
  result.formatLabel = FORMATS[format].label;
  steps.format = 'ok';

  // kind: 'auto' känner igen prognoser på innehållet, 'forecast' tvingar prognos,
  // 'order' tvingar order.
  const wantForecast = (detected) => kind === 'forecast' || (kind === 'auto' && detected);
  let rawOrders;
  let rawForecasts = null;
  try {
    switch (format) {
      case 'pdf': {
        const text = await extractPdfText(buffer);
        result.rawPreview = text.slice(0, 20000);
        if (!text.trim()) return fail('extract', 'PDF:en saknar textlager (skannad bild). OCR krävs.');
        if (wantForecast(looksLikeForecastText(text))) rawForecasts = parseForecastText(text);
        else rawOrders = parseText(text);
        break;
      }
      case 'excel': {
        const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
        if (kind !== 'order') rawForecasts = parseForecastWorkbook(wb, { sheetHint: kind === 'forecast' });
        if (!rawForecasts) rawOrders = parseSpreadsheet(buffer);
        break;
      }
      case 'csv': {
        const text = decode(buffer);
        result.rawPreview = text.slice(0, 20000);
        if (kind !== 'order') rawForecasts = parseForecastWorkbook(XLSX.read(text, { type: 'string', raw: true }), { sheetHint: kind === 'forecast' });
        if (!rawForecasts) rawOrders = parseSpreadsheet(text, { type: 'string' });
        break;
      }
      case 'xml': {
        const text = decode(buffer);
        result.rawPreview = text.slice(0, 20000);
        if (wantForecast(looksLikeForecastXml(text))) rawForecasts = parseForecastXml(text);
        else rawOrders = parseXml(text);
        break;
      }
      case 'edifact': {
        const text = decode(buffer);
        result.rawPreview = text.slice(0, 20000);
        rawOrders = parseEdifact(text);
        break;
      }
      default: {
        const text = decode(buffer);
        result.rawPreview = text.slice(0, 20000);
        if (wantForecast(looksLikeForecastText(text))) rawForecasts = parseForecastText(text);
        else rawOrders = parseText(text);
      }
    }
  } catch (err) {
    return fail('extract', `Filen kunde inte läsas: ${err.message}`);
  }
  steps.extract = 'ok';

  if (rawForecasts) {
    result.kind = 'forecast';
    const found = rawForecasts.filter((f) => f.lines.length);
    if (!found.length) return fail('match', 'Filen ser ut som en prognos men inga rader med artikel, datum och antal hittades.');
    steps.match = 'ok';
    result.forecasts = found.map((f) => ({ ...finalizeForecast(f), source: result.formatLabel, fileName }));
    steps.validate = result.forecasts.some((f) => f.status === 'deviation') ? 'warning' : 'ok';
    return result;
  }

  if (!rawOrders.length) return fail('match', 'Hittade inga ordrar eller orderrader i filen. Kontrollera kolumnrubriker eller format.');
  steps.match = 'ok';

  result.orders = rawOrders.map((o) => ({ ...finalizeOrder(o), source: result.formatLabel, fileName }));
  steps.validate = result.orders.some((o) => o.warnings.length) ? 'warning' : 'ok';
  return result;
}
