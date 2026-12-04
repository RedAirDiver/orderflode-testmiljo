// Tolkningskön: filer och inklistrad text skickas en i taget till servern.
// Stegen animeras medan servern arbetar och ersätts sedan av serverns svar.
// Sista steget (validate) jämför prognosen med kundens förra prognos.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, guessFormat } from './lib.js';

export const STEPS = ['read', 'format', 'extract', 'match', 'validate'];
/** Tillstånd där filen är färdigbehandlad i kön. */
export const FINISHED = ['done', 'stopped', 'error', 'duplicate', 'confirm', 'skipped'];

/** Hur långt en fil i kön har kommit, 0–1. */
export function itemProgress(it) {
  if (FINISHED.includes(it.state)) return 1;
  if (it.state !== 'running') return 0;
  const ok = STEPS.filter((s) => it.steps[s] === 'ok').length;
  return Math.min(0.95, (ok + 0.5) / STEPS.length);
}

/** Index för steget som pågår (eller stoppade) i en fil. */
export function currentStep(it) {
  const i = STEPS.findIndex((s) => it.steps[s] === 'running' || it.steps[s] === 'error');
  return i < 0 ? null : i;
}
let seq = 0;

export function useImportQueue({ onImported } = {}) {
  const [items, setItems] = useState([]);
  const [options, setOptions] = useState({ customer: '', format: 'auto', mode: 'review' });
  const busy = useRef(false);

  const patch = (id, p) => setItems((list) => list.map((it) => (it.id === id ? { ...it, ...(typeof p === 'function' ? p(it) : p) } : it)));

  const enqueueFiles = useCallback((files) => {
    setItems((list) => [
      ...list,
      ...files.map((file) => ({
        id: ++seq, kind: 'file', file, name: file.name, size: file.size,
        label: guessFormat(file.name), state: 'queued', steps: {}, result: null, options: { ...options },
      })),
    ]);
  }, [options]);

  const enqueueText = useCallback(({ content, name, format }) => {
    setItems((list) => [
      ...list,
      {
        id: ++seq, kind: 'text', content, name: name || 'Inklistrad text', size: new Blob([content]).size,
        label: format && format !== 'auto' ? format.toUpperCase() : 'TEXT', state: 'queued', steps: {}, result: null,
        options: { ...options, format: format || 'auto' },
      },
    ]);
  }, [options]);

  /** Läs in en fil som redan fanns, efter att användaren valt det. */
  const importAgain = (id) => patch(id, (it) => ({
    state: 'queued', steps: {}, result: null, error: null, startedAt: null, finishedAt: null,
    duplicateOf: it.result?.duplicate ?? null, options: { ...it.options, duplicates: 'import' },
  }));
  /** Hoppa över en fil som redan fanns. */
  const skip = (id) => patch(id, { state: 'skipped', skipReason: 'duplicate' });
  /** Användaren har tryckt OK: läs in och ta bort kundens äldsta prognos. */
  const confirmReplace = (id) => patch(id, (it) => ({
    state: 'queued', steps: {}, error: null, startedAt: null, finishedAt: null,
    confirmed: it.result?.replacement ?? null, result: null, options: { ...it.options, replace: 'confirm' },
  }));
  /** Användaren avbröt: filen läses inte in och inget tas bort. */
  const cancelReplace = (id) => patch(id, { state: 'skipped', skipReason: 'replace' });

  const remove = (id) => setItems((list) => list.filter((it) => it.id !== id || it.state === 'running'));
  const clearDone = () => setItems((list) => list.filter((it) => ['queued', 'running'].includes(it.state)));

  useEffect(() => {
    if (busy.current) return;
    const next = items.find((it) => it.state === 'queued');
    if (!next) return;
    busy.current = true;

    let i = 0;
    patch(next.id, { state: 'running', steps: { read: 'running' }, startedAt: Date.now() });
    const timer = setInterval(() => {
      i = Math.min(i + 1, STEPS.length - 2);
      patch(next.id, { steps: Object.fromEntries(STEPS.map((s, k) => [s, k < i ? 'ok' : k === i ? 'running' : 'pending'])) });
    }, 280);

    const { customer, format, mode, duplicates, replace } = next.options;
    const call = next.kind === 'file'
      ? api.importFile(next.file, { customer, format: format === 'auto' ? '' : format, mode, duplicates, replace })
      : api.importText({ content: next.content, name: next.name, format, customer, mode, duplicates, replace });

    call
      .then((res) => {
        const result = res.results[0];
        // Redan inläst och inte sparad: användaren väljer att hoppa över eller läsa in igen
        const duplicate = Boolean(result.duplicate && !result.saved && mode !== 'dryrun' && result.status !== 'stopped');
        // Kundens äldsta prognos skulle tas bort: användaren bekräftar i en dialogruta
        const confirm = Boolean(!duplicate && result.replacement && !result.saved && mode !== 'dryrun' && result.status !== 'stopped');
        patch(next.id, {
          state: result.status === 'stopped' ? 'stopped' : duplicate ? 'duplicate' : confirm ? 'confirm' : 'done',
          steps: result.steps,
          label: (result.formatLabel || next.label).toUpperCase(),
          result,
          finishedAt: Date.now(),
        });
        if (!duplicate && !confirm) onImported?.(result);
      })
      .catch((err) => patch(next.id, { state: 'error', error: err.message, steps: { read: 'error' }, finishedAt: Date.now() }))
      .finally(() => {
        clearInterval(timer);
        busy.current = false;
        setItems((list) => [...list]); // trigga nästa i kön
      });
  }, [items, onImported]);

  /** Uppdatera en prognos i ett resultat (t.ex. efter "Godkänn prognosen"). */
  const updateResultForecast = (itemId, index, forecast) =>
    patch(itemId, (it) => ({ result: { ...it.result, forecasts: it.result.forecasts.map((f, k) => (k === index ? { ...f, ...forecast } : f)) } }));

  return { items, options, setOptions, enqueueFiles, enqueueText, remove, clearDone, importAgain, skip, confirmReplace, cancelReplace, updateResultForecast };
}
