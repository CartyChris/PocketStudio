// Smaller pieces of the preview: screen sizes, the pictures for the Projects screen, and swapping stylesheets in place.
// The stylesheet tests need acorn (the assembler imports it) and are skipped where it is not installed; they run on GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = async (name, contents) => { const out = join(root, 'tests', '.out', name + '.mjs'); await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error', external: ['esbuild-wasm'] }); return import(out); };
const T = await load('preview-tools', "export * from './lib/preview/devices'; export * from './lib/preview/thumbs'; export * from './lib/core/prefs'");
const acorn = await import('acorn').catch(() => null), skip = !acorn && 'acorn is not installed here';
const A = acorn && await load('preview-css', "export * from './lib/preview/assemble'");

test('screen sizes: presets, turned, typed', () => {
  const p = (device, more = {}) => T.deviceSize({ device, deviceTurn: false, deviceW: 500, deviceH: 700, ...more });
  assert.equal(p('full'), null); assert.deepEqual(p('phone'), { w: 390, h: 844 }); assert.deepEqual(p('phone', { deviceTurn: true }), { w: 844, h: 390 }); assert.deepEqual(p('custom'), { w: 500, h: 700 });
  for (const id of T.DEVICES) if (id !== 'full') assert.ok(p(id), id);
  assert.equal(T.typedSide('800'), 800); for (const bad of ['', '8', '99999', '8e2', '-300', 'abc', '1.5']) assert.equal(T.typedSide(bad), null, bad);
});
test('a desktop page fits a laptop panel and a phone, and is never enlarged', () => {
  const size = T.deviceSize({ device: 'desktop', deviceTurn: false, deviceW: 0, deviceH: 0 });
  for (const space of [{ w: 700, h: 600 }, { w: 360, h: 560 }, { w: 320, h: 300 }]) { const k = T.fitScale(size, space); assert.ok(size.w * k <= space.w - 24 + 0.01 && size.h * k <= space.h - 24 + 0.01, JSON.stringify(space)); assert.ok(k > 0.1); }
  assert.equal(T.fitScale({ w: 390, h: 844 }, { w: 3000, h: 3000 }), 1); assert.equal(T.fitScale({ w: 390, h: 844 }, { w: 0, h: 0 }), 0.1);
});
test('stored settings for the preview are checked', () => {
  const s = T.sanitize({ device: 'toaster', deviceW: 9e9, deviceH: '700', deviceTurn: 'yes', loopGuard: 0, perf: true }); assert.deepEqual([s.device, s.deviceW, s.deviceH, s.deviceTurn, s.loopGuard, s.perf], ['full', 412, 732, false, true, true]);
  assert.equal(T.sanitize({ device: 'tablet' }).device, 'tablet'); assert.equal(T.sanitize({ loopGuard: false }).loopGuard, false);
});
test('project pictures: size, checks, and keeping them without a database', async () => {
  assert.deepEqual(T.thumbSize(1280, 720), { w: 320, h: 180 }); assert.deepEqual(T.thumbSize(100, 50), { w: 100, h: 50 }); assert.deepEqual(T.thumbSize(9000, 1), { w: 320, h: 1 });
  const url = 'data:image/webp;base64,AAAA', seen = [], off = T.onThumb((id) => seen.push(id)); assert.equal(await T.saveThumb('p1', url, ['p1']), true); assert.equal(await T.getThumb('p1'), url); assert.equal(await T.getThumb('p2'), null); off();
  for (const bad of ['data:image/svg+xml;base64,AAAA', 'https://x/y.png', url + 'A'.repeat(24 * 1024), 5]) assert.equal(await T.saveThumb('p1', bad), false); assert.deepEqual(seen, ['p1']);
  await T.forgetThumbs(); assert.equal(await T.getThumb('p1'), null, 'after "Delete all data"');
});

test('stylesheets: an edit is swapped in, everything else starts the page again', { skip }, async () => {
  const files = { 'index.html': '<link rel="stylesheet" href="css/main.css"><script type="module" src="m.js"></script>', 'm.js': 'import "./mod.css";', 'css/main.css': '@import "part.css"; a{color:red}', 'css/part.css': 'b{background:url(../i.png)}', 'mod.css': 'i{}', 'unused.css': 'u{}', 'i.png': 'x' };
  const r = await A.assemble({ files, mode: 'preview', vendor: 'http://x/', getBlob: async () => undefined }), up = (more) => A.cssUpdate(r, files, { ...files, ...more });
  assert.deepEqual(Object.keys(r.sheets).sort(), ['css/main.css', 'mod.css']);
  assert.deepEqual(up({ 'css/main.css': 'a{color:blue}' }), { 'css/main.css': 'a{color:blue}' }); assert.match(up({ 'css/part.css': 'b{top:0;background:url(../i.png)}' })['css/main.css'], /top:0;background:url\("__PFURL__\(i\.png\)"\).*a\{color:red\}/, 'through @import'); assert.deepEqual(up({ 'mod.css': 'i{x:y}' }), { 'mod.css': 'i{x:y}' });
  assert.equal(up({}), null); assert.equal(up({ 'unused.css': 'u{a:b}' }), null); assert.equal(up({ 'mod.css': 'i{x:y}', 'm.js': '1' }), null); assert.equal(up({ 'new.css': 'a{}' }), null); assert.equal(up({ 'mod.css': 'i{background:url(nope.png)}' }), null, 'a new note is worth a restart');
  const { ['unused.css']: gone, ...less } = files; void gone; assert.equal(A.cssUpdate(r, files, less), null);
});

test('the whole runtime starts on a small fake page and reports to the studio', { skip }, async () => {
  const { default: vm } = await import('node:vm');
  const r = await A.assemble({ files: { 'index.html': '<p id="x">', 'data.json': '1' }, mode: 'preview', vendor: 'http://x/', getBlob: async () => undefined });
  const w = new EventTarget(), told = [], el = () => Object.assign(new EventTarget(), { querySelectorAll: () => [], style: {}, setAttribute() {}, appendChild() {} });
  w.parent = { postMessage: (m) => told.push(structuredClone(m)) };
  Object.assign(w, { console: { log() {} }, document: Object.assign(el(), { URL: 'about:srcdoc', baseURI: 'https://pocketforge.invalid/', body: el(), documentElement: el() }), navigator: { onLine: true }, history: {}, performance, setTimeout, clearTimeout, URL, Blob, DOMException, structuredClone, MessageChannel: class { constructor() { this.port1 = {}; this.port2 = { postMessage: () => setTimeout(() => this.port1.onmessage?.({}), 0) }; } }, Event, Node: function Node() {}, Element: function Element() {}, HTMLAnchorElement: function A() {}, scrollY: 0, scrollX: 0,
    location: { href: 'about:srcdoc', hash: '', replace(u) { this.href = u; this.hash = u.replace(/^[^#]*/, ''); } }, fetch: async () => ({ status: 200, type: 'basic', headers: new Headers() }), __pf: { urls: { 'data.json': 'blob:data' }, cfg: { ...r.cfg, scroll: [0, 500] } }, scrollTo(o) { this.scrollY = o.top; } });
  w.window = w; const add = w.addEventListener, ctx = vm.createContext(w); w.addEventListener = add.bind(w); w.dispatchEvent = EventTarget.prototype.dispatchEvent.bind(w);
  const listeners = []; w.addEventListener = (t, f) => { listeners.push([t, f]); };
  vm.runInContext(r.files['@rt/boot.js'].text, ctx);
  const fire = (t, ev) => listeners.filter(([x]) => x === t).forEach(([, f]) => f(ev));
  vm.runInContext('localStorage.setItem("k", 1); console.log("hello", { a: 1 }); fetch("data.json"); history.pushState(1, "", "/a");', ctx);
  fire('error', { target: w, message: 'Uncaught TypeError: x', filename: 'pf:index.html', lineno: 3, colno: 2 });
  fire('message', { source: w.parent, data: { __pf: 'pf-bridge-v3', type: 'eval', code: '6*7' } }); fire('message', { source: {}, data: { __pf: 'pf-bridge-v3', type: 'eval', code: 'console.log("forged")' } });
  fire('message', { source: w.parent, data: { __pf: 'pf-bridge-v3', type: 'css', sheets: { 'a.css': 'x' } } });
  await new Promise((ok) => setTimeout(ok, 400));
  assert.ok(told.every((m) => m.__pf === 'pf-bridge-v3')); assert.ok(told.some((m) => m.type === 'ready' && m.idb)); assert.ok(told.some((m) => m.type === 'kv' && m.key === 'k'));
  const items = told.filter((m) => m.type === 'logs').flatMap((m) => m.items), text = JSON.stringify(items); assert.match(text, /hello/); assert.match(text, /"v":"42"/); assert.ok(!/forged/.test(text)); const err = items.find((e) => e.x); assert.deepEqual(err.at, ['index.html', 3, 2]);
  const net = told.filter((m) => m.type === 'net').flatMap((m) => m.items); assert.equal(net[0].u, 'data.json'); assert.equal(net[0].own, 1); assert.equal(w.scrollY, 500);
});

const F = await load('preview-marks', "export { loaderHtml } from './lib/preview/frame'; export { fileMark } from './lib/core/paths'; export { buildExport } from './lib/preview/exporter'; export { mediaPage } from './lib/preview/runtimes'; export { emulatorHtml } from './lib/emu/page'");
/** Runs the frame's loader, or an exported page, with a browser that only hands out addresses; returns the page it writes. */
function boots(html, files) {
  let page = '', heard = null; const code = html.replace(/<script type="application\/json"[\s\S]*?<\/script>/, '').match(/<script>([\s\S]*)<\/script>/)[1], data = /id="pf-data">([\s\S]*?)<\/script>/.exec(html)?.[1];
  const parent = { postMessage() {} }, win = { parent, addEventListener: (_t, f) => { heard = f; }, removeEventListener() {} }, made = [];
  const doc = { open() {}, close() {}, write: (t) => { page = t; }, getElementById: () => ({ textContent: data, parentNode: { removeChild() {} } }) };
  new Function('window', 'document', 'URL', 'Blob', code)(win, doc, { createObjectURL: (b) => 'blob:' + made.push(b) }, class { constructor(p) { this.text = String(p[0]); } });
  if (files) heard({ source: parent, data: { __pf: 'pf-loader-v3', type: 'boot', ...files } });
  return { page, made };
}
test('files with brackets in their names reach the page: "hero (1).png", "Game (USA).nes"', async () => {
  const mark = F.fileMark('art/hero (1).png');
  const files = { 'art/hero (1).png': { text: 'PIC', type: 'image/png' }, '@css/a (2).css': { text: 'a{background:url("' + mark + '")}', type: 'text/css' } }, html = '<img src="' + mark + '"><link href="' + F.fileMark('@css/a (2).css') + '">';
  for (const { page, made } of [boots(F.loaderHtml(), { html, files }), boots((await F.buildExport({ html, files, page: 'index.html' }, 'x')).html)]) {
    assert.match(page, /^<img src="blob:1"><link href="blob:2">$/); assert.equal(made[1].text, 'a{background:url("blob:1")}');
  }
  assert.ok(F.mediaPage('Song (live).mp3').includes(F.fileMark('Song (live).mp3')));
});
test('the assembler finds them in tags and in stylesheets', { skip: !acorn && 'acorn is not installed here' }, async () => {
  const r = await A.assemble({ files: { 'index.html': '<link rel="stylesheet" href="m.css"><img src="hero%20(1).png"><i style="background:url(&quot;hero (1).png&quot;)">', 'm.css': "a{background:url('hero (1).png')}b{background:url( hero.png )}", 'hero (1).png': 'x', 'hero.png': 'y' }, mode: 'preview', vendor: 'http://x/', getBlob: async () => undefined });
  const mark = '__PFURL__(hero (1%29.png)'; assert.ok(r.html.includes('src="' + mark + '"')); assert.ok(r.html.includes('url(&quot;' + mark)); assert.match(r.files['@css/m.css'].text, /url\("__PFURL__\(hero \(1%29\.png\)"\).*url\("__PFURL__\(hero\.png\)"\)/); assert.deepEqual(r.notes, []);
});

test('two runs at once: only the frame page of the latest run is started, also when the older page got in first', async () => {
  const { PreviewHost } = await load('preview-host', "export { PreviewHost } from './lib/preview/host'");
  const heard = new Set(), was = globalThis.window, posts = [], loads = [], logs = [], win = { postMessage: (m) => posts.push(m) };
  globalThis.window = { addEventListener: (_t, f) => heard.add(f), removeEventListener: (_t, f) => heard.delete(f) };
  const frame = { contentWindow: win, setAttribute() {}, removeAttribute() {}, set srcdoc(v) { loads.push(v); } }, none = () => {};
  const say = (data) => heard.forEach((f) => f({ source: win, data })), up = (id) => say({ __pf: 'pf-loader-v3', type: 'loader-ready', id }), page = () => say({ __pf: 'pf-bridge-v3', type: 'ready' }), tick = () => new Promise((r) => setTimeout(r, 5));
  const booted = () => posts.filter((m) => m.type === 'boot').map((m) => m.html);
  try {
    const host = new PreviewHost(frame, { onLog: (e) => logs.push(e.text), onStatus: none, onKv: none, onNav: none });
    host.kit = { loaderHtml: (id) => id, assemble: async (i) => ({ page: 'index.html', notes: [], cfg: {}, files: {}, sheets: {}, html: i.name }) };
    const run = (name) => host.run({ files: {}, name });
    const a = run('A'); await tick(); const b = run('B'); await tick(); assert.deepEqual(loads, [1, 2]);
    up(1); await tick(); assert.deepEqual(booted(), [], 'the older page is not mistaken for the new one');
    up(2); await Promise.all([a, b].slice(1)); assert.deepEqual(booted(), ['B']);
    page(); assert.equal(loads.length, 2, 'a page that starts normally loads nothing again');
    const c = run('C'); await tick(); up(3); await c; const d = run('D'); await tick(); page(); assert.deepEqual(loads, [1, 2, 3, 4, 5], 'C started after D was asked for and stopped its loading');
    up(4); up(5); await d; assert.deepEqual(booted(), ['B', 'C', 'D']); assert.deepEqual(logs, []);
    const e = run('E'); await tick(); host.stop(); page(); assert.equal(loads.length, 6, 'nothing starts again after Stop'); host.dispose(); void e;
  } finally { globalThis.window = was; }
});
