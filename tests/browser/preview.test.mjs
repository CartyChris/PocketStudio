// Browser tests for the preview engine (no UI). Exit code is non-zero on failure.
import { chromium } from 'playwright';
import { serve } from './serve.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import zlib from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
let pass = 0, fail = 0; const fails = [];
const check = (name, ok, detail) => { ok ? pass++ : (fail++, fails.push(name)); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  -> ' + String(detail).replace(/\s+/g, ' ').slice(0, 260) : '')); };
async function safe(name, fn) { try { await fn(); } catch (e) { fail++; fails.push(name); console.log('FAIL ' + name + ' (threw) -> ' + String(e.message).split('\n').slice(0, 3).join(' | ')); } }

function png(w, h, rgb) {
  const T = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const bin = (id, size, mime) => ({ bin: true, id, size, mime });

const srv = await serve([['/vendor/', join(root, 'public', 'vendor') + '/'], ['/', out + '/']]);
const base = 'http://127.0.0.1:' + srv.address().port;
const browser = await chromium.launch();
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.route('https://esm.sh/**', async (route) => {
  const u = new URL(route.request().url()).pathname;
  const file = /^\/react@[^/]+\/jsx-runtime/.test(u) ? 'jsx-runtime.js' : /^\/react@[^/]+\/jsx-dev-runtime/.test(u) ? 'jsx-dev-runtime.js'
    : /^\/react-dom@[^/]+\/client/.test(u) ? 'react-dom-client.js' : /^\/react@[^/]+$/.test(u) ? 'react.js' : u === '/__pfcore.js' ? 'core.js' : null;
  if (!file) return route.fulfill({ status: 404, body: 'not mocked: ' + u, headers: { 'Access-Control-Allow-Origin': '*' } });
  // Bare "react" inside the mocks resolves through the page's import map, as on esm.sh.
  return route.fulfill({ status: 200, body: readFileSync(join(out, 'esm', file)), headers: { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' } });
});
await page.goto(base + '/index.html');
await page.waitForFunction(() => window.H_READY);
const logo = png(24, 12, [240, 80, 120]);
await page.evaluate((b64) => window.H.putBlob('png1', b64, 'image/png'), logo.toString('base64'));
const frame = () => page.frame({ url: /about:srcdoc/ }) || page.frames()[1];
const waitFor = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch { /* frame navigating */ } await page.waitForTimeout(100); } return null; };
const logs = () => page.evaluate(() => window.H.logs());

const WEB = {
  'index.html': '<!doctype html>\n<html>\n<head>\n<link rel="stylesheet" href="css/main.css">\n</head>\n<body>\n<img id="logo" src="img/logo.png">\n<p id="out"></p>\n<script src="app.js"></script>\n<script>\nvar inl = 1;\npfIntentionalInline();\n</script>\n<form id="fm"><input name="q"><button id="sb">go</button></form>\n<a id="ab" href="about.html">About</a> <a id="ex" href="https://example.com/">ext</a>\n</body>\n</html>\n',
  'about.html': '<!doctype html><html><body><h1 id="t">About</h1></body></html>',
  'css/main.css': '@import "theme.css";\nbody{color:rgb(1,2,3)}',
  'css/theme.css': 'body{background-image:url(../img/logo.png)}',
  'app.js': "fetch('data/x.json').then(r=>r.json()).then(j=>{document.getElementById('out').textContent='n='+j.n});\nlocalStorage.setItem('k','v');\npfIntentionalApp();\n",
  'data/x.json': '{"n":7}',
  'img/logo.png': bin('png1', logo.length, 'image/png')
};

await safe('classic multi-file site', async () => {
  const r = await page.evaluate((f) => window.H.run(f), WEB);
  check('web target detected', r && r.kind === 'web' && r.page === 'index.html', JSON.stringify(r));
  await waitFor(async () => (await frame().textContent('#out')) === 'n=7');
  const f = frame();
  check('fetch() of a project JSON file', (await f.textContent('#out')) === 'n=7');
  check('<img> resolves to the stored Blob', (await f.$eval('#logo', (i) => i.naturalWidth)) === 24);
  check('CSS @import inlined and url() resolved', (await f.evaluate(() => [getComputedStyle(document.body).color, getComputedStyle(document.body).backgroundImage].join('|'))).startsWith('rgb(1, 2, 3)|url("blob:'));
  // The frame sends its messages in batches, so they may arrive a moment after the page is ready.
  const L = (await waitFor(async () => { const l = await logs(); return l.some((x) => x.loc === 'app.js:3') && l.some((x) => x.loc === 'index.html:12') && l; })) || await logs();
  check('external script error -> app.js:3', L.some((l) => l.loc === 'app.js:3'), JSON.stringify(L.filter((l) => l.level === 'error')));
  check('inline script error -> index.html:12 (page lines preserved)', L.some((l) => l.loc === 'index.html:12'));
  check('localStorage writes reach the studio', (await page.evaluate(() => window.H.kv())).k === 'v');
  await f.click('#sb'); await page.waitForTimeout(200);
  check('unhandled form submit is held and noted', !!(await waitFor(async () => /form was submitted without preventDefault/.test(JSON.stringify(await logs())))) && (await frame().$('#out')) !== null);
  await frame().click('#ab'); await page.waitForTimeout(150);
  check('link to a project page reports navigation', (await page.evaluate(() => window.H.nav())).includes('about.html'));
  await frame().click('#ex'); await page.waitForTimeout(150);
  check('external link is blocked with a note', !!(await waitFor(async () => /Blocked a link to https:\/\/example\.com/.test(JSON.stringify(await logs())))));
  await page.evaluate(() => window.H.eval('6*7'));
  await page.waitForTimeout(150);
  check('console REPL evaluates inside the sandbox', !!(await waitFor(async () => (await logs()).some((l) => l.level === 'result' && l.text === '42'))));
  await page.evaluate(() => window.postMessage({ __pf: 'pf-bridge-v3', type: 'error', text: 'FORGED', file: 'app.js', line: 1 }, '*'));
  await page.waitForTimeout(100);
  check('messages forged by the studio window are ignored', !JSON.stringify(await logs()).includes('FORGED'));
  check('frame cannot reach the parent', await frame().evaluate(() => { try { return parent.document.title + 'LEAK'; } catch (e) { return 'blocked'; } }) === 'blocked');
});

await safe('storage, cookies, history, IndexedDB and popups inside the sandbox', async () => {
  const files = { 'index.html': `<!doctype html><html><body><a id="h" href="#/two">two</a><p id="o"></p><script>
var log = []; onpopstate = function (e) { log.push('pop ' + JSON.stringify(e.state)); }; onhashchange = function () { log.push('hash ' + location.hash); };
sessionStorage.setItem('s', '1'); document.cookie = 'c=2; path=/'; localStorage.name = 'x';
history.pushState({ n: 1 }, '', '/shop'); history.pushState({ n: 2 }, '', '/cart'); history.back();
window.open('https://example.com/pop').focus();
var r = indexedDB.open('db', 1); r.onupgradeneeded = function () { r.result.createObjectStore('s'); };
r.onsuccess = function () { var t = r.result.transaction('s', 'readwrite'); t.objectStore('s').put({ a: 1 }, 'k'); t.oncomplete = function () { document.getElementById('o').textContent = [sessionStorage.s, document.cookie, localStorage.name].join('|'); }; };
</script></body></html>` };
  await page.evaluate((f) => window.H.run(f), files);
  check('storage, cookies and IndexedDB answer', !!(await waitFor(async () => (await frame().textContent('#o')) === '1|c=2|x')), await frame().textContent('#o').catch(() => ''));
  check('history.back() reports the earlier state', !!(await waitFor(async () => (await frame().evaluate(() => log.join())) === 'pop {"n":1}')), await frame().evaluate(() => log.join()));
  await frame().click('#h');
  check('a #link fires hashchange and shows in location.hash', !!(await waitFor(async () => (await frame().evaluate(() => log.includes('hash #/two') && location.hash === '#/two')))), await frame().evaluate(() => log.join()).catch((e) => e.message));
  await frame().evaluate(() => { log = []; history.pushState(null, '', '#/three'); });
  await page.waitForTimeout(150);
  check('pushState with a # address is silent', (await frame().evaluate(() => location.hash + '|' + log.join())) === '#/three|', await frame().evaluate(() => location.hash + '|' + log.join()));
  check('IndexedDB is kept with the project', !!(await waitFor(async () => Object.keys(await page.evaluate(() => window.H.kv())).some((k) => k.startsWith('@idb/')))));
  check('window.open is offered to the studio', (await page.evaluate(() => window.H.outside())).includes('https://example.com/pop') && /Blocked a link to https:\/\/example\.com\/pop/.test(JSON.stringify(await logs())));
});

await safe('endless loops', async () => {
  await page.evaluate((f) => window.H.run(f), { 'index.html': '<!doctype html><html><body><p id="o"></p><script src="hang.js"></script><script>document.getElementById("o").textContent = "alive"; new Worker("w.js").onmessage = function (e) { document.getElementById("o").textContent += e.data; };</script></body></html>', 'hang.js': 'let n = 0;\n\nwhile (n >= 0) n++;\n', 'w.js': 'let s = 0; for (let i = 0; i < 1000; i++) s += i; postMessage(" worker " + s);' });
  check('an endless loop ends with an error that names the line', !!(await waitFor(async () => (await logs()).some((l) => l.loc === 'hang.js:3' && /This loop ran for 4 seconds/.test(l.text)), 15000)), JSON.stringify(await logs()));
  check('the rest of the page and its worker still run', !!(await waitFor(async () => (await frame().textContent('#o')) === 'alive worker 499500')), await frame().textContent('#o').catch(() => ''));
});

await safe('console, network, performance, recording, live stylesheets', async () => {
  const files = {
    'index.html': '<!doctype html><html><head><link rel="stylesheet" href="a.css"></head><body><canvas id="c" width="64" height="48"></canvas><div id="tall" style="height:4000px"></div><script src="a.js"></script></body></html>',
    'a.css': '#c{width:200px;height:150px}\nbody{color:rgb(1,1,1)}', 'data/list.json': '[1]',
    'a.js': 'console.log({ a: [1, { b: new Map([["k", 2]]) }] });\nconsole.table([{ x: 1 }]);\nfor (let i = 0; i < 5; i++) console.warn("again");\nfetch("data/list.json?api_key=abc", { headers: { Authorization: "Bearer topsecret" } });\nfetch("data/lst.json").catch(() => {});\nlet n = 0; const g = document.getElementById("c").getContext("2d"); (function f() { g.fillStyle = n++ % 2 ? "red" : "blue"; g.fillRect(0, 0, 64, 48); requestAnimationFrame(f); })();\nfunction flood() { for (let i = 0; i < 50000; i++) console.log("f" + i); }'
  };
  await page.evaluate((f) => window.H.run(f, { keep: 'p1' }), files);
  await waitFor(async () => (await logs()).length >= 3);
  const L = await page.evaluate(() => window.H.entries());
  check('objects arrive as trees with the line that logged them', L[0] && L[0].text === '{"a":[1,{"b":Map(1) {"k":2}}]}' && L[0].parts[0].t === 'o' && L[0].loc.file === 'a.js' && L[0].loc.line === 1, JSON.stringify(L[0]));
  check('console.table and repeated lines', L[1] && L[1].kind === 'table' && L.filter((e) => e.text === 'again').reduce((n, e) => n + (e.n || 1), 0) === 5, JSON.stringify(L.slice(1)));
  const N = await waitFor(async () => { const n = await page.evaluate(() => window.H.net()); return n.filter((e) => e.via === 'fetch').length === 2 && n; });
  check('requests are listed: project file, and a missing one with a suggestion', !!N && N.some((e) => e.own === 'file' && e.url === 'data/list.json' && e.ok) && N.some((e) => e.own === 'missing' && /Did you mean data\/list\.json/.test(e.note)), JSON.stringify(N));
  check('no headers or keys in the list', !/topsecret|abc/.test(JSON.stringify(N)));
  await page.evaluate(() => window.H.perf(true));
  const P = await waitFor(async () => (await page.evaluate(() => window.H.perfs())).at(-1), 4000); check('frame rate is measured', !!P && P.fps > 5 && P.worst > 0, JSON.stringify(P)); await page.evaluate(() => window.H.perf(false));
  await frame().evaluate(() => { window.stay = 1; scrollTo(0, 900); }); await page.waitForTimeout(400);
  check('a stylesheet edit is swapped in', await page.evaluate(() => window.H.swapCss({ 'a.css': '#c{width:200px;height:150px}\nbody{color:rgb(2,3,4)}' })) && !!(await waitFor(async () => frame().evaluate(() => getComputedStyle(document.body).color === 'rgb(2, 3, 4)' && window.stay === 1 && document.querySelectorAll('link').length === 1))));
  check('a script edit is not', (await page.evaluate(() => window.H.swapCss({ 'a.js': '1' }))) === false);
  if (await page.evaluate(() => window.H.canRecord())) {
    await page.evaluate(() => window.H.record(true)); await waitFor(async () => (await page.evaluate(() => window.H.rec())).length); await page.waitForTimeout(1500); await page.evaluate(() => window.H.record(false));
    const R = await waitFor(async () => (await page.evaluate(() => window.H.rec())).find((r) => r.state !== 'on')); check('a clip of the canvas is recorded', R && R.state === 'done' && R.size > 500, JSON.stringify(R));
  } else console.log('SKIP this browser cannot record a canvas');
  const at = Date.now(); await frame().evaluate(() => flood()); await page.waitForTimeout(300); const F = await logs();
  check('50,000 logs in one go leave the studio usable', F.length < 1000 && /left out/.test(JSON.stringify(F)) && Date.now() - at < 8000, F.length + ' lines, ' + (Date.now() - at) + ' ms');
  await page.evaluate((f) => window.H.run(f, { keep: 'p1' }), files);
  check('the scroll position survives a restart', !!(await waitFor(async () => frame().evaluate(() => window.stay === undefined && Math.abs(scrollY - 900) < 3))), await frame().evaluate(() => scrollY).catch((e) => e.message));
  await page.evaluate((f) => window.H.run(f, { keep: 'p2' }), files); await page.waitForTimeout(900);
  check('but not into another project', (await frame().evaluate(() => scrollY)) === 0);
});

await safe('React + TypeScript app', async () => {
  const files = {
    'package.json': JSON.stringify({ dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' } }),
    'index.html': '<!doctype html><html><head></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>',
    'src/main.tsx': "import { createRoot } from 'react-dom/client';\nimport App, { crash } from './App';\nimport './index.css';\ncreateRoot(document.getElementById('root')!).render(<App />);\nsetTimeout(() => crash(), 50);\n",
    'src/App.tsx': "import { useState } from 'react';\nimport data from './data.json';\ntype P = { start?: number };\nexport default function App({ start = 1 }: P) {\n  const [n, setN] = useState<number>(start);\n  return <button id=\"b\" onClick={() => setN(n + 1)}>{data.label} {n}</button>;\n}\nexport function crash(): never {\n  const o: any = null;\n  return o.pfIntentional;\n}\n",
    'src/index.css': 'button{color:rgb(9,8,7)}',
    'src/data.json': '{"label":"Count"}'
  };
  const r = await page.evaluate((f) => window.H.run(f), files);
  check('React alone comes from this site, not from a CDN', r && ['react', 'react-dom/client', 'react/jsx-runtime'].every((k) => /^__PFURL__\(@npm\//.test(r.imports[k] || '')), JSON.stringify(r && r.imports));
  const t = await waitFor(async () => (await frame().textContent('#b')) === 'Count 1' && 'ok', 15000);
  check('TSX app renders with JSON + CSS imports', !!t, await frame().textContent('body').catch((e) => e.message));
  await frame().click('#b');
  check('React state updates (single React instance)', await waitFor(async () => (await frame().textContent('#b')) === 'Count 2'));
  check('imported CSS applies', (await frame().$eval('#b', (b) => getComputedStyle(b).color)) === 'rgb(9, 8, 7)');
  await waitFor(async () => (await logs()).some((l) => l.level === 'error'));
  const L = await logs();
  check('error in compiled TSX maps back to src/App.tsx:10', L.some((l) => l.loc === 'src/App.tsx:10'), JSON.stringify(L.filter((l) => l.level === 'error')));
});

await safe('React with another version, and React with another package, come from esm.sh', async () => {
  const app = (deps, more = '') => ({
    'package.json': JSON.stringify({ dependencies: deps }),
    'index.html': '<!doctype html><html><head></head><body><div id="root"></div><script type="module" src="main.tsx"></script></body></html>',
    'main.tsx': "import { useState } from 'react';\nimport { createRoot } from 'react-dom/client';\n" + more + "function App() { const [n, set] = useState(1); return <button id=\"b\" onClick={() => set(n + 1)}>Count {n}</button>; }\ncreateRoot(document.getElementById('root')!).render(<App />);\n"
  });
  const r = await page.evaluate((f) => window.H.run(f), app({ react: '19.0.0', 'react-dom': '19.0.0' }));
  check('import map pins npm packages to esm.sh with shared deps', r && r.imports['react-dom/client'] === 'https://esm.sh/react-dom@19.0.0/client?deps=react@19.0.0', JSON.stringify(r && r.imports));
  check('a pinned version from esm.sh works', await waitFor(async () => (await frame().textContent('#b')) === 'Count 1', 15000));
  const asked = Promise.all(['react', 'react/jsx-runtime', 'react-dom/client', 'left-pad'].map((p) => page.waitForRequest('https://esm.sh/' + p, { timeout: 15000 }).catch(() => null))), two = await page.evaluate((f) => window.H.run(f), app({}, "import 'left-pad';\n"));
  check('one other package moves React to esm.sh as well', two && Object.values(two.imports).filter((u) => !/^__PFURL__/.test(u)).length === 4 && /^https:\/\/esm\.sh\/react$/.test(two.imports.react), JSON.stringify(two && two.imports));
  await asked;      // or its requests would be counted in the next test
});

await safe('React without the internet: hooks, state and an exported file, with no request to anyone else', async () => {
  const files = {
    'index.html': '<!doctype html><html><head></head><body><div id="root"></div><script type="module" src="main.tsx"></script></body></html>',
    'main.tsx': "import React, { useState } from 'react';\nimport { createRoot } from 'react-dom/client';\nimport { createPortal } from 'react-dom';\nfunction App() { const [n, set] = useState(1); return <><button id=\"b\" onClick={() => set(n + 1)}>Count {n}</button>{createPortal(<i id=\"v\">{React.version}</i>, document.body)}</>; }\ncreateRoot(document.getElementById('root')!).render(<App />);\n"
  };
  const asked = [], note = (q) => { const u = new URL(q.url()); if (/^http/.test(u.protocol) && u.origin !== base) asked.push(q.url()); };
  page.on('request', note);
  await page.evaluate((f) => window.H.run(f), files);
  check('it starts', await waitFor(async () => (await frame().textContent('#b')) === 'Count 1', 15000), JSON.stringify(await logs()));
  await frame().click('#b');
  check('state works, so React and ReactDOM are one copy', await waitFor(async () => (await frame().textContent('#b')) === 'Count 2'));
  check('the default export is React itself', /^19\./.test(await frame().textContent('#v')));
  const html = await page.evaluate((f) => window.H.exportHtml(f), files);
  const file = join(out, 'react-export.html'); writeFileSync(file, html);
  const offline = await browser.newContext({ offline: true }), alone = await offline.newPage(); alone.on('request', note);
  await alone.goto('file://' + file);
  check('the exported file runs with no network', await alone.waitForSelector('#b', { timeout: 10000 }).then(() => true, () => false));
  await offline.close(); page.off('request', note);
  check('nothing outside this site was asked for', asked.length === 0, asked.join(' '));
});

await safe('inline text/babel JSX', async () => {
  const files = { 'index.html': '<!doctype html><html><body><div id="r"></div>\n<script>window.React={createElement:function(t,p){var e=document.createElement(t);e.id=(p&&p.id)||"";e.textContent=[].slice.call(arguments,2).join("");return e;}};</script>\n<script type="text/babel">\nconst el = <b id="x">JSX {1 + 1}</b>;\ndocument.getElementById("r").appendChild(el);\n</script></body></html>' };
  await page.evaluate((f) => window.H.run(f), files);
  check('text/babel scripts are compiled ahead of time', await waitFor(async () => (await frame().textContent('#x')) === 'JSX 2'));
});

await safe('Python via Pyodide', async () => {
  const files = { 'main.py': "import sys\nprint('hello', 6 * 7)\nwith open('data.txt') as f:\n    print(f.read().strip())\nx = 1\nraise ValueError('pf-intentional py')\n", 'data.txt': 'from file' };
  const r = await page.evaluate((f) => window.H.run(f), files);
  check('Python target detected', r && r.kind === 'python');
  const ok = await waitFor(async () => /hello 42/.test(await frame().textContent('#out')) && /from file/.test(await frame().textContent('#out')), 60000);
  check('Python prints and reads project files', !!ok, await frame().textContent('#out').catch(() => ''));
  check('Python traceback maps to main.py:6', !!(await waitFor(async () => (await logs()).some((l) => l.loc === 'main.py:6'), 10000)), JSON.stringify((await logs()).filter((l) => l.level === 'error')).slice(0, 300));
});

await safe('Markdown', async () => {
  await page.evaluate((f) => window.H.run(f), { 'README.md': '# Title\n\nSome *text*.\n\n![x](img/logo.png)\n', 'img/logo.png': bin('png1', logo.length, 'image/png') });
  check('Markdown renders with resolved images', await waitFor(async () => (await frame().textContent('h1')) === 'Title' && (await frame().$eval('img', (i) => i.naturalWidth)) === 24));
});

await safe('large binaries and compressed game builds', async () => {
  const size = 40 * 1024 * 1024;
  await page.evaluate((s) => window.H.putBigBlob('big1', s, 31337, 99), size);
  const br = zlib.brotliCompressSync(Buffer.from("window.FRAMEWORK_OK = 42; console.log('framework ok');"));
  const gz = zlib.gzipSync(Buffer.from('hello-gz'));
  await page.evaluate(([a, b]) => { window.H.putBlob('br1', a, 'application/octet-stream'); window.H.putBlob('gz1', b, 'application/octet-stream'); }, [br.toString('base64'), gz.toString('base64')]);
  const files = {
    'index.html': '<!doctype html><html><body><p id="o"></p><script>\nfetch("Build/game.data").then(function(r){return r.arrayBuffer()}).then(function(a){document.getElementById("o").textContent=a.byteLength+":"+new Uint8Array(a)[31337];});\nvar s=document.createElement("script");s.src="Build/game.framework.js.br";document.body.appendChild(s);\nfetch("Build/text.txt.gz").then(function(r){return r.text()}).then(function(t){document.body.dataset.gz=t;});\n</script></body></html>',
    'Build/game.loader.js': '/* loader */',
    'Build/game.data': bin('big1', size, 'application/octet-stream'),
    'Build/game.framework.js.br': bin('br1', br.length, 'application/octet-stream'),
    'Build/text.txt.gz': bin('gz1', gz.length, 'application/gzip')
  };
  const r = await page.evaluate((f) => window.H.run(f), files);
  check('Unity build is recognised', r && r.notes.some((n) => /Unity WebGL build detected/.test(n)), JSON.stringify(r && r.notes));
  check('40 MB binary is fetched byte-exact by relative path', !!(await waitFor(async () => (await frame().textContent('#o')) === size + ':99', 20000)), await frame().textContent('#o').catch(() => ''));
  check('Brotli-compressed framework is decompressed and runs', !!(await waitFor(async () => (await frame().evaluate(() => window.FRAMEWORK_OK)) === 42)));
  check('gzip build file is decompressed', !!(await waitFor(async () => (await frame().evaluate(() => document.body.dataset.gz)) === 'hello-gz')));
});

await safe('standalone export', async () => {
  const html = await page.evaluate((f) => window.H.exportHtml(f), WEB);
  check('export carries no bridge or preview base', !/pf-bridge-v3|pocketforge\.invalid/.test(html));
  mkdirSync(join(out, 'export'), { recursive: true });
  const file = join(out, 'export', 'site.html'); writeFileSync(file, html);
  const p2 = await browser.newPage();
  const errs = []; p2.on('pageerror', (e) => errs.push(e.message));
  await p2.goto('file://' + file);
  await p2.waitForTimeout(800);
  check('exported site runs from file://', (await p2.textContent('#out')) === 'n=7' && (await p2.$eval('#logo', (i) => i.naturalWidth)) === 24, await p2.textContent('body'));
  check('exported site keeps its CSS', (await p2.evaluate(() => getComputedStyle(document.body).color)) === 'rgb(1, 2, 3)');
  check('export has only the intentional errors', errs.every((m) => /pfIntentional/.test(m)), errs.join(' | '));
  await p2.close();
});

check('harness page has no unexpected errors', pageErrors.filter((m) => !/pfIntentional|pf-intentional|This loop ran for 4 seconds/.test(m)).length === 0, pageErrors.join(' | '));

const engines = await (async () => {
  const { build } = await import('esbuild');
  const o = join(out, 'engines-bundle.mjs');
  await build({ stdin: { contents: "export * from './lib/engines/samples'; export * from './lib/engines/packs'; export * from './lib/engines/detect';", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: o, logLevel: 'silent' });
  return import(o);
})();

await safe('standalone WebAssembly (WASI program)', async () => {
  const wasm = Buffer.from(engines.helloWasm('Hi from WASI\n', 7));
  await page.evaluate((b) => window.H.putBlob('wasm1', b, 'application/wasm'), wasm.toString('base64'));
  const r = await page.evaluate((f) => window.H.run(f), { 'hello.wasm': bin('wasm1', wasm.length, 'application/wasm'), 'README.md': '# notes' });
  check('a project with only a .wasm runs it (not the README)', r && r.kind === 'wasm' && r.page === 'hello.wasm', JSON.stringify(r));
  check('stdout shows and the exit code is reported', !!(await waitFor(async () => /Hi from WASI[\s\S]*\[exit 7\]/.test(await frame().textContent('#out')))), await frame().textContent('#out').catch(() => ''));
  const m = Buffer.from(engines.mathWasm());
  await page.evaluate((b) => window.H.putBlob('wasm2', b, 'application/wasm'), m.toString('base64'));
  await page.evaluate((f) => window.H.run(f, { page: 'lib.wasm' }), { 'lib.wasm': bin('wasm2', m.length, 'application/wasm'), 'index.html': '<p>hi</p>' });
  check('a chosen .wasm without _start lists its exports', !!(await waitFor(async () => (await frame().$$('#exports button')).length === 2)));
  await frame().fill('#exports .row:nth-child(2) input', '6 7');
  await frame().click('#exports .row:nth-child(2) button');
  check('calling mul(6, 7) prints 42', !!(await waitFor(async () => /mul\(6 7\) = 42/.test(await frame().textContent('#out')))), await frame().textContent('#out').catch(() => ''));
});

await safe('Unity and Godot builds: detection, notes, packs run in the frame', async () => {
  const cpck = (id, bytes) => page.evaluate(([i, b]) => window.H.putBlob(i, b, 'application/octet-stream'), [id, Buffer.from(bytes).toString('base64')]);
  const enc = (t) => new TextEncoder().encode(t);
  // A Godot-4.2-style export (always threaded) with a real, editable .pck
  const header = new Uint8Array(96); const hv = new DataView(header.buffer); [0x43504447, 2, 4, 3, 0, 0].forEach((v, i) => hv.setUint32(i * 4, v, true));   // GDPC, format 2, engine 4.3.0, flags 0, fileBase 0
  const pck = engines.buildPack({ kind: 'godot', version: 'x', entries: [{ path: 'res://level.json', data: enc('{"lives":3}') }], meta: { format: 2, flags: 0, fileBase: 0, relative: false, header, entryFlags: [0] } });
  await cpck('pck1', pck);
  const gfiles = { 'index.html': '<!doctype html><body><p id="o"></p><script>var GODOT_CONFIG={"gdextensionLibs":[],"executable":"index"};fetch("index.pck").then(function(r){return r.arrayBuffer()}).then(function(a){document.getElementById("o").textContent="pck:"+a.byteLength})</script>', 'index.pck': bin('pck1', pck.length, 'application/octet-stream') };
  const r = await page.evaluate((f) => window.H.run(f), gfiles);
  check('Godot threaded export is flagged with the cross-origin-isolation note', r && r.notes.some((n) => /Godot web export detected/.test(n)) && r.notes.some((n) => /cross-origin isolation/.test(n)), JSON.stringify(r && r.notes));
  check('the .pck is served byte-exact to the page', !!(await waitFor(async () => (await frame().textContent('#o')) === 'pck:' + pck.length)));
  // Repack: edit the level inside the pack, run again, read the edited file back out of what the frame fetched
  const p = engines.parsePack(pck); p.entries[0] = { path: 'res://level.json', data: enc('{"lives":99}') };
  const edited = engines.buildPack(p); await cpck('pck2', edited);
  await page.evaluate((f) => window.H.run(f), { ...gfiles, 'index.pck': bin('pck2', edited.length, 'application/octet-stream') });
  check('an edited and repacked .pck is what the frame loads', !!(await waitFor(async () => (await frame().textContent('#o')) === 'pck:' + edited.length)) && edited.length !== pck.length);
  // Unity data pack through the same path
  const u = engines.buildPack({ kind: 'unity', version: '', entries: [{ path: 'StreamingAssets/a.txt', data: enc('hello') }] });
  check('Unity .data parse/build agrees inside the browser bundle', engines.parsePack(u).entries[0].path === 'StreamingAssets/a.txt');
});

await browser.close(); srv.close();
console.log('\nPreview engine: ' + pass + ' passed, ' + fail + ' failed' + (fails.length ? '\n  failing: ' + fails.join(' | ') : ''));
process.exit(fail ? 1 : 0);
