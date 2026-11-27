// Tolkningskön: filer och inklistrad text skickas en i taget till servern.
// Stegen animeras medan servern arbetar och ersätts sedan av serverns svar.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, guessFormat } from './lib.js';

const STEPS = ['read', 'format', 'extract', 'match', 'validate'];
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
    patch(next.id, { state: 'running', steps: { read: 'running' } });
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
        });
        onImported?.(result);
      })
      .catch((err) => patch(next.id, { state: 'error', error: err.message, steps: { read: 'error' } }))
      .finally(() => {
        clearInterval(timer);
        busy.current = false;
        setItems((list) => [...list]); // trigga nästa i kön
      });
  }, [items, onImported]);

  /** Uppdatera en order i ett resultat (t.ex. efter "Skapa order"). */
  const updateResultOrder = (itemId, index, order) =>
    patch(itemId, (it) => ({ result: { ...it.result, orders: it.result.orders.map((o, k) => (k === index ? { ...o, ...order } : o)) } }));

  return { items, options, setOptions, enqueueFiles, enqueueText, remove, clearDone, updateResultOrder };
}
