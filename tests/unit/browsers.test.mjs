// Where Firefox and Safari differ from Chromium: storage that loses its connection, the on-screen keyboard, storage that
// is cleared after a week, sound that a phone call stops, frames for other sites, and zooming into small text fields.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { fakeIDB } from './_fake-idb.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = async (name, contents) => { const out = join(root, 'tests', '.out', name + '.mjs'); await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' }); return import(out); };
const proj = (id, more = {}) => ({ id, name: id, template: null, createdAt: 1, updatedAt: 1, files: { 'index.html': 'one' }, kv: {}, chat: [], ...more });
const store = async (t) => { const S = await load('browsers-store', "export * from './lib/core/store'"), idb = fakeIDB(); globalThis.indexedDB = idb.indexedDB; const s = new S.StoreImpl(); assert.equal(await s.init(), 'idb'); t.after(() => { s.tabs.close(); delete globalThis.indexedDB; }); return { S, idb, s }; };

test('storage: a connection the browser dropped without a word is opened again, once', async (t) => {
  const { idb, s } = await store(t), a = await s.put(proj('a'), null);
  // The page slept; Safari ended the connection and sent no close event.
  for (const d of [...idb.conns]) d.close();
  assert.equal((await s.get('a')).name, 'a'); assert.equal(idb.conns.size, 1);
  for (const d of [...idb.conns]) d.close();
  assert.equal((await s.put({ ...a, name: 'a2' }, a.rev)).rev, a.rev + 1); assert.equal((await s.get('a')).name, 'a2');
  // It can also end in the middle of a transaction. Nothing of that was stored, so it is safe to do it again.
  const lost = () => new DOMException('Connection to Indexed Database server lost. Refresh the page to try again', 'UnknownError');
  idb.lose = lost(); assert.equal((await s.get('a')).name, 'a2');
  idb.lose = lost(); assert.equal((await s.put({ ...a, name: 'a3' }, a.rev + 1)).rev, a.rev + 2, 'saved once, not twice'); assert.equal((await s.get('a')).rev, a.rev + 2);
});

test('storage: other faults are not tried again, and a tab that was told to close stays closed', async (t) => {
  const { idb, s } = await store(t), a = await s.put(proj('a'), null);
  idb.lose = new DOMException('Unable to store record in object store', 'UnknownError'); await assert.rejects(s.get('a'), /Unable to store/);
  let tries = 0; idb.refuse = () => { tries++; return true; }; await assert.rejects(s.put({ ...a, name: 'b' }, a.rev), /Storage is full/); assert.equal(tries, 1); idb.refuse = null;
  for (const d of [...idb.conns]) d.onversionchange(); await assert.rejects(s.get('a'), /updated in another tab/); assert.equal(idb.conns.size, 0);
});

test('storage: after the browser cleared it, new work can still be saved', async (t) => {
  const { idb, s } = await store(t); await s.put(proj('a'), null); idb.evict();
  assert.deepEqual(await s.list(), [], 'gone, and it says so'); await s.put(proj('b'), null); await s.addSnapshot('b', 'x', {}); assert.deepEqual((await s.list()).map((p) => p.id), ['b']); assert.equal((await s.snapshots('b')).length, 1);
});

test('project pictures come back after the connection was dropped', async (t) => {
  const T = await load('browsers-thumbs', "export * from './lib/preview/thumbs'"), idb = fakeIDB(), pic = 'data:image/png;base64,AAAA'; globalThis.indexedDB = idb.indexedDB; t.after(() => { delete globalThis.indexedDB; });
  assert.equal(await T.saveThumb('a', pic), true); const kept = idb.stores.get('t').rows; kept.set('b', pic);
  for (const d of [...idb.conns]) { d.close(); d.onclose?.(); }
  assert.equal(await T.getThumb('b'), pic);
});

test('on-screen keyboard: the studio keeps to the part that is left; pinching in is not a keyboard', async () => {
  const { keyboardRoom } = await load('browsers', "export * from './lib/core/browser'");
  const vv = (height, offsetTop = 0, scale = 1) => ({ height, offsetTop, scale });
  assert.deepEqual(keyboardRoom(vv(760), 760, true), { up: false, pin: null });
  assert.deepEqual(keyboardRoom(vv(664), 760, true), { up: false, pin: null }, 'the address bar came back');
  assert.deepEqual(keyboardRoom(vv(424, 0), 760, true), { up: true, pin: { top: 0, height: 424 } });
  assert.deepEqual(keyboardRoom(vv(424.4, 180.6), 760, true), { up: true, pin: { top: 181, height: 424 } }, 'Safari moved the page up under it');
  assert.deepEqual(keyboardRoom(vv(424), 760, false), { up: false, pin: null }, 'a smaller window on a computer');
  assert.deepEqual(keyboardRoom(vv(380, 90, 2), 760, true), { up: false, pin: null }, 'zoomed in twice');
  assert.deepEqual(keyboardRoom(vv(212, 90, 2), 760, true), { up: true, pin: null }, 'zoomed in with the keyboard: left where the person put it');
});

test('asking the browser to keep the projects: no surprise question in Firefox, one plain word in Safari', async () => {
  const { engineOf, keepProjects } = await load('browsers', "export * from './lib/core/browser'");
  const UA = { firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1', crios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0 Mobile/15E148 Safari/604.1', chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36' };
  assert.deepEqual(Object.values(UA).map(engineOf), ['gecko', 'webkit', 'webkit', 'blink']);
  const ask = async (ua, o = {}) => { const did = []; await keepProjects({ ua, installed: false, told: false, persisted: async () => false, persist: async () => { did.push('asked'); return false; }, tell: () => did.push('told'), ...o }); return did; };
  assert.deepEqual(await ask(UA.firefox), [], 'Firefox shows a question of its own: only from the button in Settings');
  assert.deepEqual(await ask(UA.chrome), ['asked']); assert.deepEqual(await ask(UA.safari), ['asked', 'told']); assert.deepEqual(await ask(UA.safari, { told: true }), ['asked']);
  assert.deepEqual(await ask(UA.safari, { installed: true }), ['asked'], 'an installed app is not cleared after a week'); assert.deepEqual(await ask(UA.safari, { persisted: async () => true }), []);
  assert.deepEqual(await ask(UA.safari, { persist: async () => true }), []); assert.deepEqual(await ask(UA.safari, { persisted: async () => { throw new Error('no storage manager'); } }), ['asked', 'told']);
});

test('an outside server in the preview: only where this browser can show one', async () => {
  const { canFrameOthers } = await load('browsers', "export * from './lib/core/browser'");
  assert.equal(canFrameOthers(true, { credentialless: false }), true, 'Chromium'); assert.equal(canFrameOthers(true, {}), false, 'Firefox: isolated, and no frames without credentials'); assert.equal(canFrameOthers(false, {}), true, 'Safari: not isolated, so nothing is refused');
});

test('sound: it plays with the ring switch off, and comes back after a phone call', async (t) => {
  const A = await load('browsers-audio', "export * from './lib/audio/context'"), L = await load('browsers-live', "export { Live } from './lib/tune/live'; export { newTune } from './lib/tune/model'");
  const made = []; class Ctx { constructor() { made.push(this); this.state = 'suspended'; this.asked = 0; } resume() { this.asked++; return this.no ? Promise.reject(new Error('not now')) : ((this.state = 'running'), Promise.resolve()); } }
  const session = { type: 'auto' }; Object.defineProperty(navigator, 'audioSession', { value: session, configurable: true }); t.after(() => { delete navigator.audioSession; });
  globalThis.window = { webkitAudioContext: Ctx }; t.after(() => { delete globalThis.window; });
  const c = A.makeAudio(); assert.equal(c, made[0]); assert.equal(session.type, 'playback');
  A.wakeAudio(c); assert.equal(c.state, 'running'); assert.equal(c.asked, 1); A.wakeAudio(c); assert.equal(c.asked, 1); c.state = 'interrupted'; A.wakeAudio(c); assert.equal(c.state, 'running', 'Safari calls it interrupted, not suspended');
  c.state = 'interrupted'; c.no = true; A.wakeAudio(c); await new Promise((r) => setTimeout(r)); // a refusal must not end up as an unhandled error
  // A tune that was playing asks again by itself, but not forty times a second.
  const gain = () => ({ gain: { value: 1, setTargetAtTime() {} }, connect: (x) => x, disconnect() {} }), src = () => ({ connect() {}, disconnect() {}, start() {}, stop() {} });
  const f = { sampleRate: 8000, currentTime: 0, state: 'running', destination: {}, asked: 0, resume() { f.asked++; return Promise.reject(new Error('still on the phone')); }, close: async () => {}, createGain: gain, createAnalyser: () => ({}), createBuffer: (_n, len) => { const d = new Float32Array(len); return { getChannelData: () => d }; }, createBufferSource: src };
  const live = new L.Live(L.newTune(), () => f); live.play({ at: 0, step: 0 }, true); clearInterval(live.timer); assert.equal(f.asked, 0);
  f.state = 'interrupted'; for (let i = 0; i < 120; i++) live.pump(); assert.ok(f.asked >= 2 && f.asked <= 4, 'asked ' + f.asked + ' times in three seconds'); f.state = 'running'; const n = f.asked; for (let i = 0; i < 120; i++) live.pump(); assert.equal(f.asked, n); live.stop();
});

test('phones: no text field is small enough for Safari to zoom into it', () => {
  const css = readFileSync(join(root, 'app', 'globals.css'), 'utf8'), rule = /@media \(pointer: coarse\) \{\s*:root input, :root select, :root textarea \{ font-size: max\(16px, 1em\) !important; \}\s*\}/;
  assert.match(css, rule);
});
