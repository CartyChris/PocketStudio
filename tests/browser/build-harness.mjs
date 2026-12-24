// Bundles the harness and React mocks (real React 19 from node_modules, served at esm.sh URLs).
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
mkdirSync(join(out, 'esm'), { recursive: true });
await build({ entryPoints: [join(here, 'harness-entry.ts')], bundle: true, format: 'esm', outfile: join(out, 'harness.js'), target: 'es2022', logLevel: 'warning',
  define: { 'process.env.NODE_ENV': '"development"' }, external: [] });
writeFileSync(join(out, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"></head><body><iframe id="f" style="width:800px;height:600px"></iframe><script type="module" src="/harness.js"></script></body></html>');
// React mocks: one core bundle (single React instance, like esm.sh's shared deps)
// plus thin per-URL modules that re-export from it.
const R = 'Children,Component,Fragment,Profiler,PureComponent,StrictMode,Suspense,cloneElement,createContext,createElement,createRef,forwardRef,isValidElement,lazy,memo,startTransition,use,useActionState,useCallback,useContext,useDebugValue,useDeferredValue,useEffect,useId,useImperativeHandle,useInsertionEffect,useLayoutEffect,useMemo,useOptimistic,useReducer,useRef,useState,useSyncExternalStore,useTransition,version';
const coreEntry = join(out, 'esm', '_core.js');
writeFileSync(coreEntry, "import React from 'react'; import * as Client from 'react-dom/client'; import * as J from 'react/jsx-runtime'; import * as JD from 'react/jsx-dev-runtime'; export { React, Client, J, JD };");
await build({ entryPoints: [coreEntry], bundle: true, format: 'esm', outfile: join(out, 'esm', 'core.js'), logLevel: 'warning', define: { 'process.env.NODE_ENV': '"development"' }, nodePaths: [join(root, 'node_modules')] });
const CORE = 'https://esm.sh/__pfcore.js';
writeFileSync(join(out, 'esm', 'react.js'), `import { React } from '${CORE}'; export default React; export const {${R}} = React;`);
writeFileSync(join(out, 'esm', 'jsx-runtime.js'), `import { J } from '${CORE}'; export const jsx = J.jsx, jsxs = J.jsxs, Fragment = J.Fragment; export default J;`);
writeFileSync(join(out, 'esm', 'jsx-dev-runtime.js'), `import { JD } from '${CORE}'; export const jsxDEV = JD.jsxDEV, Fragment = JD.Fragment; export default JD;`);
writeFileSync(join(out, 'esm', 'react-dom-client.js'), `import { Client } from '${CORE}'; export const createRoot = Client.createRoot, hydrateRoot = Client.hydrateRoot; export default Client;`);
console.log('harness built');
