// Real emulators, served by the app itself (self-hosted EmulatorJS 4.2.3 with the mGBA and FCEUmm cores):
//   PF_EMU_CORES=mgba,fceumm npm run build   (after: npm run emu:install -- mgba fceumm)
// Covers: both homebrew games boot and react to input; mods (file toggle, ROM Lab edit, AI-written mod
// with a dry run that refuses a bad edit); save states stored in the project and resumed; unsupported systems.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3218, URL0 = process.env.E2E_URL || 'http://localhost:' + PORT;
const man = existsSync(join(root, 'public', 'vendor', 'manifest.json')) ? JSON.parse(readFileSync(join(root, 'public', 'vendor', 'manifest.json'), 'utf8')) : {};
const cores = man.emulatorjs?.cores || [];
const skip = !(cores.includes('mgba') && cores.includes('fceumm')) && 'self-hosted mgba + fceumm cores not built (see header)';
let server, browser;

before(async () => {
  if (skip) return;
  if (!process.env.E2E_URL) {
    server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
    for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

async function open() {
  const ctx0 = await browser.newContext({ viewport: { width: 1000, height: 820 } }); await ctx0.addInitScript(() => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', '{"aiAgent":false}'); } catch { /* a sandboxed preview frame */ } }); const page = await ctx0.newPage();
  const logs = [];
  page.on('console', (m) => logs.push(m.text()));
  await page.goto(URL0);
  await page.waitForSelector('.forge-label');
  return { page, logs, frame: page.frameLocator('.pane-preview iframe.frame') };
}
async function started(page, logs, from = 0) {
  const t0 = Date.now();
  while (!logs.slice(from).some((l) => /Emulator started|Game started/.test(l)) && Date.now() - t0 < 60000) await page.waitForTimeout(250);
  assert.ok(logs.slice(from).some((l) => /Emulator started|Game started/.test(l)), 'emulator started; last logs: ' + logs.slice(-6).join(' | '));
  await page.waitForTimeout(1500);
}
/** Pixel statistics of the emulator canvas (screenshots, since the core renders with WebGL). */
async function grab(page, frame, region) {
  const png = await frame.locator('canvas').first().screenshot();
  return page.evaluate(async ([b64, r]) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const [x0, y0, x1, y1] = r ? [r[0] * img.width, r[1] * img.height, r[2] * img.width, r[3] * img.height].map(Math.round) : [0, 0, img.width, img.height];
    const d = g.getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)).data;
    let sum = 0; const colors = new Set();
    for (let i = 0; i < d.length; i += 4) { sum += d[i] + d[i + 1] * 3 + d[i + 2] * 7; colors.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); }
    return { sum, colors: colors.size, corner: Array.from(g.getImageData(Math.round(img.width * 0.12), Math.round(img.height * 0.08), 1, 1).data.slice(0, 3)) };
  }, [png.toString('base64'), region || null]);
}
/** Switches the running game from PocketCore, the default, to an EmulatorJS core. */
const engine = async (page, logs, core) => { if (!core) return; const n = logs.length; await page.selectOption('select[aria-label="Emulator core"]', core); while (!logs.slice(n).some((l) => l.includes('Emulator started: ' + core))) { assert.ok(logs.length < 1e5); await page.waitForTimeout(250); } await page.waitForTimeout(1500); };
const press = (frame, id, ms = 120) => frame.locator('body').evaluate(async (b, [i, t]) => {
  if (window.PocketPlayer) { PocketPlayer.press([{ 8: 'a', 7: 'right' }[i]], Math.round(t * 0.06)); PocketPlayer.run(4); return; }
  const gm = window.EJS_emulator.gameManager; gm.simulateInput(0, i, 1); await new Promise((r) => setTimeout(r, t)); gm.simulateInput(0, i, 0);
}, [id, ms]);
const studioLogs = (page) => page.evaluate(() => window.PocketStudio.logs().join('\n'));
const TITLE = [0.25, 0.2, 0.75, 0.32];   // where the NES title text is drawn

for (const core of ['', 'fceumm']) test(`NES homebrew boots in ${core || 'PocketCore'}: title, A changes the background, D-pad moves the star`, { skip, timeout: 120000 }, async () => {
  const { page, logs, frame } = await open();
  await page.click('.tpl:has-text("NES homebrew")');
  await started(page, logs); await engine(page, logs, core);
  const a = await grab(page, frame);
  assert.ok(a.colors >= 3, 'draws text and a sprite');
  await press(frame, 8);                                  // RetroPad A
  await page.waitForTimeout(400);
  const b = await grab(page, frame);
  assert.notDeepEqual(b.corner, a.corner, 'background colour changed after A');
  await press(frame, 7, 600);                             // RetroPad right
  const c = await grab(page, frame);
  assert.notEqual(c.sum, b.sum, 'star moved');
  await page.context().close();
});

for (const core of ['', 'mgba']) test(`GBA homebrew in ${core || 'PocketCore'}: the example mod recolours the player when switched on`, { skip, timeout: 120000 }, async () => {
  const { page, logs, frame } = await open();
  await page.click('.tpl:has-text("GBA homebrew")');
  await started(page, logs); await engine(page, logs, core);
  const plain = await grab(page, frame);
  const n = logs.length;
  await page.click('.emubar label.check:has-text("Mod") input');
  await started(page, logs, n);
  assert.match(await studioLogs(page), /Edit 1 \(color\)/, 'mod edits logged in the studio console');
  const modded = await grab(page, frame);
  assert.notEqual(modded.sum, plain.sum, 'player and spark colours differ');
  await page.context().close();
});

test('AI mod: the reply writes a mod file, the dry run refuses a bad edit, apply re-runs the game with new text', { skip, timeout: 150000 }, async () => {
  const { page, logs, frame } = await open();
  let request = '';
  await page.route('https://openrouter.ai/api/v1/models', (r) => r.fulfill({ json: { data: [] } }));
  await page.route('**/api/ai/models', (r) => r.fulfill({ json: { models: [] } }));
  await page.route('https://openrouter.ai/api/v1/chat/completions', async (r) => {
    request = JSON.parse(r.request().postData()).messages.at(-1).content;
    const mod = { rom: 'color-lab.nes', enabled: true, fixChecksum: true, ops: [
      { type: 'text', find: 'POCKETFORGE NES', to: 'AI MOD WORKS!', note: 'title' },
      { type: 'text', at: '0x10', from: 'NOT THE TITLE', to: 'X', note: 'deliberately wrong' }
    ], cheats: [] };
    const reply = 'Changing the title.\n<pf-file path="mods/color-lab.mod.json">\n' + JSON.stringify(mod, null, 2) + '\n</pf-file>\nRun it to see the new title.';
    await r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: reply } }] }) + '\n\ndata: [DONE]\n\n' });
  });
  await page.evaluate(() => localStorage.setItem('pforge.or.key', 'sk-or-v1-' + 'm'.repeat(48)));
  await page.reload(); await page.waitForSelector('.forge-label');
  await page.click('.tpl:has-text("NES homebrew")');
  await started(page, logs);
  const before = await grab(page, frame, TITLE);
  await page.click('.nav-btn:has-text("AI")');
  await page.fill('.composer textarea', 'Change the title to AI MOD WORKS!');
  await page.click('.composer .send');
  await page.waitForSelector('.review');
  assert.match(request, /# ROM: color-lab\.nes \(NES \/ Famicom/); assert.match(request, /0x000010: "POCKETFORGE NES"/); assert.match(request, /mods\/color-lab\.mod\.json \(exists: edit it\)/);
  assert.match(await page.locator('.review').innerText(), /Dry run on color-lab\.nes: 1 of 2 edits apply/);
  assert.match(await page.locator('.review').innerText(), /expected "NOT THE TITLE"/);
  const n = logs.length;
  await page.click('.review .btn.primary');
  await page.click('.nav-btn:has-text("Preview")');
  await started(page, logs, n);
  const afterMod = await grab(page, frame, TITLE);
  assert.notEqual(afterMod.sum, before.sum, 'title pixels changed');
  await page.context().close();
});

for (const core of ['', 'fceumm']) test(`ROM Lab text edit and save states in ${core || 'PocketCore'}: stored in saves/, resumed on the next run`, { skip, timeout: 150000 }, async () => {
  const { page, logs, frame } = await open();
  await page.click('.tpl:has-text("NES homebrew")');
  await started(page, logs); await engine(page, logs, core);
  await page.click('.emubar button:has-text("ROM Lab")');
  await page.click('.romlab .seg button:has-text("Text")');
  await page.click('.strings .str:has-text("D-PAD MOVES THE STAR")');
  await page.fill('.strings input', 'ARROWS MOVE THE STAR');
  let n = logs.length;
  await page.click('.strings button:has-text("Add")');
  await page.waitForSelector('.toast:has-text("Added to mods/color-lab.mod.json")');
  await page.keyboard.press('Escape');
  await started(page, logs, n);
  assert.match(await studioLogs(page), /"D-PAD MOVES THE STAR" → "ARROWS MOVE THE STAR"/);
  // Save a state through the emulator's own button; the studio stores it in the project.
  const fresh = await grab(page, frame);
  await press(frame, 8);
  await page.waitForTimeout(400);
  const saved = await grab(page, frame);
  assert.notDeepEqual(saved.corner, fresh.corner, 'background changed before saving');
  if (core) await frame.locator('body').evaluate(() => window.EJS_emulator.elements.bottomBar.saveState[0].click()); else { await frame.locator('#pp-bar button:has-text("Menu")').click(); await frame.locator('#pp-menu button:has-text("Save state")').click(); }
  await page.waitForSelector('.toast:has-text("Save state stored in saves/color-lab.state")', { timeout: 15000 });
  n = logs.length;
  await page.click('.pane-preview .run');
  await started(page, logs, n);
  assert.match(await studioLogs(page), /Resuming from saves\/color-lab\.state/);
  await page.waitForTimeout(1000);
  assert.deepEqual((await grab(page, frame)).corner, saved.corner, 'the saved background colour is back, so the state was loaded');
  await page.context().close();
});

test('unsupported systems are recognised and explained', { skip, timeout: 60000 }, async () => {
  const { page, frame } = await open();
  await page.click('.tpl:has-text("Blank page")');
  await page.evaluate(() => window.PocketStudio.files());
  await page.click('.nav-btn:has-text("Code")');
  await page.click('.ibtn[aria-label="More file actions"]');
  await page.click('.menu button:has-text("Upload files here")');
  await page.setInputFiles('.sheet input[type=file][multiple]', { name: 'game.3ds', mimeType: 'application/octet-stream', buffer: Buffer.alloc(1024) });
  await page.waitForSelector('.toast:has-text("Upload: 1 file")').catch(async (e) => { await page.screenshot({ path: join(root, 'tests', '.out', 'upload-fail.png') }); throw e; });
  await page.click('.nav-btn:has-text("Preview")');
  await page.selectOption('select[aria-label="Page to run"]', 'game.3ds');
  await page.waitForTimeout(1500);
  assert.match(await frame.locator('body').innerText(), /Nintendo 3DS is not supported yet/);
  await page.context().close();
});
