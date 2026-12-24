// The console tools in the real app: the game gallery with its in-browser compilers, HTML ports that run from disk, and
// the AI agent (with a scripted stand-in for the model) working through a whole job.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url); let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), out = join(root, 'tests', '.out'), PORT = 3221, URL0 = process.env.E2E_URL || 'http://localhost:' + PORT;
let server, browser; mkdirSync(out, { recursive: true });
before(async () => {
  if (!process.env.E2E_URL) { server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' }); for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); } }
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => { await browser?.close(); server?.kill(); });
const phone = async () => { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }), page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message)); return { ctx, page, errors }; };
async function player(page, seconds = 60, system = '') { for (let i = 0; i < seconds * 2; i++) { for (const f of page.frames()) { try { if (await f.evaluate((want) => window.PocketPlayer?.running && window.PocketPlayer.machine.frames > 60 && (!want || JSON.parse(document.getElementById('pp-meta').textContent).system === want), system)) return f; } catch { /* loading */ } } await page.waitForTimeout(500); } return null; }

test('gallery: a SNES and a PlayStation game compile in the browser and play', { timeout: 240000 }, async () => {
  const { ctx, page, errors } = await phone(); await page.goto(URL0);
  for (const [chip, name, kind] of [['SNES', 'Crag Caper', 'snes'], ['PlayStation', 'Starfall', 'psx']]) {
    await page.click('.st-open'); await page.click(`.st-tabs .chip:text-is("${chip}")`); await page.locator('.st-card', { hasText: name }).waitFor();
    if (chip === 'SNES') await page.screenshot({ path: join(out, 'gallery.png') });
    await page.locator('.st-card', { hasText: name }).click();
    const f = await player(page, 90, kind); if (!f) { await page.screenshot({ path: join(out, 'gallery-fail.png') }); assert.fail(name + ' never started: ' + (await page.locator('.pane-preview .logs').innerText().catch(() => ''))); }
    const count = () => f.evaluate(() => { const p = window.PocketPlayer.machine.picture(); return new Set(new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h)).size; });
    let colours = 0; for (let i = 0; i < 40 && (colours = await count()) <= 4; i++) await page.waitForTimeout(250); assert.ok(colours > 4, name + ' draws ' + colours + ' colours');
    await page.screenshot({ path: join(out, 'gallery-' + chip + '.png') });
    await page.click('.nav-btn:has-text("Projects")');
  }
  assert.deepEqual(errors, []); await ctx.close();
});

test('port to HTML: a GBA game and a DS game (bundled EmulatorJS) run from disk', { timeout: 240000 }, async () => {
  const { ctx, page, errors } = await phone(); await page.goto(URL0);
  for (const [tpl, ready] of [['New GBA game', () => window.PocketPlayer?.machine?.frames > 0 || !!document.getElementById('pp-play')], ['New Nintendo DS game', () => window.EJS_emulator?.gameManager?.getFrameNum() > 30]]) {
    await page.click(`.tpl:has-text("${tpl}")`); await page.click('.nav-btn:has-text("Preview")'); await page.locator('.emubar button:has-text("HTML")').waitFor({ timeout: 60000 });
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.click('.emubar button:has-text("HTML")')]);
    const file = join(out, 'port-' + tpl.replace(/^New | game$/g, '').replace(' ', '-') + '.html'); await dl.saveAs(file); const kb = readFileSync(file).length / 1024; assert.ok(kb > 200, 'the file holds a game and an emulator');
    const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, offline: true }), p2 = await c2.newPage(); await p2.goto(pathToFileURL(file).href);
    await p2.waitForFunction(ready, null, { timeout: 60000 }); await p2.waitForTimeout(500); await p2.screenshot({ path: file.replace('.html', '.png') }); console.log(tpl, Math.round(kb) + ' KB'); await c2.close();
    await page.click('.nav-btn:has-text("Projects")');
  }
  assert.deepEqual(errors, []); await ctx.close();
});

const call = (tool, args) => `<pf-call tool="${tool}">${JSON.stringify(args)}</pf-call>`;
/** Stands in for the model: answers each request with the next line of the script and keeps what it was asked. */
async function model(page, script) {
  const asked = [];
  await page.addInitScript(() => { try { localStorage.setItem('pforge.or.key', 'sk-or-v1-' + 'c'.repeat(48)); } catch { /* a sandboxed preview frame */ } });
  await page.route('https://openrouter.ai/api/v1/models', (r) => r.fulfill({ json: { data: [] } })); await page.route('**/api/ai/models', (r) => r.fulfill({ json: { models: [] } }));
  await page.route('https://openrouter.ai/api/v1/chat/completions', async (r) => {
    asked.push(JSON.parse(r.request().postData()).messages); const reply = script[Math.min(asked.length, script.length) - 1];
    await r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: reply } }] }) + '\n\ndata: [DONE]\n\n' });
  });
  return asked;
}
const told = (m) => { const c = m.at(-1).content; return typeof c === 'string' ? c : c.map((x) => x.text || '').join('\n'); };

test('home screen: a ROM file becomes one HTML file, with its save; DS, PlayStation programs and wrong files are handled', { timeout: 240000 }, async () => {
  const { ctx, page, errors } = await phone(), roms = join(root, 'tests', '.out', 'roms'), need = ['snes-platformer.sfc', 'ps1-platformer.exe', 'nes-platformer.nes'].map((f) => join(roms, f));
  assert.ok(need.every((f) => existsSync(f)), 'run npm run test:rom first: it builds the games');
  await page.goto(URL0); await page.click('.port-open'); await page.waitForTimeout(400); await page.screenshot({ path: join(out, 'port-empty.png') });
  await page.setInputFiles('.port input[type=file]', { name: 'holiday.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nope') }); await page.locator('.port .note.bad').waitFor(); assert.match(await page.locator('.port .note.bad').innerText(), /not a game file/);
  const make = async (files, title) => { await page.setInputFiles('.port input[type=file]', files); await page.locator('.port-file').waitFor(); if (title) await page.fill('.port input[maxlength]', title); const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.click('.port button:has-text("Make HTML file")')]); const f = join(out, 'one-' + dl.suggestedFilename()); await dl.saveAs(f); return f; };
  const boot = async (f, ready) => { const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, offline: true }), p2 = await c2.newPage(); await p2.goto(pathToFileURL(f).href); await p2.waitForFunction(ready, null, { timeout: 60000 }); return { p2, done: () => c2.close() }; };
  const snes = await make([need[0]], 'Crag & Co'); assert.match(snes, /one-Crag-Co\.html$/); await page.waitForTimeout(300); await page.screenshot({ path: join(out, 'port-done.png') }); assert.match(await page.locator('.port .note.ok').innerText(), /may not be sold/);
  let b = await boot(snes, () => document.getElementById('pp-play')?.textContent === 'Play'); assert.equal(await b.p2.locator('h1').innerText(), 'Crag & Co'); await b.p2.click('#pp-play'); await b.p2.waitForFunction(() => PocketPlayer.running); await b.done();
  b = await boot(await make([need[1]], 'Block Hop'), () => document.getElementById('pp-play')?.textContent === 'Play'); assert.equal(await b.p2.evaluate(() => JSON.parse(document.getElementById('pp-meta').textContent).system), 'psx'); await b.done();
  // A battery save travels along: an iNES file with the battery bit, and 8 KB of save data.
  const nes = readFileSync(need[2]); nes[6] |= 2; const sav = Buffer.alloc(8192, 0xa5); b = await boot(await make([{ name: 'led.nes', mimeType: '', buffer: nes }, { name: 'led.sav', mimeType: '', buffer: sav }], 'Saved'), () => document.getElementById('pp-play')?.textContent === 'Play');
  assert.equal(await b.p2.evaluate(() => { const s = PocketPlayer.machine.save(); return s ? s[100] : -1; }), 0xa5, 'the save is in the file'); await b.done();
  await page.click('.port button:has-text("Open as project")'); await page.waitForSelector('.brand-name:has-text("Saved")'); assert.ok(await player(page, 40)); assert.deepEqual(errors, []); await ctx.close();
});

test('agent mods a ROM: finds the text, writes a quoted edit, compares, ports the modded game', { timeout: 200000 }, async () => {
  const { ctx, page, errors } = await phone(), asked = await model(page, [
    call('rom.info', {}) + call('kb.read', { id: 'mod-a-game' }), call('rom.find_text', { query: 'POCKETFORGE' }), call('rom.make_mod_op', { at: '0x10', text: 'MOTH LAMP NES', length: 15, note: 'title' }),
    call('game.compare', { script: [{ wait: 90 }, { shot: 'title' }] }), call('port.html', { title: 'Moth Lamp' }), '<pf-done>The title now says MOTH LAMP NES. The original file is unchanged.</pf-done>'
  ]);
  await page.goto(URL0); await page.click('.tpl:has-text("NES homebrew")'); await page.waitForSelector('.subbar'); await page.click('.nav-btn:has-text("AI")'); await page.fill('.composer textarea', 'Rename the title to MOTH LAMP NES and give me an HTML file'); await page.click('.composer .send');
  await page.locator('.agent:not(.running) .ag-head').waitFor({ timeout: 120000 }); const report = await page.locator('.msg.assistant').last().innerText();
  if (process.env.SHOW) asked.forEach((m, i) => console.log('--- ' + i + '\n' + told(m).slice(0, 1500)));
  assert.match(told(asked[1]), /POCKETFORGE NES/); assert.match(told(asked[2]), /0x10/i); assert.match(told(asked[3]), /mods\/color-lab\.mod\.json/); assert.match(told(asked[4]), /pixels differ|look different/); assert.match(told(asked[5]), /exports\/moth-lamp\.html/);
  assert.match(report, /Done and checked/); assert.equal(asked.length, 6); await page.screenshot({ path: join(out, 'agent-report.png') });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.ag-files button:has-text("Save moth-lamp.html")')]); assert.equal(dl.suggestedFilename(), 'moth-lamp.html');
  await page.click('.nav-btn:has-text("Preview")'); const f = await player(page, 60); assert.ok(f); assert.deepEqual(errors, []); await ctx.close();
});

test('agent sees web pages and Nintendo 64 games in the live preview while the chat stays open on a phone', { timeout: 240000 }, async () => {
  const { ctx, page, errors } = await phone(), html = '<!doctype html><title>T</title><body style="background:#123;color:#fff"><button id="b" style="width:200px;height:80px;font-size:24px" onclick="this.textContent=\'Tapped\'">Tap here</button></body>';
  const asked = await model(page, ['<pf-file path="index.html">\n' + html + '\n</pf-file>\n' + call('preview.look', {}), call('preview.play', { steps: [{ tap: [90, 40] }, { wait: 300 }] }), '<pf-done>A page with a button.</pf-done>',
    call('examples.use', { system: 'n64', game: 'racing', title: 'Peak Run' }) + call('project.build', {}), call('preview.look', {}), call('preview.play', { steps: [{ press: 'start', ms: 300 }, { wait: 2500 }] }), '<pf-done>The race runs.</pf-done>']);
  await page.goto(URL0); await page.click('.nav-btn:has-text("AI")');
  const ask = async (t) => { await page.fill('.composer textarea', t); await page.click('.composer .send'); await page.locator('.agent.running').waitFor({ timeout: 10000 }); await page.locator('.agent:not(.running) .ag-head').waitFor({ timeout: 150000 }); return page.locator('.msg.assistant').last().innerText(); };
  assert.match(await ask('A page with one button'), /Done and checked/); assert.match(told(asked[1]), /button "Tap here"/); assert.ok(asked[1].at(-1).content.some((x) => x.type === 'image_url')); assert.match(told(asked[2]), /The picture changed[\s\S]*button "Tapped"/);
  assert.ok(await page.locator('.pane-ai').isVisible(), 'the chat stayed in front');
  await page.click('.nav-btn:has-text("Projects")'); await page.evaluate(() => { document.querySelector('.forge-label')?.scrollIntoView(); }); await page.fill('.forge textarea', 'A 3D racing game for the N64'); await page.click('.forge button[type="submit"]');
  await page.locator('.agent.running').waitFor({ timeout: 10000 }); await page.locator('.agent:not(.running) .ag-head').waitFor({ timeout: 150000 });
  if (process.env.SHOW) asked.slice(3).forEach((m, i) => console.log('--- ' + i + '\n' + told(m).slice(0, 900)));
  assert.match(told(asked[4]), /use preview\.look and preview\.play/); assert.match(told(asked[5]), /The game is running, frame/); assert.match(told(asked[6]), /The picture changed/); assert.match(await page.locator('.msg.assistant').last().innerText(), /Done and checked/);
  await page.screenshot({ path: join(out, 'agent-n64.png') }); assert.deepEqual(errors, []); await ctx.close();
});

test('agent: starts from an example, builds, plays, is held to checking its last change, ports to HTML', { timeout: 300000 }, async () => {
  const { ctx, page, errors } = await phone();
  const script = [
    'I will start from the closest example.\n<pf-plan>\n[ ] start from an example\n[ ] build and play\n[ ] rename it\n[ ] port to HTML\n</pf-plan>\n' + call('examples.list', { system: 'snes' }) + call('kb.read', { id: 'c-consoles' }),
    call('examples.use', { system: 'snes', game: 'platformer', title: 'Paper Crane' }), call('project.build', {}),
    call('game.play', { script: [{ wait: 120 }, { press: ['start'], frames: 10 }, { hold: ['right'], frames: 60 }, { shot: 'running' }] }),
    '<pf-edit path="rom.json">\n<<<<<<< SEARCH\n  "title": "Paper Crane"\n=======\n  "title": "Paper Crane 2"\n>>>>>>> REPLACE\n</pf-edit>\n<pf-done>Finished.</pf-done>',
    call('project.build', {}) + call('game.play', { script: [{ wait: 150 }, { shot: 'title' }] }),
    call('port.html', { title: 'Paper Crane' }),
    '<pf-plan>\n[x] start from an example\n[x] build and play\n[x] rename it\n[x] port to HTML\n</pf-plan>\n<pf-done>Paper Crane is ready, as a ROM and as one HTML file.</pf-done>'
  ];
  const asked = await model(page, script);
  await page.goto(URL0); await page.click('.nav-btn:has-text("AI")'); await page.fill('.composer textarea', 'Make a SNES platformer about a paper crane'); await page.click('.composer .send');
  await page.locator('.ag-call').first().waitFor({ timeout: 30000 }); await page.waitForTimeout(6000); await page.screenshot({ path: join(out, 'agent-live.png') });
  await page.locator('.agent:not(.running) .ag-head').waitFor({ timeout: 200000 }); await page.waitForTimeout(400); await page.screenshot({ path: join(out, 'agent-done.png'), fullPage: false });
  const last = (i) => told(asked[i]), report = await page.locator('.msg.assistant').last().innerText();
  if (process.env.SHOW) asked.forEach((m, i) => console.log('--- ' + i + '\n' + last(i).slice(0, 1500)));
  assert.equal(asked.length, 8, 'eight turns: ' + report); assert.match(last(1), /Crag Caper/); assert.match(last(1), /Always start from an example/);
  assert.match(last(3), /Build succeeded/); assert.ok(asked[4].at(-1).content.some?.((x) => x.type === 'image_url'), 'the model gets a screenshot of the running game');
  assert.match(last(5), /not accepted yet/); assert.match(last(7), /exports\/paper-crane\.html/); assert.match(report, /Done and checked/);
  await page.click('.nav-btn:has-text("Preview")'); assert.ok(await player(page, 60), 'the finished game runs in the preview');
  assert.deepEqual(errors, []); await ctx.close();
});
