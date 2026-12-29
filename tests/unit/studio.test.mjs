// The studio's own actions (lib/studio) without a screen: what happens when an AI, the person and a running game change a
// project at the same moment. Needs fflate, react and the template bundle, so it is skipped where they are missing; it runs on GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), out = join(root, 'tests', '.out', 'studio.mjs');
const skip = !(await import('fflate').catch(() => null)) || !(await import('react').catch(() => null)) || !existsSync(join(root, 'lib/templates/bundle.generated.ts')) ? 'needs packages and the template bundle' : false;
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; };
const pause = (ms = 5) => new Promise((r) => setTimeout(r, ms));
let A, AI, S, Store, get, set;
if (!skip) {
  const nothing = () => {}; Object.assign(globalThis, { localStorage: mem(), sessionStorage: mem(), window: globalThis, addEventListener: nothing, removeEventListener: nothing, location: { origin: 'https://pf.test', hash: '' }, matchMedia: () => ({ matches: false, addEventListener: nothing }) });
  globalThis.document = { visibilityState: 'visible', baseURI: 'https://pf.test/', addEventListener: nothing, removeEventListener: nothing, querySelector: () => null, querySelectorAll: () => [], documentElement: { style: { setProperty: nothing }, dataset: {} } };
  await build({ stdin: { contents: "export * as A from './lib/studio/actions'; export * as AI from './lib/studio/ai'; export * as S from './lib/studio/state'; export { Store } from './lib/core/store'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', packages: 'external', external: ['@/components/*'], outfile: out, logLevel: 'error' });
  ({ A, AI, S, Store } = await import(out)); ({ get, set } = S);
  await Store.init(); assert.equal(Store.mode, 'memory');
}
const names = () => Object.keys(get().project.files).sort();
const add = (name, text = '') => A.replaceFiles({ ...get().project.files, [name]: text });          // as the AI writes a file

test('files the AI writes while a question is open stay', { skip }, async () => {
  await A.createProject('One', { 'a.js': '1', 'b.js': '2' }, null, 'code');
  const del = A.deleteFile('a.js'); await pause(); add('x.js'); add('y.js'); get().dialog.resolve(true); await del; assert.deepEqual(names(), ['b.js', 'x.js', 'y.js']);
  const made = A.newFile(); await pause(); add('z1.js'); add('z2.js'); get().dialog.resolve('new.js'); await made; assert.deepEqual(names(), ['b.js', 'new.js', 'x.js', 'y.js', 'z1.js', 'z2.js']);
});
test('typing during an import stays, and an import never lands in a project opened since', { skip }, async () => {
  const p = await A.createProject('Import', { 'b.js': '2' }, null, 'code'), put = Store.putBlob; Store.putBlob = async (...a) => { await pause(30); return put.apply(Store, a); };
  try {
    const done = A.importInto([{ path: 'p.png', bytes: new Uint8Array([1]) }, { path: 'empty.txt', bytes: new Uint8Array(0) }]); await pause(10); A.setFileText('b.js', 'typed'); assert.equal(await done, 2);
    assert.deepEqual([names(), get().project.files['b.js'], get().project.files['empty.txt']], [['b.js', 'empty.txt', 'p.png'], 'typed', '']);
    const late = A.importInto([{ path: 'q.png', bytes: new Uint8Array([1]) }]); await pause(10); await A.createProject('Next', { 'n.js': '' }, null, 'code'); assert.equal(await late, 0); assert.deepEqual(names(), ['n.js']);
  } finally { Store.putBlob = put; }
  await A.openProject(p.id); assert.equal(get().project.files['b.js'], 'typed');
});
test('a view opened while a template is on its way stays open', { skip }, async () => {
  A.setView('projects'); await A.createFromTemplate('blank'); assert.equal(get().view, 'code');
  A.setView('projects'); const id = get().project.id, made = A.createFromTemplate('blank'); A.setView('preview'); await made; assert.notEqual(get().project.id, id); assert.equal(get().view, 'preview');
});
test('opening the project that is open keeps what waits for review', { skip }, async () => {
  const p = await A.createProject('Review', { 'b.js': '2' }, null, 'code'), proposal = [{ path: 'b.js' }]; set((s) => ({ ai: { ...s.ai, proposal } }));
  await A.openProject(p.id, 'projects'); assert.equal(get().ai.proposal, proposal); assert.equal(get().view, 'projects');
});
test('an answer goes to the project that asked, and a double tap asks once', { skip }, async () => {
  const one = await A.createProject('Asks', { 'b.js': 'one' }, null, 'code'), enc = new TextEncoder(), real = globalThis.fetch; let calls = 0, finish = null;
  globalThis.fetch = async (u) => { if (!/chat/.test(String(u))) return new Response('{}', { status: 404 }); calls++; return new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"Sure. <pf-file path=\\"b.js\\">NEW</pf-file>"}}]}\n\n')); finish = () => { c.enqueue(enc.encode('data: [DONE]\n\n')); c.close(); }; } }), { headers: { 'content-type': 'text/event-stream' } }); };
  try {
    localStorage.setItem('pforge.or.key', 'k'.repeat(40)); set({ aiConnected: true }); A.setPrefs({ aiAutoApply: true });
    const both = Promise.all([AI.send('hello'), AI.send('hello')]); while (!finish) await pause();
    await A.createProject('Other', { 'b.js': 'other' }, null, 'code'); finish(); await both;
    assert.equal(calls, 1); assert.deepEqual([get().project.name, get().project.files['b.js'], get().project.chat, get().ai.busy, get().ai.proposal], ['Other', 'other', [], false, null]);
    await A.openProject(one.id); assert.deepEqual(get().project.chat.map((m) => m.role), ['user', 'assistant']); assert.equal(get().project.files['b.js'], 'one');
    A.setFileText('b.js', 'after'); assert.equal(await A.flushSave(), true, 'the revision is known here');
  } finally { globalThis.fetch = real; set({ aiConnected: false }); A.setPrefs({ aiAutoApply: false }); }
});
test('changes that never pause are saved all the same; a delete can be undone', { skip, timeout: 20000 }, async () => {
  const p = await A.createProject('Busy', { 'b.js': '2' }, null, 'code'), from = Date.now(); let saved = false;
  while (!saved && Date.now() - from < 9000) { A.setFileText('b.js', 'n' + Date.now()); await pause(16); saved = (await Store.get(p.id)).files['b.js'] !== '2'; }
  assert.ok(saved); await A.deleteProject(p.id); assert.equal(get().project, null); get().toasts.at(-1).action.run(); await pause(50); assert.equal(get().project?.id, p.id);
});
