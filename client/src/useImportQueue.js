// Tolkningskön: filer och inklistrad text skickas en i taget till servern.
// Stegen animeras medan servern arbetar och ersätts sedan av serverns svar.
// Sista steget (validate) jämför prognosen med kundens förra prognos.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, guessFormat } from './lib.js';

export const STEPS = ['read', 'format', 'extract', 'match', 'validate'];

/** Hur långt en fil i kön har kommit, 0–1. */
export function itemProgress(it) {
  if (['done', 'stopped', 'error'].includes(it.state)) return 1;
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
  const [options, setOptions] = useState({ customer: '', format: 'auto', mode: 'review', kind: 'auto' });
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

    const { customer, format, mode, kind } = next.options;
    const call = next.kind === 'file'
      ? api.importFile(next.file, { customer, format: format === 'auto' ? '' : format, mode, kind })
      : api.importText({ content: next.content, name: next.name, format, customer, mode, kind });

    call
      .then((res) => {
        const result = res.results[0];
        patch(next.id, {
          state: result.status === 'stopped' ? 'stopped' : 'done',
          steps: result.steps,
          label: (result.formatLabel || next.label).toUpperCase(),
          result,
          finishedAt: Date.now(),
        });
        onImported?.(result);
      })
      .catch((err) => patch(next.id, { state: 'error', error: err.message, steps: { read: 'error' }, finishedAt: Date.now() }))
      .finally(() => {
        clearInterval(timer);
        busy.current = false;
        setItems((list) => [...list]); // trigga nästa i kön
      });
  }, [items, onImported]);

  /** Uppdatera en order i ett resultat (t.ex. efter "Skapa order"). */
  const updateResultOrder = (itemId, index, order) =>
    patch(itemId, (it) => ({ result: { ...it.result, orders: it.result.orders.map((o, k) => (k === index ? { ...o, ...order } : o)) } }));

  /** Uppdatera en prognos i ett resultat (t.ex. efter "Godkänn prognosen"). */
  const updateResultForecast = (itemId, index, forecast) =>
    patch(itemId, (it) => ({ result: { ...it.result, forecasts: it.result.forecasts.map((f, k) => (k === index ? { ...f, ...forecast } : f)) } }));

  return { items, options, setOptions, enqueueFiles, enqueueText, remove, clearDone, updateResultOrder, updateResultForecast };
}
