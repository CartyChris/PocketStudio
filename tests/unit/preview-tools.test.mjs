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
