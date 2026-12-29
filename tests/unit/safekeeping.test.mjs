// Nothing gets lost: revisions between tabs, Recently deleted, clean-up that never touches another tab's unsaved files,
// and the whole-studio backup (lib/core/safekeeping.ts, store.ts, tabs.ts, backup.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateRawSync, crc32 as zcrc } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { fakeIDB, fakeLocks } from './_fake-idb.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'safekeeping.mjs');
await build({ stdin: { contents: "export * from './lib/core/safekeeping'; export * from './lib/core/store'; export * from './lib/core/backup'; export * from './lib/core/ziplite'; export * from './lib/ai/keys'; export { PREF_KEY, DEFAULTS, savePrefs, loadPrefs } from './lib/core/prefs'; export { PROVIDER_IDS } from './lib/ai/providers'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const S = await import(out);
const DAY = 86400000, NOW = Date.UTC(2026, 11, 29);
const proj = (id, files = { 'index.html': '<p>hi' }, more = {}) => ({ id, name: id, template: null, createdAt: 1, updatedAt: 1, files, kv: {}, chat: [], ...more });
const bin = (id, size = 3) => ({ bin: true, id, size, mime: 'image/png' });
const until = async (f) => { for (let i = 0; i < 200; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 5)); } assert.fail('never happened: ' + f); };

/** Opens "tabs" of the studio on one shared fake browser. */
async function browser() {
  const idb = fakeIDB(), locks = fakeLocks();
  globalThis.indexedDB = idb.indexedDB;
  const tabs = [];
  return {
    idb,
    async tab() {
      const l = locks.tab(); Object.defineProperty(navigator, 'locks', { value: l, configurable: true });
      const s = new S.StoreImpl(); s.heard = []; s.onOther = (m) => s.heard.push(m);
      assert.equal(await s.init(), 'idb');
      s.quit = () => { s.tabs.close(); l.close(); };
      tabs.push(s); return s;
    },
    end() { tabs.forEach((t) => t.quit()); delete globalThis.indexedDB; }
  };
}

test('revision rules: a save needs the revision it started from; old records count as revision 0', () => {
  const p = proj('a');
  assert.equal(S.nextRecord(undefined, p, null).rev, 1, 'new project');
  assert.equal(S.nextRecord(p, p, 0).rev, 1, 'a record from before revisions');
  assert.equal(S.nextRecord({ ...p, rev: 4 }, p, 4).rev, 5);
  const why = (stored, base) => { try { S.nextRecord(stored, p, base); } catch (e) { assert.equal(e.name, 'ConflictError'); return e.why; } };
  assert.equal(why({ ...p, rev: 5 }, 4), 'newer');
  assert.equal(why({ ...p, rev: 5 }, 0), 'newer');
  assert.equal(why({ ...p, rev: 5, deletedAt: 9 }, 5), 'deleted');
  assert.equal(why(undefined, 5), 'gone');
  assert.equal(why(p, null), 'newer', 'a new project never replaces one');
});

test('a page that closed before its save finished: its work comes back, and never over a newer version', async () => {
  const b = await browser(), t = await b.tab(), edit = (p, text, at) => ({ ...p, files: { 'index.html': text }, updatedAt: at }), left = () => b.idb.stores.get('snapshots').rows.has('left-a');
  const one = await t.put(proj('a'), null);
  t.leave(edit(one, 'last words', 5), 1, 1); await t.pickUp('a'); let now = await t.get('a'); assert.equal(now.files['index.html'], 'last words'); assert.equal(now.rev, 2); assert.equal(left(), false); assert.equal((await t.snapshots('a')).length, 0);
  await t.put(edit(now, 'saved after all', 9), 2); t.leave(edit(now, 'saved after all', 9), 2, 5); await t.pickUp('a'); assert.equal((await t.get('a')).rev, 3); assert.equal(left(), false);
  await t.put(edit(now, 'first half', 12), 3); t.leave(edit(now, 'both halves', 13), 3, 12); await t.pickUp('a'); now = await t.get('a'); assert.equal(now.files['index.html'], 'both halves'); assert.equal(now.rev, 5);
  await t.put(edit(now, 'from another tab', 20), 5); t.leave(edit(now, 'mine', 19), 5, 13); await t.pickUp('a'); assert.equal((await t.get('a')).files['index.html'], 'from another tab');
  const kept = await t.snapshots('a'); assert.deepEqual(kept.map((s) => [s.label, s.files['index.html'], s.left]), [['Unsaved when the page closed', 'mine', undefined]]); assert.equal(left(), false); await t.pickUp('a'); await t.pickUp('nothing'); b.end();
});
test('a page that closes: its unsaved version is kept also when the browser calls off the write to the database', async () => {
  const keep = new Map(), was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { get length() { return keep.size; }, key: (i) => [...keep.keys()][i] ?? null, getItem: (k) => keep.get(k) ?? null, setItem: (k, v) => { keep.set(k, String(v)); }, removeItem: (k) => { keep.delete(k); } } });
  const b = await browser(), t = await b.tab(), edit = (p, text, at) => ({ ...p, files: { 'index.html': text }, updatedAt: at }), calledOff = async () => { const { rows } = b.idb.stores.get('snapshots'); await until(() => rows.has('left-a')); rows.delete('left-a'); }, text = async () => (await t.get('a')).files['index.html'];
  try {
    const one = await t.put(proj('a'), null);
    t.leave(edit(one, 'last words', 5), 1, 1); await calledOff(); await t.pickUp('a'); assert.equal(await text(), 'last words'); assert.equal(keep.size, 0);
    await t.put(edit(one, 'from another tab', 9), 2); t.leave(edit(one, 'mine', 8), 2, 5); await calledOff(); await t.pickUp('a'); assert.equal(await text(), 'from another tab');
    assert.deepEqual((await t.snapshots('a')).map((s) => [s.label, s.files['index.html'], s.left]), [['Unsaved when the page closed', 'mine', undefined]]); assert.equal(keep.size, 0);
    await t.putBlob('pic', new Blob(['abc'])); t.leave({ ...edit(one, 'with a picture', 10), files: { 'index.html': 'with a picture', 'p.png': bin('pic') } }, 3, 9); await calledOff(); t.quit();
    const next = await b.tab(); await next.gcBlobs(); assert.ok(await next.getBlob('pic'), 'clean-up at the start waits for it'); await next.pickUp('a'); assert.equal(await text(), 'with a picture');
    t.leave(edit(one, 'x'.repeat(3e6), 12), 4, 10); assert.equal(keep.size, 0, 'too large for the small store'); await t.pickUp('a'); assert.equal((await text()).length, 3e6);
    t.leave(edit(one, 'gone', 15), 5, 12); await t.purge(['a'], true); assert.equal(keep.size, 0, 'deleted for good means everywhere');
    t.leave(proj('b'), 0, 0); assert.equal(keep.size, 1); await t.clearAll(); assert.equal(keep.size, 0);
  } finally { b.end(); if (was) Object.defineProperty(globalThis, 'localStorage', was); else delete globalThis.localStorage; }
});

test('changes are saved after a pause, and at the latest after five seconds when they never pause', () => {
  assert.equal(S.saveIn(NOW, NOW), 600); assert.equal(S.saveIn(NOW, NOW + 4700), 300); assert.equal(S.saveIn(NOW, NOW + 9000), 0);
  let since = NOW, due = NOW + S.saveIn(since, NOW); for (let t = NOW + 16; t < due; t += 16) due = t + S.saveIn(since, t);      // a game that stores its score every frame
  assert.ok(due <= NOW + 5000 + 16);
});

test('Recently deleted: 30 days, and a wrong clock never removes early', () => {
  assert.equal(S.daysLeft(NOW, NOW), 30); assert.equal(S.daysLeft(NOW - 29.5 * DAY, NOW), 1); assert.equal(S.daysLeft(NOW - 40 * DAY, NOW), 0);
  assert.equal(S.expired(NOW - 30 * DAY + 1, NOW), false); assert.equal(S.expired(NOW - 30 * DAY, NOW), true); assert.equal(S.expired(NOW + 90 * DAY, NOW), false);
});

test('backup reminder: only with 3 older projects, no recent backup and no recent dismissal', () => {
  const o = { projects: 3, oldest: NOW - 20 * DAY, last: 0, dismissed: 0, now: NOW };
  assert.equal(S.backupDue(o), true);
  assert.equal(S.backupDue({ ...o, projects: 2 }), false); assert.equal(S.backupDue({ ...o, oldest: NOW - DAY }), false);
  assert.equal(S.backupDue({ ...o, last: NOW - 13 * DAY }), false); assert.equal(S.backupDue({ ...o, last: NOW - 14 * DAY }), true);
  assert.equal(S.backupDue({ ...o, dismissed: NOW - 3 * DAY }), false);
  assert.equal(S.lastBackupText(0, NOW), 'No backup yet.'); assert.equal(S.lastBackupText(NOW - 3 * DAY, NOW), 'Last backup: 3 days ago.'); assert.equal(S.lastBackupText(NOW - DAY, NOW), 'Last backup: yesterday.');
});

test('memory mode: save, delete, restore and purge follow the same rules', async () => {
  delete globalThis.indexedDB;
  const s = new S.StoreImpl(); assert.equal(await s.init(), 'memory');
  await s.putBlob('b1', new Blob(['abc'])); await s.put(proj('a', { 'a.png': bin('b1') }), null);
  await s.del('a', 1000);
  assert.deepEqual([(await s.list()).length, (await s.trash()).length], [0, 1]);
  assert.equal(await s.gcBlobs(), 0); assert.ok(await s.getBlob('b1'), 'files of a deleted project stay');
  await s.restore('a'); assert.equal((await s.list())[0].deletedAt, undefined);
  await s.purge(['a']); assert.ok(await s.get('a'), 'only deleted projects can be removed for good');
  await s.del('a', 1000); assert.equal(await s.purgeExpired(1000 + 31 * DAY), 1);
  assert.equal(await s.get('a'), undefined); assert.equal(await s.getBlob('b1'), undefined, 'its files are freed');
});

test('two tabs: the second save of an old version is refused and changes nothing; the other tab hears about saves', async () => {
  const b = await browser(), one = await b.tab(), two = await b.tab();
  await one.put(proj('a'), null);
  const [x, y] = [await one.get('a'), await two.get('a')];
  x.files['index.html'] = 'one'; y.files['index.html'] = 'two';
  const res = await Promise.allSettled([one.put(x, 1), two.put(y, 1)]);
  assert.deepEqual(res.map((r) => r.status), ['fulfilled', 'rejected']); assert.equal(res[1].reason.why, 'newer');
  assert.equal((await two.get('a')).files['index.html'], 'one');
  assert.equal((await two.put(y, 2)).rev, 3, 'fine once it knows the newer revision');
  await until(() => two.heard.some((m) => m.type === 'saved' && m.rev === 2));
  assert.ok(!two.heard.some((m) => m.rev === 3), 'a tab does not hear itself');
  await one.del('a'); await assert.rejects(two.put(y, 3), (e) => e.why === 'deleted');
  await until(() => two.heard.some((m) => m.type === 'deleted'));
  await one.purge(['a']); await assert.rejects(two.put(y, 3), (e) => e.why === 'gone');
  assert.equal(await two.get('a'), undefined, 'a late save does not bring a removed project back');
  b.end();
});

test('records from before this version open, save and delete', async () => {
  const b = await browser(), one = await b.tab();
  const old = proj('old'); b.idb.stores.get('projects').rows.set('old', old);
  assert.equal((await one.list()).length, 1);
  assert.equal((await one.put({ ...old, name: 'new name' }, S.revOf(old))).rev, 1);
  await one.del('old'); assert.equal((await one.trash())[0].name, 'new name');
  b.end();
});

test('clean-up never runs while another tab is open, so unsaved files there are safe', async () => {
  const b = await browser(), one = await b.tab(), two = await b.tab();
  await one.putBlob('unsaved', new Blob(['x'])); b.idb.stores.get('blobs').rows.set('junk', new Blob(['old']));
  assert.equal(await two.gcBlobs(), -1); assert.ok(b.idb.stores.get('blobs').rows.has('unsaved'));
  assert.equal(await one.gcBlobs(), -1);
  one.quit();
  assert.equal(await two.gcBlobs(), 2, 'both are really unused once the other tab is gone');
  await two.putBlob('mine', new Blob(['y'])); assert.equal(await two.gcBlobs(), 0, 'files of this session are kept');
  b.idb.stores.get('blobs').rows.set('open', new Blob(['z'])); two.holds = () => [{ 'z.png': bin('open') }];
  assert.equal(await two.gcBlobs(), 0, 'files of the open project are kept, saved or not');
  b.end();
});

test('a tab that opens during a clean-up writes its first file only after it', async () => {
  const b = await browser(), one = await b.tab(); const order = [];
  let go; const sweeping = one.tabs.alone(() => { order.push('sweep starts'); return new Promise((r) => { go = () => { order.push('sweep ends'); r(); }; }); });
  await until(() => go);
  const two = await b.tab(), wrote = two.putBlob('n', new Blob(['n'])).then(() => order.push('file written'));
  await new Promise((r) => setTimeout(r, 40)); assert.deepEqual(order, ['sweep starts']);
  go(); await sweeping; await wrote;
  assert.deepEqual(order, ['sweep starts', 'sweep ends', 'file written']);
  b.end();
});

test('without a way to see other tabs, clean-up deletes nothing', async () => {
  const b = await browser(); Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  const s = new S.StoreImpl(); await s.init(); b.idb.stores.get('blobs').rows.set('junk', new Blob(['old']));
  assert.equal(await s.gcBlobs(), -1); assert.ok(b.idb.stores.get('blobs').rows.has('junk')); s.tabs.close(); b.end();
});

test('deleted project keeps files and checkpoints until it is removed for good', async () => {
  const b = await browser(), s = await b.tab();
  await s.putBlob('b1', new Blob(['1'])); await s.putBlob('b2', new Blob(['2'])); await s.putBlob('shared', new Blob(['3']));
  await s.put(proj('a', { 'a.png': bin('b1'), 's.png': bin('shared') }), null); await s.addSnapshot('a', 'cp', { 'b.png': bin('b2') });
  await s.put(proj('b', { 's.png': bin('shared') }), null);
  await s.del('a'); await s.gcBlobs();
  const blobs = b.idb.stores.get('blobs').rows; assert.deepEqual([...blobs.keys()], ['b1', 'b2', 'shared']);
  assert.equal((await s.snapshots('a')).length, 1);
  await s.purge(['a']);
  assert.deepEqual([...blobs.keys()], ['shared'], 'only files nothing else uses are freed'); assert.equal((await s.snapshots('a')).length, 0);
  b.end();
});

test('storage full: the save fails, says so, and the stored version stays', async () => {
  const b = await browser(), s = await b.tab(); await s.put(proj('a'), null);
  b.idb.refuse = (store) => store === 'projects';
  await assert.rejects(s.put(proj('a', { x: 'y' }), 1), (e) => e.name === 'StorageError' && e.full && /Storage is full/.test(e.message));
  assert.deepEqual(Object.keys((await s.get('a')).files), ['index.html']);
  b.idb.refuse = 'at once'; await assert.rejects(s.put(proj('a', { x: 'y' }), 1), (e) => e.name === 'StorageError' && e.full, 'also when the browser refuses straight away');
  b.idb.refuse = (store) => store === 'snapshots';
  await assert.rejects(s.addSnapshot('a', 'cp', {}), (e) => e.full);
  b.end();
});

test('a newer version of the app in another tab: this tab stops saving with a message instead of pretending', async () => {
  const b = await browser(), s = await b.tab(); await s.put(proj('a'), null);
  [...b.idb.conns].forEach((c) => c.onversionchange());
  await assert.rejects(s.put(proj('a'), 1), /updated in another tab/);
  b.end();
});

test('a dropped connection is opened again', async () => {
  const b = await browser(), s = await b.tab(); await s.put(proj('a'), null);
  [...b.idb.conns].forEach((c) => { c.close(); c.onclose(); });
  assert.equal((await s.put(proj('a'), 1)).rev, 2);
  b.end();
});

/* ----- backup ----- */
const deflate = (b) => new Uint8Array(deflateRawSync(b)), inflate = (b, size) => new Uint8Array(inflateRawSync(b, { maxOutputLength: size }));
const memory = async () => { delete globalThis.indexedDB; const s = new S.StoreImpl(); await s.init(); return s; };
const write = async (s, more = {}) => S.writeBackup({ projects: await s.list(), prefs: S.DEFAULTS, checkpoints: true, now: NOW, snapshots: (id) => s.snapshots(id), blob: (id) => s.getBlob(id), deflate, ...more });
const into = (s) => ({ projects: () => s.list(), taken: async (id) => !!(await s.get(id)), blob: (id) => s.getBlob(id), putBlob: (id, b) => s.putBlob(id, b), dropBlobs: (ids) => s.dropBlobs(ids), putProject: (p) => s.put(p, null), putCheckpoint: (id, l, f, at) => s.addSnapshot(id, l, f, at), uid: S.uid });
const studio = async () => {
  const s = await memory(), bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) & 255);
  await s.putBlob('rom', new Blob([bytes])); await s.putBlob('old', new Blob(['old picture']));
  await s.put(proj('p1', { 'index.html': '<h1>héllo ✓</h1>', 'src/a b.js': 'x'.repeat(5000), 'game.gba': bin('rom', 5000), 'empty.txt': '' }, { name: 'My game', kv: { best: '42' }, emu: { 'game.gba': { system: 'gba', resume: true } }, lastFile: 'src/a b.js', chat: [{ role: 'user', content: 'make it', at: 5 }, { role: 'assistant', content: 'done', at: 6, model: 'm', shot: 'data:image/png;base64,AAAA' }] }), null);
  await s.addSnapshot('p1', 'first', { 'index.html': 'older text', 'game.gba': bin('rom', 5000), 'pic.png': bin('old', 11) }, 1000);
  await s.addSnapshot('p1', 'second', { 'index.html': 'older text' }, 2000);
  await s.put(proj('p2', { 'main.py': 'print(1)' }), null);
  return { s, bytes };
};
/** Changes parts of a backup and makes its list of contents match again, as an attacker would. */
async function forge(zip, change) {
  const dir = await S.readDirectory(zip), w = new S.ZipWriter(deflate), files = {};
  for (const [n, e] of dir) files[n] = new Uint8Array(await (await S.readEntry(zip, e, inflate)).arrayBuffer());
  const txt = (n) => JSON.parse(new TextDecoder().decode(files[n])), put = (n, v) => { files[n] = typeof v === 'string' ? new TextEncoder().encode(v) : v; };
  const m = txt('pocketstudio-backup.json'); change({ files, m, txt, put }); delete files['pocketstudio-backup.json']; m.files = [];
  for (const n of Object.keys(files)) m.files.push({ path: n, ...(await w.add(n, files[n])) });
  await w.add('pocketstudio-backup.json', new TextEncoder().encode(JSON.stringify(m)));
  return w.finish();
}

test('zip: other programs can read it, and it reads back byte for byte', async () => {
  assert.equal(S.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(S.crc32(new Uint8Array([4, 5]), S.crc32(new Uint8Array([1, 2, 3]))), zcrc(Buffer.from([1, 2, 3, 4, 5])));
  const { s, bytes } = await studio(), { zip } = await write(s), dir = await S.readDirectory(zip);
  assert.deepEqual(new Uint8Array(await (await S.readEntry(zip, dir.get('projects/001-My-game/files/game.gba'), inflate)).arrayBuffer()), bytes);
  const at = join(root, 'tests', '.out', 'backup.zip'); writeFileSync(at, Buffer.from(await zip.arrayBuffer()));
  let ok = ''; try { ok = execFileSync('python3', ['-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), z.read("projects/001-My-game/files/index.html").decode())', at], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf8' } }).trim(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (ok) assert.equal(ok, 'None <h1>héllo ✓</h1>');
});

test('a project from a link that was never run here still waits for the Run button after a backup', async () => {
  const { s } = await studio(); await s.put(proj('p3', undefined, { shared: true }), null);
  const t = await memory(); await S.restoreBackup(await S.readBackup((await write(s)).zip, inflate, NOW), into(t));
  assert.equal((await t.get('p3')).shared, true); assert.equal((await t.get('p1')).shared, undefined);
});

test('backup and restore on an empty studio: everything is the same again', async () => {
  const { s, bytes } = await studio(), w = await write(s); assert.deepEqual([w.projects, w.checkpoints, w.missing], [2, 2, []]);
  const names = [...(await S.readDirectory(w.zip)).keys()]; assert.equal(names.filter((n) => /game\.gba|older/.test(n)).length, 3, 'a file shared by checkpoints is stored once: ' + names);
  const b = await S.readBackup(w.zip, inflate, NOW); assert.equal(b.createdAt, NOW); assert.deepEqual(b.dropped, []);
  const t = await memory(), r = await S.restoreBackup(b, into(t));
  assert.deepEqual([r.added.sort(), r.copies, r.same, r.failed, r.checkpoints, r.lostCheckpoints], [['My game', 'p2'], [], [], [], 2, 0]);
  const [a, c] = [await s.get('p1'), await t.get('p1')];
  for (const k of ['name', 'template', 'createdAt', 'updatedAt', 'kv', 'emu', 'chat', 'lastFile']) assert.deepEqual(c[k], a[k], k);
  assert.equal(c.files['index.html'], a.files['index.html']); assert.equal(c.files['empty.txt'], ''); assert.equal(c.files['src/a b.js'], a.files['src/a b.js']);
  assert.notEqual(c.files['game.gba'].id, 'rom', 'ids from the file are never used for stored data');
  assert.deepEqual(new Uint8Array(await (await t.getBlob(c.files['game.gba'].id)).arrayBuffer()), bytes);
  const cp = await t.snapshots('p1'); assert.deepEqual(cp.map((x) => [x.label, x.at]), [['second', 2000], ['first', 1000]]);
  assert.equal(cp[1].files['game.gba'].id, c.files['game.gba'].id); assert.equal(await (await t.getBlob(cp[1].files['pic.png'].id)).text(), 'old picture');
});

test('restore never changes what is here: same skipped, different comes in as a copy, a second restore adds nothing', async () => {
  const { s } = await studio(), { zip } = await write(s), again = async () => S.restoreBackup(await S.readBackup(zip, inflate, NOW), into(s));
  let r = await again(); assert.deepEqual([r.same.length, r.added, r.copies], [2, [], []]);
  const p = await s.get('p1'); p.files['index.html'] = 'my newer work'; await s.put(p, p.rev);
  r = await again(); assert.deepEqual([r.same, r.copies], [['p2'], ['My game (from backup)']]);
  assert.equal((await s.get('p1')).files['index.html'], 'my newer work');
  r = await again(); assert.deepEqual([r.same.length, r.copies], [2, []], 'the copy is recognised');
  await s.del('p2'); r = await again(); assert.equal(r.added.length, 1, 'a deleted project comes back beside the one in Recently deleted'); assert.equal((await s.trash()).length, 1);
});

test('backup without checkpoints, and a file whose data is gone', async () => {
  const { s } = await studio(); await s.dropBlobs(['rom']);
  const w = await write(s, { checkpoints: false }); assert.equal(w.checkpoints, 0); assert.deepEqual(w.missing, ['My game: game.gba']);
  const b = await S.readBackup(w.zip, inflate, NOW); assert.deepEqual(b.projects[0].checkpoints, []); assert.equal(b.projects[0].files.length, 3);
});

test('no key, token, base address or access code ever gets into a backup', async () => {
  const ls = new Map(); globalThis.localStorage = { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  const secrets = S.PROVIDER_IDS.map((id, i) => 'sk-SECRETKEY' + String(i).padStart(2, '0') + 'abcdefghijkl');
  S.PROVIDER_IDS.forEach((id, i) => S.setKey(id, secrets[i])); S.setBase('custom', 'https://SECRETHOST.example/v1'); S.setBase('local', 'http://localhost:9/SECRETLOCAL');
  localStorage.setItem('pforge.gh.token', 'github_pat_SECRETGH'); localStorage.setItem('pforge.term.code', 'SECRETCODE');
  assert.ok([...ls.values()].join().includes(secrets.at(-1)), 'the keys really are in this browser');
  S.savePrefs({ ...S.DEFAULTS, theme: 'midnight' }); ls.set(S.PREF_KEY, JSON.stringify({ ...JSON.parse(ls.get(S.PREF_KEY)), aiKey: 'SECRETPREF', githubToken: 'SECRETPREF2' }));
  const { s } = await studio(), p = await s.get('p1'); await s.put({ ...p, apiKey: 'SECRETFIELD', chat: [{ role: 'user', content: 'hi', at: 1, key: 'SECRETCHAT' }], emu: { 'game.gba': { system: 'gba', token: 'SECRETEMU' } } }, p.rev);
  const { zip } = await write(s, { prefs: { ...S.loadPrefs().prefs, extra: 'SECRETEXTRA' } }), dir = await S.readDirectory(zip);
  for (const [n, e] of dir) { const t = n + await (await S.readEntry(zip, e, inflate)).text(); assert.ok(!/SECRET/.test(t), n + ' holds a secret'); }
  delete globalThis.localStorage;
});

test('a damaged, cut off, foreign or newer file is refused before anything is written', async () => {
  const { s } = await studio(), { zip } = await write(s), read = (z) => S.readBackup(z, inflate, NOW);
  await assert.rejects(read(new Blob(['not a zip'])), /not a ZIP/); await assert.rejects(read(new Blob([])), /not a ZIP/);
  await assert.rejects(read(zip.slice(0, zip.size - 40)), /ZIP/); await assert.rejects(read(zip.slice(0, 900)), /ZIP/);
  const raw = new Uint8Array(await zip.arrayBuffer()), at = (await S.readDirectory(zip)).get('projects/001-My-game/files/game.gba').offset + 200;
  raw[at] ^= 1; await assert.rejects(read(new Blob([raw])), /damaged/);
  const other = new S.ZipWriter(deflate); await other.add('index.html', new TextEncoder().encode('hi')); await assert.rejects(read(other.finish()), /not a PocketStudio backup/);
  await assert.rejects(read(await forge(zip, ({ m }) => { m.version = 2; })), /newer PocketStudio/);
  await assert.rejects(read(await forge(zip, ({ files }) => { delete files['projects/002-p2/project.json']; })), /missing/);
  await assert.rejects(read(await forge(zip, ({ files }) => { delete files['projects/002-p2/files/main.py']; })), /missing/);
  await assert.rejects(read(await forge(zip, ({ put }) => put('projects/002-p2/project.json', '{oops'))), /damaged/);
  for (let i = 0; i < 60; i++) { const c = raw.slice(); c[at] ^= 1; for (let k = 0; k < 4; k++) c[(i * 7919 + k * 104729) % c.length] ^= 1 << (i % 8); await read(new Blob([c])).catch((e) => assert.ok(e instanceof Error && !(e instanceof RangeError), String(e))); }
});

test('a hostile backup: bad paths, prototype keys, outside pictures and lies about size', async () => {
  const { s } = await studio(), { zip } = await write(s), J = 'projects/001-My-game/project.json';
  const z = await forge(zip, ({ txt, put }) => {
    const p = txt(J); const at = 'files/index.html';
    p.files.push({ path: '../../evil.js', at }, { path: '/abs.js', at }, { path: '.git/config', at }, { path: '__proto__', at: 'files/game.gba', bin: true }, { path: 'constructor', at }, { path: 'index.html', at: 'files/empty.txt' });
    p.chat.push({ role: 'assistant', content: 'x', at: 1, shot: 'https://evil.example/pixel.png' }, { role: 'root', content: 'no' }, null, 7);
    p.name = '  \u0000Evil\nname ' + 'z'.repeat(300); p.updatedAt = 9e18; p.kv.big = 'x'.repeat(2e6); p.kv.n = 5;
    put(J, JSON.stringify(p).replace('"kv":{', '"kv":{"__proto__":"polluted",').replace('"emu":{', '"emu":{"__proto__":{"system":"x"},'));
  });
  const b = await S.readBackup(z, inflate, NOW), p = b.projects[0];
  assert.deepEqual(p.files.map((f) => f.path), ['index.html', 'src/a b.js', 'game.gba', 'empty.txt']); assert.equal(b.dropped.length, 6);
  assert.deepEqual(p.chat.map((c) => [c.role, c.shot]), [['user', undefined], ['assistant', 'data:image/png;base64,AAAA'], ['assistant', undefined]]);
  assert.deepEqual(p.kv, { best: '42' }); assert.deepEqual(Object.keys(p.emu), ['game.gba']); assert.equal({}.system, undefined);
  assert.ok(p.meta.name.length <= 60 && !/[\n\u0000]/.test(p.meta.name)); assert.equal(p.meta.updatedAt, NOW);
  await assert.rejects(S.readBackup(await forge(zip, ({ txt, put }) => put(J, JSON.stringify({ ...txt(J), id: '../x' }))), inflate, NOW), /valid id/);
  await assert.rejects(S.readBackup(await forge(zip, ({ txt, put }) => put(J, JSON.stringify({ ...txt(J), files: Array.from({ length: 5001 }, (_, i) => ({ path: 'f' + i, at: 'files/index.html' })) }))), inflate, NOW), /more than 5000 files/);
  const raw = new Uint8Array(await zip.arrayBuffer()), v = new DataView(raw.buffer); let k = raw.length - 22; k = v.getUint32(k + 16, true); v.setUint32(k + 24, 4e9, true);
  await assert.rejects(S.readBackup(new Blob([raw]), inflate, NOW), /damaged/, 'an entry that claims to unpack to 4 GB is not unpacked');
});

test('storage runs full during a restore: what came in stays, the rest is reported, half a project is not left behind', async () => {
  const { s } = await studio(), b = await S.readBackup((await write(s)).zip, inflate, NOW), t = await memory(), io = into(t);
  const r = await S.restoreBackup(b, { ...io, putProject: async (p) => { if (p.name === 'My game') throw Object.assign(new Error('Storage is full.'), { full: true }); return io.putProject(p); } });
  const i = b.projects.findIndex((p) => p.meta.name === 'My game');
  assert.equal(r.failed.length, b.projects.length - i); assert.equal(r.added.length, i); assert.equal(t.mem.blobs.size, 0);
});
