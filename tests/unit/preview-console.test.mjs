// The preview's console and network list: what the page sends (lib/preview/devtools.ts, run from its source text like in
// the frame) and what the studio makes of it (lib/preview/logs.ts), including messages a hostile page could forge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'devtools.mjs');
await build({ stdin: { contents: "export * from './lib/preview/devtools'; export * from './lib/preview/logs'; export { pfNames } from './lib/preview/frame'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const D = await import(out);
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const src = (f) => (0, eval)('(' + f.toString() + ')');
const locOf = (file, line, col) => (typeof file === 'string' ? { file, line, col } : null);

function page() {
  let t = 0; const msgs = [], w = { console: {}, setTimeout, clearTimeout, performance: { now: () => t } };
  const con = src(D.pfConsole)(w, (m) => msgs.push(structuredClone(m)), (s) => { const m = /pf:([^\s:()]+):(\d+):(\d+)/.exec(s); return m ? { file: m[1], line: +m[2], col: +m[3] } : null; });
  return { w, c: w.console, con, msgs, at: (n) => { t = n; }, logs: () => { con.flush(); return D.addLogs([], msgs.filter((m) => m.type === 'logs').flatMap((m) => m.items).map((x) => D.cleanLog(x, 1, locOf)).filter(Boolean), 1e6); } };
}
const texts = (p) => p.logs().map((e) => e.text);

test('text of ordinary values', () => {
  const p = page(), loop = { a: 1 }; loop.me = loop;
  p.c.log('hi', 1, -0, true, null, undefined, 5n, Symbol('q')); p.c.log({ a: 1, 'b c': [1, 'x', { d: null }] }); p.c.log([]); p.c.log(loop); p.c.log(new Map([['k', 1]]), new Set([2])); p.c.log(function go() {}, class A {}); p.c.log(new Date(0), /a/g); p.c.log(new Uint8Array(3));
  p.c.log(new (class Player { hp = 3; get speed() { throw new Error('must not run'); } })()); p.c.log(Object.create({}, { x: { enumerable: true, get() { throw new Error('must not run'); } } }));
  assert.deepEqual(texts(p), ['hi 1 -0 true null undefined 5n Symbol(q)', '{"a":1,"b c":[1,"x",{"d":null}]}', '[]', '{"a":1,"me":(the same Object again)}', 'Map(1) {"k":1} Set(1) [2]', 'function go function A', '1970-01-01T00:00:00.000Z /a/g', 'Uint8Array(3) [0,0,0]', 'Player {"hp":3}', '{"x":computed when read}']);
});

test('format strings: %s %d %i %f %o %c %%', () => {
  const p = page(); p.c.log('%s is %d years, %i%% %f %o', 'Mo', 4.9, '7.8', '1.5', { a: 1 }, 'extra'); p.c.log('%cred%c plain', 'color:red;position:fixed;background:url(https://x)', ''); p.c.log('100% sure'); p.c.log('%s'); p.c.log('%d', Symbol('x'));
  const l = p.logs(); assert.deepEqual(l.map((e) => e.text), ['Mo is 4 years, 7% 1.5 {"a":1} extra', 'red plain', '100% sure', '%s', 'NaN']);
  assert.deepEqual(l[1].parts[0].css, { color: 'red' }); assert.equal(l[1].parts[1].css, undefined);
});

test('errors keep their stack, cause and place', () => {
  const p = page(), e = new TypeError('bad', { cause: new Error('why') }); e.stack = 'TypeError: bad\n    at f (pf:src/a.js:3:7)'; p.c.error('oops', e);
  const [l] = p.logs(); assert.deepEqual(l.loc, { file: 'src/a.js', line: 3, col: 7 }); assert.match(l.text, /^oops TypeError: bad\n[\s\S]*\(src\/a\.js:3:7\)[\s\S]*\ncause: Error: why/); assert.equal(l.level, 'error');
  p.con.error('boom', { file: 'b.js', line: 1, col: 2 }); const last = p.logs().at(-1); assert.ok(last.uncaught); assert.equal(last.loc.file, 'b.js');
});

test('stacks of Firefox and Safari: a script is known by its blob address', () => {
  globalThis.window = { __pfReverse: { 'blob:null/a1': '@c/js/app.js', 'blob:null/b2': '@inline/1.js', 'blob:null/c3': '@rt/boot.js' } }; const names = src(D.pfNames)(); delete globalThis.window;
  assert.equal(names('P@blob:null/c3:1:85\nglobal code@blob:null/a1:2:2\n@blob:null/b2:10:4'), 'P@blob:null/c3:1:85\nglobal code@pf:js/app.js:2:2\n@pf:@inline/1.js:10:4');
  assert.equal(names('blob:null/a1'), 'pf:js/app.js'); assert.equal(names('blob:null/zz'), 'blob:null/zz'); assert.equal(names(undefined), ''); assert.equal(names('    at f (pf:js/app.js:3:7)'), '    at f (pf:js/app.js:3:7)');
});

test('groups, count, time, assert, table, trace, clear', () => {
  const p = page(), c = p.c; c.group('A'); c.log('in'); c.groupCollapsed(); c.log('deep'); c.groupEnd(); c.groupEnd(); c.groupEnd(); c.count(); c.count('x'); c.count(); c.countReset(); c.count();
  c.time('t'); p.at(12.5); c.timeLog('t', 'half'); p.at(2500); c.timeEnd('t'); c.timeEnd('t'); c.assert(1 === 1, 'no'); c.assert(false, 'yes', 5); c.table([{ a: 1, b: 'x' }, { a: 2 }, 7]); c.table([{ a: 1, b: 2 }], ['b']); c.table(3); c.trace('here');
  const l = p.logs(); assert.deepEqual(l.map((e) => (e.group || 0) + ':' + e.text.split('\n')[0]), ['0:A', '1:in', '1:Group', '2:deep', '0:default: 1', '0:x: 1', '0:default: 2', '0:default: 1', '0:t: 13 ms half', '0:t: 2.50 s', '0:There is no timer called "t".', '0:Assertion failed: yes 5', '0:(index)\ta\tb\tValue', '0:(index)\tb', '0:3', '0:here']);
  assert.ok(l[2].shut && l[2].kind === 'group'); assert.deepEqual(l[12].table, { head: ['(index)', 'a', 'b', 'Value'], rows: [['0', '1', '"x"', ''], ['1', '2', '', ''], ['2', '', '', '7']] });
  c.log('gone'); c.clear(); assert.equal(p.msgs.at(-1).type, 'console-clear'); assert.notEqual(p.logs().at(-1).text, 'gone');
});

test('huge and deep values are cut, in both halves', () => {
  const p = page(); let deep = {}; for (let i = 0; i < 50; i++) deep = { deep }; p.c.log(deep); p.c.log(Array.from({ length: 1e6 }, (_, i) => i)); p.c.log('x'.repeat(1e6)); p.c.log(Object.fromEntries(Array.from({ length: 60 }, (_, i) => [i, Array(100).fill({ a: 1 })])));
  const l = p.logs(); assert.ok(JSON.stringify(p.msgs).length < 60000); assert.match(l[0].text, /Object/); assert.equal(l[1].parts[0].m, 1e6 - 60); assert.ok(l.every((e) => e.text.length <= 8000));
});

test('a log in a game loop cannot flood the studio', () => {
  const p = page(); for (let i = 0; i < 100000; i++) p.c.log('tick', i); p.at(2000); p.c.log('later');
  const l = p.logs(); assert.ok(l.length < 410, String(l.length)); assert.match(l.find((e) => /left out/.test(e.text)).text, /^99600 more messages were left out/); assert.equal(l.at(-1).text, 'later');
  const q = page(); for (let i = 0; i < 300; i++) q.c.log('same'); assert.equal(q.msgs.length <= 2, true); const s = q.logs(); assert.equal(s.length, 1); assert.equal(s[0].n, 300);
});

test('messages reach the studio by themselves, soon', async () => { const p = page(); p.at(1000); p.c.log('a'); assert.equal(p.msgs.length, 1, 'the first at once'); p.c.log('b'); assert.equal(p.msgs.length, 1); await wait(90); assert.equal(p.msgs.length, 2); });

test('forged messages are refused or trimmed', () => {
  for (const bad of [null, 5, {}, { l: 'log' }, { l: 'fatal', p: [] }, { l: 'log', p: 'x' }]) assert.equal(D.cleanLog(bad, 1, locOf), null);
  let node = { t: 'o', v: 'x', e: [] }; for (let i = 0; i < 100; i++) node = { t: 'o', v: 'x'.repeat(9999), e: Array(100).fill(['k', node]).slice(0, 2) };
  const e = D.cleanLog({ l: 'log', p: [node, { t: 'zzz', v: { toString: 1 } }], n: 'many', g: 1e9, at: ['f', 1, 1], k: 'table', tb: { h: [{}], r: [5] } }, 1, () => null);
  assert.equal(e.loc, null); assert.equal(e.group, 20); assert.equal(e.n, undefined); assert.ok(JSON.stringify(e).length < 400000); assert.deepEqual(e.table, { head: [''], rows: [['']] });
  assert.equal(D.cleanCss('color:url(x);background:expression(1);font-weight:700').color, undefined); assert.deepEqual(D.cleanCss('color:rgb(1, 2,3);font-weight:bold'), { color: 'rgb(1, 2,3)', fontWeight: 'bold' }); assert.equal(D.cleanCss(5), undefined);
});

const entry = (text, more = {}) => ({ level: 'log', text, loc: null, at: 1, ...more });
test('list: repeats joined, oldest dropped, filters, search, closed groups, copy', () => {
  let l = D.addLogs([], [entry('a'), entry('a'), entry('b'), entry('a')]); assert.deepEqual(l.map((e) => e.text + (e.n || 1)), ['a2', 'b1', 'a1']); assert.equal(new Set(l.map((e) => e.id)).size, 3);
  l = D.addLogs(l, [entry('a', { n: 5 })]); assert.equal(l.at(-1).n, 6);
  const many = D.addLogs([], Array.from({ length: 600 }, (_, i) => entry('n' + i))); assert.equal(many.length, 400); assert.equal(many.at(-1).text, 'n599');
  const list = D.addLogs([], [entry('top'), entry('G', { kind: 'group' }), entry('inside one', { group: 1 }), entry('H', { kind: 'group', group: 1 }), entry('inside two', { group: 2, level: 'error', loc: { file: 'a.js', line: 4, col: 1 } }), entry('after', { level: 'warn' }), entry('i', { level: 'info' }), entry('d', { level: 'debug', n: 3 })]);
  assert.deepEqual(D.countLogs(list), { all: 10, error: 1, warn: 1, log: 5, debug: 3 });
  const show = (lv, q, shut = () => false) => D.shownLogs(list, lv, q, shut).map((e) => e.text);
  assert.deepEqual(show('all', '', (e) => e.text === 'G'), ['top', 'G', 'after', 'i', 'd']); assert.deepEqual(show('all', '', (e) => e.text === 'H'), ['top', 'G', 'inside one', 'H', 'after', 'i', 'd']);
  assert.deepEqual(show('error', ''), ['inside two']); assert.deepEqual(show('all', 'INSIDE a.js:4', () => true), ['inside two']); assert.deepEqual(show('log', 'zzz'), []);
  assert.equal(D.copyLogs(list.slice(3, 6)), '  H\n    error: inside two [a.js:4]\nwarn: after');
});

test('network: secrets never stay in an address', () => {
  const u = D.cleanUrl('https://me:pw@api.example.com/v1?q=cats&api_key=abc123&access_token=zzz&page=2&keyword=dog#id_token=xyz'); assert.equal(u, 'https://api.example.com/v1?q=cats&api_key=•••&access_token=•••&page=2&keyword=dog');
  assert.ok(!/A{40}/.test(D.cleanUrl('https://x.com/?z=' + 'A'.repeat(50))));
});
test('network: failures in plain words, with the file you probably meant', () => {
  const files = ['data/levels.json', 'img/Hero.png', 'index.html'], n = (o) => D.cleanNet({ m: 'GET', u: 'https://a.com/x', own: 0, s: 0, ...o }, 1, files);
  assert.match(n({ own: 2, u: 'data/level.json' }).note, /not in the project\. Did you mean data\/levels\.json\?/); assert.match(n({ own: 2, u: 'hero.png' }).note, /img\/Hero\.png/); assert.equal(n({ own: 2, u: 'music/theme.ogg' }).note, 'This file is not in the project.');
  assert.match(n({}).note, /CORS/); assert.match(n({ why: 'offline' }).note, /offline/); assert.match(n({ why: 'abort' }).note, /stopped/); assert.match(n({ u: 'http://a.com' }).note, /https/); assert.match(n({ s: 404 }).note, /Nothing exists/); assert.match(n({ s: 502 }).note, /problem/); assert.equal(n({ s: 200 }).ok, true); assert.equal(n({ s: -1 }).ok, null); assert.equal(n({ s: -2 }).ok, true);
  for (const bad of [null, {}, { m: '<b>', u: 'x' }, { m: 'GET', u: 5 }]) assert.equal(D.cleanNet(bad, 1, files), null);
  assert.equal(D.sizeText(1536), '1.5 kB'); assert.equal(D.timeText(0), ''); assert.equal(D.timeText(1234), '1.2 s');
});

test('network: fetch and XHR are noted without bodies or headers', async () => {
  const msgs = [], w = { setTimeout, clearTimeout, URL, performance, navigator: { onLine: true }, addEventListener() {}, document: { baseURI: 'https://pocketforge.invalid/' }, parent: {}, __pfPath: (r) => (String(r) === 'a.json' ? 'a.json' : null) };
  w.fetch = (u) => (u === 'bad' ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve({ status: 200, type: 'basic', headers: { get: () => '12' } }));
  w.XMLHttpRequest = function () { this.l = {}; }; Object.assign(w.XMLHttpRequest.prototype, { open() {}, send() { this.status = 201; this.l.loadend({ loaded: 5 }); }, addEventListener(t, f) { this.l[t] = f; } });
  src(D.pfTools)(w, { root: 'https://pocketforge.invalid/' }, (m) => msgs.push(m));
  await w.fetch('a.json', { headers: { Authorization: 'Bearer topsecret' }, body: 'private' }); await assert.rejects(w.fetch('bad')); await w.fetch('https://x.com/y', { method: 'post' }); const x = new w.XMLHttpRequest(); x.open('PUT', 'https://x.com/z'); x.send('private');
  await wait(200); const all = msgs.filter((m) => m.type === 'net').flatMap((m) => m.items); assert.ok(!/topsecret|private/.test(JSON.stringify(all)));
  assert.deepEqual(all.map((e) => [e.m, e.u, e.own, e.s, e.via, e.b]).sort(), [['GET', 'a.json', 1, 200, 'fetch', 12], ['GET', 'bad', 2, 0, 'fetch', undefined], ['POST', 'https://x.com/y', 0, 200, 'fetch', 12], ['PUT', 'https://x.com/z', 0, 201, 'xhr', 5]].sort());
});
