// Runs the Python engine (the receipts package) in Pyodide, off the main thread.
// Everything stays in this tab: the only requests are for this site's own files.
import { loadPyodide } from '../vendor/pyodide/pyodide.mjs';

const MODULES = ['__init__', '_unicode', 'times', 'fmt', 'parse', 'stats', 'sample', 'web'];
const here = p => new URL(p, import.meta.url).href;

const ready = (async () => {
  const py = await loadPyodide({ indexURL: here('../vendor/pyodide/') });
  py.FS.mkdirTree('/home/pyodide/receipts');
  await Promise.all(MODULES.map(async m => {
    const res = await fetch(here(`../receipts/${m}.py`));
    if (!res.ok) throw new Error(`Couldn't load ${m}.py`);
    py.FS.writeFile(`/home/pyodide/receipts/${m}.py`, await res.text());
  }));
  py.runPython('import sys; sys.path.insert(0, "/home/pyodide")');
  return py.pyimport('receipts.web');
})();

const ops = {
  ping: async () => ({ ok: true }),
  open: async ({ files }) => {
    const web = await ready;
    for (const f of files) web.add_file(f.name, new Uint8Array(f.buffer));
    return JSON.parse(web.open_files());
  },
  sample: async () => JSON.parse((await ready).open_sample()),
  report: async ({ period, anon }) => JSON.parse((await ready).report(period, anon)),
};

self.onmessage = async ({ data: { id, op, args } }) => {
  try {
    self.postMessage({ id, result: await ops[op](args || {}) });
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e).split('\n').filter(Boolean).pop() });
  }
};
