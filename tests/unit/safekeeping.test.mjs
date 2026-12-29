// Nothing gets lost: revisions between tabs, Recently deleted, clean-up that never touches another tab's unsaved files,
// and the whole-studio backup (lib/core/safekeeping.ts, store.ts, tabs.ts, backup.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { fakeIDB, fakeLocks } from './_fake-idb.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'safekeeping.mjs');
await build({ stdin: { contents: "export * from './lib/core/safekeeping'; export * from './lib/core/store'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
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
