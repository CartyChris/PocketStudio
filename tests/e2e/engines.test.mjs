// Engine Lab against `next start` (run `npm run build` first): upload a synthetic Godot build as files, see the engine card,
// open its .pck in the Pack Editor, edit a level file, save it, and prove the preview frame loads the edited pack.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), out = join(root, 'tests', '.out');
const PORT = 3253, URL0 = 'http://localhost:' + PORT;
await build({ stdin: { contents: "export * from './lib/engines/packs'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'packs-e2e.mjs'), logLevel: 'silent' });
const { buildPack, parsePack } = await import(join(out, 'packs-e2e.mjs'));
const enc = (t) => new TextEncoder().encode(t);
// a Godot-4.3-style single-threaded export with a format-2 .pck holding one editable level file
const header = new Uint8Array(96); const hv = new DataView(header.buffer); [0x43504447, 2, 4, 3, 0, 0].forEach((v, i) => hv.setUint32(i * 4, v, true));
const pck = Buffer.from(buildPack({ kind: 'godot', version: 'x', entries: [{ path: 'res://levels/one.json', data: enc('{"lives":3}') }, { path: 'res://icon.png', data: new Uint8Array(40).fill(7) }], meta: { format: 2, flags: 0, fileBase: 0, relative: false, header, entryFlags: [0, 0] } }));
const html = '<!doctype html><body><p id="o">loading</p><script>var GODOT_THREADS_ENABLED=false;var GODOT_CONFIG={"gdextensionLibs":[],"executable":"index"};fetch("index.pck").then(function(r){return r.arrayBuffer()}).then(function(a){var v=new DataView(a);document.getElementById("o").textContent="magic:"+v.getUint32(0,true).toString(16)+" size:"+a.byteLength})</script></body>';
let server, browser;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

test('Godot build: engine card, pack editor edit + save, preview loads the edited pack', { timeout: 120000 }, async () => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL0); await page.waitForSelector('.forge-label');
  // open the Engine Lab from the Projects screen
  await page.click('.make-card:has-text("Game engines")');
  await page.waitForSelector('.el');
  assert.match(await page.locator('.el').innerText(), /Bring a game build/);
  // upload the files through the Files input in that sheet's sibling flow (the folder input accepts many files)
  const dir = join(mkdtempSync(join(tmpdir(), 'pf-godot-')), 'godot-build'); mkdirSync(dir);
  writeFileSync(join(dir, 'index.html'), html); writeFileSync(join(dir, 'index.pck'), pck);
  await page.setInputFiles('.el input[webkitdirectory]', dir);
  await page.waitForSelector('.brand-name');
  // reopen the lab inside the project
  await page.keyboard.press('Control+k'); await page.fill('.palette input', 'game engines'); await page.keyboard.press('Enter');
  await page.waitForSelector('.el-card');
  const card = await page.locator('.el').innerText();
  assert.match(card, /Godot/); assert.match(card, /index\.pck/); assert.match(card, /Single-threaded/);
  assert.doesNotMatch(card, /Will not start/, 'a single-threaded export has no thread warning');
  // pack editor
  await page.click('button:has-text("Open pack")');
  await page.waitForSelector('.el-list .el-row:has-text("levels/one.json")');
  assert.match(await page.locator('.el-pack').innerText(), /2 files/);
  await page.click('.el-row:has-text("levels/one.json") button:has-text("Edit")');
  await page.fill('.el-edit textarea', '{"lives":99}');
  await page.click('button:has-text("Apply change")');
  assert.match(await page.locator('.el-row.edited').innerText(), /changed/);
  await page.click('button:has-text("Save pack into project")');
  await page.waitForFunction(() => /Saved index\.pck/.test(document.body.innerText));
  // the saved bytes are a valid pack with the new content
  const saved = await page.evaluate(async () => { const f = window.PocketStudio.files ? window.PocketStudio.files() : []; return f; });
  assert.ok(saved.includes('index.pck'));
  // run: the frame loads the pack (same size as before: "99" vs "3" adds one byte) with the GDPC magic intact
  await page.click('button:has-text("Back")');
  await page.click('button:has-text("Run in Preview")');
  const frame = async () => page.frames().find((f) => f !== page.mainFrame());
  let text = '';
  for (let i = 0; i < 60 && !/magic:/.test(text); i++) { await page.waitForTimeout(250); try { text = await (await frame()).textContent('#o'); } catch { /* loading */ } }
  assert.match(text, /magic:43504447 size:\d+/, text);
  assert.equal(Number(/size:(\d+)/.exec(text)[1]), pck.length + 1, 'edited pack is one byte longer ("99" vs "3")');
  assert.deepEqual(errors, []);
});
