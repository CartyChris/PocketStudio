// The stand-ins a sandboxed preview page gets (lib/preview/shims.ts), run against a small fake window: storage,
// cookies, history, window.open, the clipboard and IndexedDB, including what is written back to the project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'shims.mjs');
await build({ stdin: { contents: "export * from './lib/preview/shims'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const S = await import(out);
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));

function fakeWindow() {
  const w = new EventTarget();
  Object.assign(w, { setTimeout, clearTimeout, URL, DOMException, structuredClone, btoa, atob, Event, ArrayBuffer, Uint8Array, Float32Array });
  w.document = { URL: 'about:srcdoc' };
  // Trusted events cannot be made in Node, so the fake location reports nothing by itself.
  w.location = { href: 'about:srcdoc', get hash() { const i = this.href.indexOf('#'); return i < 0 ? '' : this.href.slice(i); }, replace(u) { this.href = u; } };
  w.history = {}; w.navigator = {};
  return w;
}
function boot(cfg = {}, idb = false) {
  const w = fakeWindow(), msgs = [];
  // As in the real frame: from its source text, so anything it borrows from module scope fails here.
  const fn = (f) => (0, eval)('(' + f.toString() + ')');
  const saved = fn(S.pfStandins)({ page: 'index.html', root: 'https://pocketforge.invalid/', ...cfg }, w, (m) => msgs.push(m));
  if (idb) fn(S.pfIdb)(w, saved, (m) => msgs.push(m));
  return { w, msgs, kv: () => msgs.filter((m) => m.type === 'kv').reduce((o, m) => { if (m.op === 'set') o[m.key] = m.value; else if (m.op === 'remove') delete o[m.key]; return o; }, {}) };
}
const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const finished = (tx) => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error || new Error('aborted')); });
const openDb = (w, name, v, up) => { const r = w.indexedDB.open(name, v); if (up) r.onupgradeneeded = (e) => up(r.result, e, r.transaction); return done(r); };

test('localStorage: kept values, property access, and messages to the studio', () => {
  const { w, msgs } = boot({ kv: { a: '1', '@idb/x/0': '{}' } }), s = w.localStorage;
  assert.equal(s.getItem('a'), '1'); assert.equal(s.length, 1, 'saved databases are not shown as entries');
  s.setItem('n', 5); s.best = 9;
  assert.equal(s.n, '5'); assert.equal(s.getItem('best'), '9'); assert.equal(s.nope, undefined); assert.equal(s.getItem('nope'), null);
  assert.deepEqual(Object.keys(s), ['a', 'n', 'best']); assert.ok('best' in s); assert.equal(s.key(1), 'n'); assert.equal(s.key(9), null);
  delete s.best; assert.equal(s.length, 2);
  s.setItem('__proto__', 'x'); assert.equal(s.getItem('__proto__'), 'x');
  s.setItem('length', '7'); assert.equal(s.getItem('length'), '7');
  s.clear(); assert.equal(s.length, 0);
  assert.deepEqual(msgs.map((m) => m.op + ':' + (m.key || '')), ['set:n', 'set:best', 'remove:best', 'set:__proto__', 'set:length', 'clear:']);
  assert.throws(() => s.setItem('big', 'x'.repeat(9 * 1024 * 1024)), { name: 'QuotaExceededError' });
});

test('sessionStorage lasts for the run and is never sent out', () => {
  const { w, msgs } = boot(); w.sessionStorage.setItem('t', 'secret'); assert.equal(w.sessionStorage.t, 'secret'); assert.equal(w.localStorage.getItem('t'), null); assert.equal(msgs.length, 0);
});

test('cookies: set, replace, expire', () => {
  const { w } = boot(), d = w.document;
  d.cookie = 'a=1'; d.cookie = 'b = two words ; path=/; SameSite=Lax; Secure'; d.cookie = 'c=x=y'; d.cookie = 'flag';
  assert.equal(d.cookie, 'a=1; b=two words; c=x=y; flag');
  d.cookie = 'a=3; max-age=100; expires=Thu, 01 Jan 1970 00:00:00 GMT'; assert.match(d.cookie, /a=3/, 'max-age wins over expires');
  d.cookie = 'a=; expires=Thu, 01 Jan 1970 00:00:00 GMT'; d.cookie = 'c=; max-age=0'; assert.equal(d.cookie, 'b=two words; flag');
  d.cookie = ';'; assert.equal(d.cookie, 'b=two words; flag');
});

test('history: push, replace, back and forward with popstate', async () => {
  const { w, msgs } = boot(), h = w.history, seen = [];
  w.addEventListener('popstate', (e) => seen.push(e.state));
  assert.equal(h.length, 1); assert.equal(h.state, null);
  const st = { p: 1 }; h.pushState(st, '', '/one'); st.p = 99; assert.deepEqual(h.state, { p: 1 }, 'state is copied');
  h.pushState({ p: 2 }, '', 'two?x=1'); h.replaceState({ p: 3 }, ''); assert.equal(h.length, 3);
  assert.deepEqual(seen, [], 'pushState does not fire popstate');
  h.back(); assert.deepEqual(h.state, { p: 3 }, 'moves later, like a browser'); await wait(); assert.deepEqual(h.state, { p: 1 });
  h.back(); await wait(); h.back(); await wait(); assert.equal(h.state, null);
  h.go(2); await wait(); assert.deepEqual(h.state, { p: 3 }); assert.deepEqual(seen, [{ p: 1 }, null, { p: 3 }]);
  h.back(); await wait(); h.pushState('new', ''); assert.equal(h.length, 3, 'forward entries are dropped');
  assert.throws(() => h.pushState(1, '', 'https://example.com/x'), { name: 'SecurityError' });
  assert.equal(msgs.filter((m) => /location\.pathname/.test(m.text)).length, 1, 'the limit is said once');
});

test('history: the part after # is really shown', async () => {
  const { w } = boot(); w.history.pushState(null, '', '#/list'); assert.equal(w.location.hash, '#/list');
  w.history.pushState(null, '', '#/item'); w.history.back(); await wait(); assert.equal(w.location.hash, '#/list');
});

test('window.open: project pages, outside links, and a harmless result', () => {
  const { w, msgs } = boot(); w.open('about.html').focus(); w.open('https://example.com/a'); w.open('//example.com/b'); w.open('https://pocketforge.invalid/help.html', '_blank'); w.open('javascript:alert(1)');
  assert.deepEqual(msgs.map((m) => m.type + ' ' + (m.href || '')), ['nav about.html', 'external https://example.com/a', 'external https://example.com/b', 'nav /help.html', 'warn ']);
});

test('clipboard: falls back to the copy command, and says when nothing works', async () => {
  const { w, msgs } = boot(); let ok = true, copied = '';
  w.document.body = { appendChild(e) { e.parentNode = this; }, removeChild() {} };
  w.document.createElement = () => ({ style: {}, setAttribute() {}, select() {}, setSelectionRange() {} });
  w.document.execCommand = (c) => { copied = c; return ok; };
  await w.navigator.clipboard.writeText('hi'); assert.equal(copied, 'copy');
  ok = false; await assert.rejects(w.navigator.clipboard.writeText('hi'), { name: 'NotAllowedError' }); await assert.rejects(w.navigator.clipboard.readText(), { name: 'NotAllowedError' });
  assert.equal(msgs.length, 2);
});

test('IndexedDB: stores, keys, get, getAll, count, delete, clear', async () => {
  const { w } = boot({}, true), log = [];
  const db = await openDb(w, 'app', 2, (d, e) => { log.push([e.oldVersion, e.newVersion]); d.createObjectStore('notes', { keyPath: 'id', autoIncrement: true }); d.createObjectStore('kv'); });
  assert.deepEqual(log, [[0, 2]]); assert.equal(db.version, 2); assert.deepEqual([...db.objectStoreNames], ['kv', 'notes']); assert.ok(db.objectStoreNames.contains('kv'));
  assert.ok(db instanceof w.IDBDatabase);
  const tx = db.transaction(['notes', 'kv'], 'readwrite'), notes = tx.objectStore('notes'), kv = tx.objectStore('kv');
  assert.equal(await done(notes.add({ t: 'one' })), 1); assert.equal(await done(notes.add({ id: 10, t: 'ten' })), 10); assert.equal(await done(notes.add({ t: 'next' })), 11);
  assert.ok(notes.get(1) instanceof w.IDBRequest);
  const value = { d: new Date(5), m: new Map([[1, new Set(['a'])]]), b: new Uint8Array([1, 2]), u: undefined };
  kv.put(value, 'k'); value.b[0] = 9; kv.put('B', 'b'); kv.put('list', [1, 'x']); kv.put('num', 3); await finished(tx);
  const ro = db.transaction('kv').objectStore('kv');
  assert.deepEqual(await done(ro.get('k')), { d: new Date(5), m: new Map([[1, new Set(['a'])]]), b: new Uint8Array([1, 2]), u: undefined });
  assert.deepEqual(await done(ro.getAllKeys()), [3, 'b', 'k', [1, 'x']], 'numbers, text, lists'); assert.equal(await done(ro.get('zip')), undefined);
  assert.equal(await done(ro.count(w.IDBKeyRange.bound('a', 'c'))), 1); assert.equal(await done(ro.getKey('b')), 'b');
  assert.throws(() => db.transaction('kv').objectStore('kv').put(1, 1), { name: 'ReadOnlyError' }); assert.throws(() => db.transaction('nope'), { name: 'NotFoundError' }); assert.throws(() => ro.get({}), { name: 'DataError' });
  const t2 = db.transaction('notes', 'readwrite'); t2.objectStore('notes').delete(w.IDBKeyRange.lowerBound(10)); await finished(t2);
  assert.deepEqual(await done(db.transaction('notes').objectStore('notes').getAll()), [{ t: 'one', id: 1 }]);
  const t3 = db.transaction('notes', 'readwrite'); t3.objectStore('notes').clear(); await finished(t3); assert.equal(await done(db.transaction('notes').objectStore('notes').count()), 0);
  assert.throws(() => t3.objectStore('notes'), { name: 'InvalidStateError' });
});

test('IndexedDB: indexes, unique values and cursors', async () => {
  const { w } = boot({}, true);
  const db = await openDb(w, 'x', 1, (d) => { const s = d.createObjectStore('p', { keyPath: 'id' }); s.createIndex('age', 'age'); s.createIndex('mail', 'mail', { unique: true }); s.createIndex('tag', 'tags', { multiEntry: true }); s.createIndex('two', ['age', 'id']); });
  const tx = db.transaction('p', 'readwrite'), s = tx.objectStore('p');
  [[1, 30, 'a', ['x', 'y']], [2, 20, 'b', ['y']], [3, 30, 'c', []], [4, 40, undefined, ['x']]].forEach(([id, age, mail, tags]) => s.put({ id, age, mail, tags })); await finished(tx);
  const R = w.IDBKeyRange, ids = (l) => l.map((x) => x.id), store = () => db.transaction('p').objectStore('p');
  assert.deepEqual(ids(await done(store().index('age').getAll(30))), [1, 3]); assert.deepEqual(ids(await done(store().index('tag').getAll('x'))), [1, 4]);
  assert.deepEqual(await done(store().index('two').getAllKeys(R.bound([30, 0], [30, 9]))), [1, 3]); assert.equal(await done(store().index('mail').count()), 3);
  const walk = (req, each) => new Promise((ok) => { const got = []; req.onsuccess = () => { const c = req.result; if (!c) return ok(got); got.push(each ? each(c) : c.primaryKey); if (!each) c.continue(); }; });
  assert.deepEqual(await walk(store().openCursor()), [1, 2, 3, 4]); assert.deepEqual(await walk(store().openCursor(null, 'prev')), [4, 3, 2, 1]);
  assert.deepEqual(await walk(store().index('age').openCursor(null, 'nextunique')), [2, 1, 4]); assert.deepEqual(await walk(store().index('age').openKeyCursor(null, 'prevunique')), [4, 1, 2]);
  assert.deepEqual(await walk(store().openCursor(), (c) => { c.advance(2); return c.key; }), [1, 3]); assert.deepEqual(await walk(store().openCursor(), (c) => { if (c.key === 1) c.continue(4); else c.continue(); return c.key; }), [1, 4]);
  const t = db.transaction('p', 'readwrite'); await walk(t.objectStore('p').openCursor(), (c) => { if (c.key === 2) c.delete(); else c.update({ ...c.value, age: 1 }); c.continue(); return 0; });
  assert.deepEqual(ids(await done(store().index('age').getAll(1))), [1, 3, 4]);
  const bad = db.transaction('p', 'readwrite'); bad.objectStore('p').put({ id: 1, age: 77, mail: 'a' }); const r = bad.objectStore('p').put({ id: 9, mail: 'c' });
  await assert.rejects(finished(bad), { name: 'ConstraintError' }); assert.equal(r.error.name, 'ConstraintError'); assert.equal((await done(store().get(1))).age, 1, 'the whole transaction is undone');
  const kept = db.transaction('p', 'readwrite'); kept.objectStore('p').add({ id: 1 }).onerror = (e) => e.preventDefault(); kept.objectStore('p').put({ id: 8 }); await finished(kept); assert.equal((await done(store().get(8))).id, 8);
});

test('IndexedDB: a promise chain keeps its transaction, writers wait for each other, abort and upgrades', async () => {
  const { w } = boot({}, true), db = await openDb(w, 'q', 1, (d) => d.createObjectStore('s'));
  const add = async () => { const tx = db.transaction('s', 'readwrite'), s = tx.objectStore('s'); const n = (await done(s.get('n'))) || 0; await null; await null; s.put(n + 1, 'n'); return finished(tx); };
  await Promise.all([add(), add(), add()]); assert.equal(await done(db.transaction('s').objectStore('s').get('n')), 3);
  const tx = db.transaction('s', 'readwrite'); tx.objectStore('s').put(50, 'n'); setTimeout(() => {}, 0); const over = finished(tx).catch((e) => e); tx.abort(); await over; assert.equal(await done(db.transaction('s').objectStore('s').get('n')), 3);
  let asked = 0; db.onversionchange = () => { asked++; db.close(); };
  const db2 = await openDb(w, 'q', 3, (d, e, t) => { assert.equal(e.oldVersion, 1); t.objectStore('s').createIndex('i', 'i'); d.createObjectStore('z'); });
  assert.equal(asked, 1); assert.deepEqual([...db2.objectStoreNames], ['s', 'z']); assert.deepEqual([...db2.transaction('s').objectStore('s').indexNames], ['i']);
  await assert.rejects(openDb(w, 'q', 2), { name: 'VersionError' }); assert.deepEqual(await w.indexedDB.databases(), [{ name: 'q', version: 3 }]);
  db2.close(); const again = await openDb(w, 'q'); assert.equal(again.version, 3); again.close();
  await assert.rejects(openDb(w, 'q', 4, (d, _e, t) => { d.deleteObjectStore('s'); t.abort(); }), { name: 'AbortError' }); const back = await openDb(w, 'q'); assert.equal(back.version, 3); assert.ok(back.objectStoreNames.contains('s')); back.close();
  await done(w.indexedDB.deleteDatabase('q')); assert.deepEqual(await w.indexedDB.databases(), []); assert.equal(w.indexedDB.cmp('a', 1), 1);
});

test('IndexedDB: saved with the project, and back on the next run', async () => {
  const a = boot({}, true), db = await openDb(a.w, 'my/app', 1, (d) => d.createObjectStore('s', { keyPath: 'id' }).createIndex('n', 'n'));
  const tx = db.transaction('s', 'readwrite'); for (let i = 0; i < 40; i++) tx.objectStore('s').put({ id: i, n: -i, when: new Date(i), raw: new Uint8Array(30000).fill(i).buffer, $pf: 'mine', big: 5n }); await finished(tx); await wait(320);
  const kv = a.kv(); assert.ok(Object.keys(kv).length > 1, 'split into pieces'); assert.ok(Object.entries(kv).every(([k, v]) => k.startsWith(S.IDB_PREFIX) && k.length <= 200 && v.length <= 1024 * 1024));
  const b = boot({ kv }, true), again = await openDb(b.w, 'my/app', 1, () => assert.fail('no upgrade needed')), rows = await done(again.transaction('s').objectStore('s').index('n').getAll());
  assert.equal(rows.length, 40); assert.equal(rows[0].id, 39); assert.deepEqual(rows[0].when, new Date(39)); assert.equal(new Uint8Array(rows[0].raw)[5], 39); assert.equal(rows[0].$pf, 'mine'); assert.equal(rows[0].big, 5n);
  again.close(); await done(b.w.indexedDB.deleteDatabase('my/app')); await wait(320); assert.deepEqual(b.kv(), {}); assert.ok(b.msgs.some((m) => m.op === 'remove'));
});

test('IndexedDB: a database that is too large stays for the run and says so', async () => {
  const { w, msgs, kv } = boot({}, true), db = await openDb(w, 'big', 1, (d) => d.createObjectStore('s')); const tx = db.transaction('s', 'readwrite'); tx.objectStore('s').put('x'.repeat(5e6), 1); await finished(tx); await wait(320);
  assert.equal((await done(db.transaction('s').objectStore('s').get(1))).length, 5e6); assert.ok(msgs.some((m) => /larger than 4 MB/.test(m.text))); assert.deepEqual(kv(), {});
});
test('localStorage and IndexedDB share the 8 MB the studio keeps, so no database is saved with a piece missing', async () => {
  const { w, msgs, kv } = boot({}, true), fill = async (name, n) => { const db = await openDb(w, name, 1, (d) => d.createObjectStore('s')), tx = db.transaction('s', 'readwrite'); tx.objectStore('s').put('x'.repeat(n), 1); await finished(tx); db.close(); await wait(300); };
  await fill('a', 3.5e6); await fill('b', 3.5e6); const had = Object.keys(kv()).length; assert.equal(had, 8);
  await fill('c', 3.5e6); assert.equal(Object.keys(kv()).length, had, 'the third stays for this run only'); assert.ok(msgs.some((m) => /"c" does not fit in the 8 MB/.test(m.text)));
  assert.throws(() => w.localStorage.setItem('big', 'x'.repeat(2e6)), { name: 'QuotaExceededError' }); w.localStorage.setItem('small', '1'); w.sessionStorage.setItem('big', 'x'.repeat(2e6));
  assert.ok(Object.entries(kv()).reduce((n, [k, v]) => n + k.length + v.length, 0) <= 8 * 1024 * 1024);
  const next = boot({ kv: kv() }, true); assert.throws(() => next.w.localStorage.setItem('big', 'x'.repeat(2e6)), { name: 'QuotaExceededError' }, 'counted on the next run too');
  await done(w.indexedDB.deleteDatabase('a')); await wait(300); w.localStorage.setItem('big', 'x'.repeat(2e6));
});
