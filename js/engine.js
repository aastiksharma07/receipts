// Talks to the Python engine running in a Web Worker (see engine-worker.js).
let worker = null, seq = 0, warm = false;
const pending = new Map();

function start() {
  if (worker) return;
  worker = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data: { id, result, error } }) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    error ? p.reject(new Error(error)) : p.resolve(result);
  };
  worker.onerror = e => {
    for (const p of pending.values()) p.reject(new Error(e.message || "The Python engine couldn't start."));
    pending.clear();
    worker = null;
  };
}

function call(op, args, transfer = []) {
  start();
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, op, args }, transfer);
  });
}

// Whether the engine has already started, so the page can say "starting Python" only when it hasn't.
export const isWarm = () => warm;
export const prepare = () => call('ping').then(r => (warm = true, r));
export const openFiles = files => call('open', { files }, files.map(f => f.buffer)).then(r => (warm = true, r));
export const openSample = () => call('sample').then(r => (warm = true, r));
export const report = (period, anon) => call('report', { period, anon });
