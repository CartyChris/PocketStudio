// React Native (web) template: runs the template through the real assembler + sandboxed preview frame, against a REAL
// react-native-web bundled locally (the CDN is not reachable from the test machine). Needs: npm i react-native-web@0.21.2 in RNW_DIR.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import { serve } from './serve.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
const RNW_DIR = process.env.RNW_DIR || '/home/claude/work/rnw';
if (!existsSync(join(RNW_DIR, 'node_modules', 'react-native-web'))) { console.log('SKIP react-native-web is not installed in ' + RNW_DIR); process.exit(0); }
let pass = 0, fail = 0; const fails = [];
const check = (n, ok, d) => { ok ? pass++ : (fail++, fails.push(n)); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d !== undefined ? '  -> ' + String(d).replace(/\s+/g, ' ').slice(0, 300) : '')); };

mkdirSync(join(out, 'rn'), { recursive: true });
const req = createRequire(join(RNW_DIR, 'package.json'));
const rnwKeys = Object.keys(req('react-native-web')).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k) && k !== 'default');
const reactKeys = Object.keys(req('react')).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k) && k !== 'default');
const entry = join(out, 'rn', 'core-entry.js');
writeFileSync(entry, "import React from 'react'; import * as ReactDOM from 'react-dom'; import * as Client from 'react-dom/client'; import * as J from 'react/jsx-runtime'; import * as JD from 'react/jsx-dev-runtime'; import * as RNW from 'react-native-web'; export { React, ReactDOM, Client, J, JD, RNW };");
await build({ entryPoints: [entry], bundle: true, format: 'esm', outfile: join(out, 'rn', 'core.js'), nodePaths: [join(RNW_DIR, 'node_modules')], alias: { react: join(RNW_DIR, 'node_modules', 'react'), 'react-dom': join(RNW_DIR, 'node_modules', 'react-dom'), 'react-native-web': join(RNW_DIR, 'node_modules', 'react-native-web') },  logLevel: 'error', define: { 'process.env.NODE_ENV': '"development"', __DEV__: 'true' }, loader: { '.js': 'jsx' } });
const CORE = 'https://esm.sh/__pfcore.js';
const mods = {
  react: `import { React } from '${CORE}'; export default React; export const {${reactKeys.join(',')}} = React;`,
  'jsx-runtime': `import { J, JD } from '${CORE}'; export const jsx = J.jsx, jsxs = J.jsxs, Fragment = J.Fragment, jsxDEV = JD.jsxDEV; export default J;`,
  'react-dom-client': `import { Client } from '${CORE}'; export const {createRoot, hydrateRoot} = Client; export default Client;`,
  rnw: `import { RNW } from '${CORE}'; export const {${rnwKeys.join(',')}} = RNW; export default RNW;`
};

const srv = await serve([['/vendor/', join(root, 'public', 'vendor') + '/'], ['/', out + '/']]);
const base = 'http://127.0.0.1:' + srv.address().port;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 420, height: 800 } });
const requested = [];
await page.route('https://esm.sh/**', async (route) => {
  const u = new URL(route.request().url()).pathname; requested.push(u);
  const key = u === '/__pfcore.js' ? 'core' : /^\/react@[^/]+\/jsx-(dev-)?runtime/.test(u) ? 'jsx-runtime' : /^\/react-dom@[^/]+\/client/.test(u) ? 'react-dom-client' : /^\/react@[^/]+$/.test(u) ? 'react' : /^\/react-native-web@[^/]+$/.test(u) ? 'rnw' : null;
  const h = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/javascript' };
  if (!key) return route.fulfill({ status: 404, body: 'not mocked: ' + u, headers: h });
  return route.fulfill({ status: 200, body: key === 'core' ? readFileSync(join(out, 'rn', 'core.js')) : mods[key], headers: h });
});
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(base + '/index.html');
await page.waitForFunction(() => window.H_READY);
const frame = () => page.frame({ url: /about:srcdoc/ }) || page.frames()[1];
const waitFor = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch { /* navigating */ } await page.waitForTimeout(100); } return null; };

// the real template files, as the app would load them
const { build: _b } = await import('esbuild');
await _b({ stdin: { contents: "export { TEMPLATES } from './lib/templates/bundle.generated';", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'tpl-bundle.mjs'), logLevel: 'silent' });
const { TEMPLATES } = await import(join(out, 'tpl-bundle.mjs'));
const t = TEMPLATES.find((x) => x.id === 'react-native');
check('template exists with package.json, index.html and src/', !!t && !!t.files['package.json'] && !!t.files['src/App.tsx'], t && Object.keys(t.files).join(','));
const r = await page.evaluate((f) => window.H.run(f), t.files);
check('detected as a web app', r && r.kind === 'web', JSON.stringify(r && { kind: r.kind, page: r.page }));
check('"react-native" maps to react-native-web', r && /react-native-web@0\.21\.2/.test(r.imports['react-native'] || ''), JSON.stringify(r && r.imports));
check('react is pinned from package.json', r && /react@19\.1\.0/.test(r.imports['react'] || ''), r && r.imports.react);
if (process.env.RN_DEBUG) { await page.waitForTimeout(3000); console.log(JSON.stringify(await page.evaluate(() => window.H.logs())), requested.join(' ')); }
const ok = await waitFor(async () => (await frame().textContent('body')).includes('Native Notes'));
check('the React Native screen renders', !!ok, await frame().textContent('body').catch(() => 'no frame'));
check('Platform.OS is "web" and the counter shows 1 to do', !!(await waitFor(async () => /1 to do · running on web/.test(await frame().textContent('body')))));
await frame().fill('input[aria-label="New note"]', 'Ship it');
await frame().click('[role=button]:has-text("Add")');
check('adding a note works (TextInput + Pressable + FlatList)', !!(await waitFor(async () => /Ship it/.test(await frame().textContent('body')) && /2 to do/.test(await frame().textContent('body')))));
await frame().click('[role=checkbox]:has-text("Ship it")');
check('tapping a note toggles it (aria-checked)', !!(await waitFor(async () => /1 to do/.test(await frame().textContent('body')) && (await frame().getAttribute('[role=checkbox]:has-text("Ship it")', 'aria-checked')) === 'true')));
if (process.env.RN_DEBUG) console.log(await frame().$eval('[role=checkbox]:has-text("Ship it")', (e) => e.outerHTML.slice(0, 400)));
await page.evaluate(() => { const f = document.getElementById('f'); f.style.width = '390px'; f.style.height = '700px'; });
await page.waitForTimeout(300);
await page.screenshot({ path: join(out, 'shot-rn.png') });
const logs = await page.evaluate(() => window.H.logs());
check('no console errors in the frame', !logs.some((l) => l.level === 'error'), JSON.stringify(logs.filter((l) => l.level === 'error')));
check('no uncaught page errors', errs.length === 0, errs.join(' | '));
await browser.close(); srv.close();
console.log('\nReact Native (web): ' + pass + ' passed, ' + fail + ' failed' + (fails.length ? '\n  failing: ' + fails.join(' | ') : ''));
process.exit(fail ? 1 : 0);
