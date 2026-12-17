# Pyodide 314.0.8

Python compiled to WebAssembly, so the `receipts` Python package runs inside the browser.
Hosted here instead of loaded from a CDN, so the app makes no requests to other sites
and works offline.

- Source: the official npm package, `https://registry.npmjs.org/pyodide/-/pyodide-314.0.8.tgz`
- Integrity: `sha512-74Wq1kXOC+CCEzAfxuRAO701nAcCMLjf8NrwvWpu8S41dVMXwXmLQ05dYB+F4e46AdnGo0oq7YHSVUpHsoarLQ==`
- Licence: Mozilla Public License 2.0, https://github.com/pyodide/pyodide
- Files kept: the runtime only (`pyodide.mjs`, `pyodide.asm.mjs`, `pyodide.asm.wasm`,
  `python_stdlib.zip`, `pyodide-lock.json`). No extra packages are needed: the engine uses
  only the standard library.
