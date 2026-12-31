// The Claude artifact build (npm run build:artifact) under a stand-in host: strict Content-Security-Policy
// (no eval, network limited to the page's own files and a few script CDNs), NO cross-origin headers,
// and a simulated `window.claude` runtime (sample + downloads). See tests/artifact/serve.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = join(root, 'dist-artifact');
const skip = !existsSync(join(dist, 'index.html')) && 'run npm run build:artifact first';
const PORT = 3241, URL0 = 'http://localhost:' + PORT + '/';
let server, browser;

before(async () => {
  if (skip) return;
  server = spawn(process.execPath, [join(root, 'tests', 'artifact', 'serve.mjs'), dist, String(PORT)], { stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

/** A page with a simulated Claude runtime. `reply` decides what Claude answers. */
async function open(reply = () => 'Done.', viewport = { width: 1100, height: 820 }, prefs = { aiAgent: false }) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript((p) => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', JSON.stringify(p)); } catch { /* a preview frame */ } }, prefs);
  await ctx.exposeFunction('__pfReply', (input) => reply(input));
  await ctx.addInitScript(() => {
    window.__sampled = []; window.__saved = [];
    const sample = Object.assign(async (input, o = {}) => {
      window.__sampled.push({ input, tier: o.modelTier, web: !!o.webSearch });
      const text = await window.__pfReply(input);
      for (let i = 40; i < text.length; i += 40) o.onText?.({ text: text.slice(0, i), delta: text.slice(i - 40, i) });
      o.onText?.({ text, delta: '' });
      return { text, truncated: false, ...(o.webSearch ? { sources: [{ url: 'https://example.org/mod', title: 'A mod' }] } : {}) };
    }, { limits: async () => ({ maxPromptBytes: 262144 }), json: async () => ({}) });
    const downloads = { save: async (r) => { window.__saved.push({ name: r.filename, size: r.data.size ?? r.data.length, head: typeof r.data === 'string' ? r.data.slice(0, 40) : r.data.text ? (await r.data.slice(0, 40).text()) : '' }); return { saved: true }; } };
    window.claude = { use: async (n) => (n === 'sample' ? sample : n === 'downloads' ? downloads : null) };
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|unsafe-eval/.test(m.text())) errors.push(m.text()); });
  await page.goto(URL0);
  await page.waitForSelector('.forge-label', { timeout: 30000 });
  return { page, errors };
}
const studioLogs = (page) => page.evaluate(() => window.PocketStudio.logs().join('\n'));
async function waitLog(page, re, ms = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (re.test(await studioLogs(page))) return true; await page.waitForTimeout(300); }
  assert.fail('no log matching ' + re + '; last: ' + (await studioLogs(page)).slice(-400));
}

test('boots under the artifact rules, fills the screen, self-check passes, terminal explains itself', { skip, timeout: 90000 }, async () => {
  const { page, errors } = await open();
  const h = await page.evaluate(() => document.querySelector('.app').getBoundingClientRect().height);
  assert.ok(h > 800, 'app fills the viewport: ' + h);
  await page.click('.nav-btn:has-text("Settings")');
  await page.waitForSelector('h2:has-text("This copy")');
  await page.waitForFunction(() => !document.body.innerText.includes('Checking…'), null, { timeout: 20000 });
  const text = await page.locator('.pane-settings').innerText();
  for (const l of ['WebAssembly: TypeScript compiler', 'Background workers: Editor', 'App files: Editor', 'Claude \\(AI\\): Available', 'Downloads \\(ZIP and HTML export\\): Available']) assert.match(text, new RegExp(l), l);
  // The viewer does not open an artifact's own files in a tab: licence texts are shown in the page.
  await page.click('.pane-settings a:text-is("mgba")'); assert.match(await page.locator('.licence pre').innerText(), /Mozilla Public License/); await page.click('.licence button'); assert.equal(await page.locator('.licence').count(), 0);
  assert.equal(await page.locator('.forge-mic').count(), 0, 'no microphone button where the microphone is never allowed');
  await page.click('.nav-btn:has-text("Terminal")'); await page.waitForSelector('.pane-terminal h2');
  assert.match(await page.locator('.pane-terminal').innerText(), /not part of the Claude artifact version/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('games: NES and GBA start in PocketCore, a mod is applied, and EmulatorJS still runs from its packaged parts', { skip, timeout: 150000 }, async () => {
  const { page, errors } = await open();
  await page.click('.tpl:has-text("NES homebrew")');
  await waitLog(page, /Game started: NES/);
  assert.deepEqual(await page.locator('select[aria-label="Emulator core"] option').allInnerTexts(), ['PocketCore (instant)', 'fceumm'], 'only emulators that this version carries');
  await page.selectOption('select[aria-label="Emulator core"]', 'fceumm'); await waitLog(page, /Emulator started: fceumm/);
  assert.equal(await page.frameLocator('.pane-preview iframe.frame').locator('.ejs_menu_bar').evaluate((e) => getComputedStyle(e).position), 'absolute', 'the emulator has its style sheet');
  await page.click('.nav-btn:has-text("Projects")');
  await page.click('.tpl:has-text("GBA homebrew")');
  await waitLog(page, /Game started: Game Boy Advance/);
  await page.click('.emubar label.check:has-text("Mod") input');
  await waitLog(page, /Edit 1 \(color\)/);          // the studio console restarts with each run
  await waitLog(page, /Game started: Game Boy Advance/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('Python runs in the preview with Pyodide handed over as project files', { skip, timeout: 120000 }, async () => {
  const { page, errors } = await open();
  await page.click('.tpl:has-text("Python")');
  await page.frameLocator('.pane-preview iframe.frame').locator('#out', { hasText: 'Shortest path' }).waitFor({ timeout: 90000 }).catch(() => {});
  const out = await page.frameLocator('.pane-preview iframe.frame').locator('#out').innerText();
  assert.match(out, /Shortest path: \d+ cells/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('AI through Claude: only Claude is offered, ROM facts are sent, the mod is dry-run and applied', { skip, timeout: 150000 }, async () => {
  const mod = { rom: 'color-lab.nes', enabled: true, fixChecksum: true, ops: [{ type: 'text', find: 'POCKETFORGE NES', to: 'CLAUDE MODDED!', note: 'title' }], cheats: [] };
  const { page, errors } = await open(() => 'Here is the title change.\n<pf-file path="mods/color-lab.mod.json">\n' + JSON.stringify(mod, null, 2) + '\n</pf-file>\nRun it.');
  await page.click('.tpl:has-text("NES homebrew")');
  await waitLog(page, /Game started: NES/);
  await page.click('.nav-btn:has-text("AI")');
  assert.match(await page.locator('.model-btn').innerText(), /Claude · default/);
  await page.click('[aria-label="AI options"]');
  await page.click('.menu button:has-text("AI providers and keys")');
  const groups = await page.locator('.sheet .aprow-head').allInnerTexts();
  assert.equal(groups.length, 1, 'only Claude: ' + groups.join(' | '));
  await page.keyboard.press('Escape');
  await page.fill('.composer textarea', 'Make the title say CLAUDE MODDED!');
  await page.click('.composer .send');
  await page.waitForSelector('.review');
  const sent = await page.evaluate(() => window.__sampled.at(-1));
  assert.equal(sent.tier, 'default');
  assert.equal(sent.input.at(-1).role, 'user');
  assert.match(sent.input[0].content, /^<instructions>/);
  assert.match(sent.input.at(-1).content, /0x000010: "POCKETFORGE NES"/);
  assert.ok(new TextEncoder().encode(sent.input.map((t) => t.content).join('')).length < 262144, 'fits the prompt limit');
  assert.match(await page.locator('.review').innerText(), /Dry run on color-lab\.nes: 1 of 1 edits apply/);
  await page.click('.review .btn.primary');
  await page.click('.nav-btn:has-text("Preview")');
  await waitLog(page, /"POCKETFORGE NES" → "CLAUDE MODDED!"/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('editor, project ZIP export through the downloads capability', { skip, timeout: 90000 }, async () => {
  const { page, errors } = await open();
  await page.click('.tpl:has-text("Blank page")');
  await page.click('.nav-btn:has-text("Code")');
  await page.waitForSelector('.monaco-editor, .cm-editor', { timeout: 30000 });
  await page.click('.nav-btn:has-text("Projects")');
  await page.click('[aria-label="Actions for Blank page"]');
  await page.click('.menu button:has-text("Download ZIP")');
  await page.waitForFunction(() => window.__saved.length > 0, null, { timeout: 15000 });
  const saved = await page.evaluate(() => window.__saved[0]);
  assert.match(saved.name, /\.zip$/); assert.ok(saved.size > 100);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('ROM Forge: a GBA and a Game Boy game compile and run inside the artifact rules', { skip, timeout: 150000 }, async () => {
  const { page, errors } = await open();
  await page.click('.tpl:has-text("New GBA game")');
  await waitLog(page, /Game Boy Advance ROM "STAR CATCHER"/);
  await waitLog(page, /Game started: Game Boy Advance/);
  await page.click('.nav-btn:has-text("Projects")');
  await page.click('.tpl:has-text("New Game Boy game")');
  await waitLog(page, /Game started: Game Boy/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('AI test: Claude receives real screenshots as pictures, and its button press reaches the game', { skip, timeout: 150000 }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    window.__shots = [];
    const sample = Object.assign(async (input, o = {}) => {
      window.__shots.push((o.images || []).map((b) => ({ type: b.type, size: b.size })));
      const step = window.__shots.length;
      const text = JSON.stringify(step === 1 ? { see: 'title', action: { type: 'press', key: 'start', ms: 200 }, done: false } : { see: 'playing', action: null, done: true, verdict: 'pass' });
      return { text, truncated: false, ...(o.webSearch ? { sources: [{ url: 'https://example.org/mod', title: 'A mod' }] } : {}) };
    }, { limits: async () => ({ maxPromptBytes: 262144, images: { maxCount: 4, maxInputBytes: 5e6, mediaTypes: ['image/png'] } }), json: async () => ({}) });
    window.claude = { use: async (n) => (n === 'sample' ? sample : null) };
  });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL0);
  await page.click('.tpl:has-text("New GBA game")');
  await page.click('.pane-preview button[aria-label="AI test"]');
  await page.click('.playtest button:has-text("Start test")');
  await page.locator('.pt-report, .pt-error').first().waitFor({ timeout: 90000 });
  assert.equal(await page.locator('.pt-error').count(), 0, (await page.locator('.pt-error').allInnerTexts()).join());
  const shots = await page.evaluate(() => window.__shots);
  assert.equal(shots.length, 2);
  assert.equal(shots[0].length, 1);
  assert.equal(shots[1].length, 2, 'start changed the screen');
  assert.ok(shots.flat().every((s) => s.type === 'image/png' && s.size > 500));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('AI test sees a web page under the artifact rules', { skip, timeout: 90000 }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    const sample = Object.assign(async (input, o = {}) => {
      window.__shot = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(o.images[0]); });
      window.__prompt = typeof input === 'string' ? input : input.map((t) => t.content).join('\n');
      return { text: '{"see":"a page","action":null,"done":true,"verdict":"pass"}', truncated: false };
    }, { limits: async () => ({ images: { maxCount: 2 } }), json: async () => ({}) });
    window.claude = { use: async (n) => (n === 'sample' ? sample : null) };
  });
  const page = await ctx.newPage();
  await page.goto(URL0);
  await page.click('.tpl:has-text("Blank page")');
  await page.click('.nav-btn:has-text("Preview")');
  await page.click('.pane-preview button[aria-label="AI test"]');
  await page.click('.playtest button:has-text("Start test")');
  await page.locator('.pt-report, .pt-error').first().waitFor({ timeout: 60000 });
  assert.equal(await page.locator('.pt-error').count(), 0, (await page.locator('.pt-error').allInnerTexts()).join());
  const { shot, prompt } = await page.evaluate(() => ({ shot: window.__shot, prompt: window.__prompt }));
  const { writeFileSync, mkdirSync } = await import('node:fs'); mkdirSync(join(root, 'tests', '.out'), { recursive: true });
  writeFileSync(join(root, 'tests', '.out', 'artifact-seen-web.png'), Buffer.from(shot.split(',')[1], 'base64'));
  assert.doesNotMatch(prompt, /only approximate/);
  assert.match(prompt, /Tap me/);
  await ctx.close();
});

test('console games in C: Genesis and Game Boy examples compile with the unpacked compilers, run, and save as one HTML file', { skip, timeout: 200000 }, async () => {
  const { page, errors } = await open();
  for (const [chip, name, says] of [['Genesis', 'Cinder Sprint', /Game started: Genesis/], ['Game Boy', 'Gully Gallop', /Game started: Game Boy/]]) {
    await page.click('.st-open'); await page.click(`.st-tabs .chip:text-is("${chip}")`); await page.locator('.st-card', { hasText: name }).click();
    await waitLog(page, says, 90000);
    await page.click('.emubar button:has-text("HTML")'); await page.waitForFunction(() => window.__saved.length > 0, null, { timeout: 30000 });
    const f = await page.evaluate(() => window.__saved.pop()); assert.match(f.name, /\.html$/); assert.ok(f.size > 300000, f.size + ' bytes'); assert.match(f.head, /^<!doctype html>/i);
    await page.click('.nav-btn:has-text("Projects")');
  }
  // Nintendo DS has no PocketCore: its HTML file carries EmulatorJS, put together from the unpacked parts.
  await page.click('.tpl:has-text("New Nintendo DS game")'); await waitLog(page, /Emulator started: melonds/, 60000);
  // Sound is not allowed before a tap in the game: it must run silently meanwhile, not stand still, and get its sound at the first tap.
  const ds0 = page.frameLocator('.pane-preview iframe.frame'), frames = () => ds0.locator('body').evaluate(() => EJS_emulator.gameManager.getFrameNum()), sound = () => ds0.locator('body').evaluate(() => EJS_emulator.Module.AL.currentCtx.audioCtx.state);
  await page.waitForTimeout(1500); const f1 = await frames(); await page.waitForTimeout(2000); const f2 = await frames(); assert.ok(f2 - f1 > 60, 'the DS game runs before the first tap: ' + f1 + ' to ' + f2);
  assert.equal(await sound(), 'suspended'); await ds0.getByText('Tap the game for sound').waitFor({ timeout: 3000 });
  await page.click('.emubar button:has-text("HTML")'); await page.waitForFunction(() => window.__saved.length > 0, null, { timeout: 60000 });
  const ds = await page.evaluate(() => window.__saved.pop()); assert.ok(ds.size > 1500000, 'DS port ' + ds.size + ' bytes');
  // This browser has no sound device, which slows the game down once sound is on; the real viewer keeps 60 frames a second.
  await ds0.locator('canvas').first().click({ force: true }); await page.waitForTimeout(1200); assert.equal(await sound(), 'running'); const f3 = await frames(); await page.waitForTimeout(2500); assert.ok(await frames() - f3 > 10, 'and after it'); assert.equal(await ds0.getByText('Tap the game for sound').count(), 0);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('opening another game: the old one stops at once, the wait is explained, and a clean run says so', { skip, timeout: 200000 }, async () => {
  const { page, errors } = await open(() => 'x', { width: 1200, height: 657 }), frame = page.frameLocator('.pane-preview iframe.frame');
  const pick = async (chip, name) => { await page.click('.st-open'); await page.click(`.st-tabs .chip:text-is("${chip}")`); await page.locator('.st-card', { hasText: name }).click(); };
  await pick('NES', 'Ledge Leaper'); await waitLog(page, /Game started: NES/, 60000); await page.waitForTimeout(1500);
  assert.equal(await page.locator('.pane-preview .pill').innerText(), 'Running'); assert.doesNotMatch(await studioLogs(page), /^error/m);
  await page.click('.nav-btn:has-text("Projects")'); await pick('PlayStation', 'Block Hop');
  const note = page.locator('.stage-wait.cover'); await note.waitFor({ timeout: 5000 }); assert.match(await note.innerText(), /Building Block Hop.* PlayStation compiler \(about 27 MB\)/);
  assert.equal(await frame.locator('canvas').count(), 0, 'the old game is gone'); assert.equal(await page.locator('.pane-preview .pill').innerText(), 'Building…');
  await waitLog(page, /Game started: PlayStation/, 120000); assert.equal(await note.count(), 0); assert.equal((await studioLogs(page)).match(/compiled with/g).length, 1);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('what the viewer refuses has a stand-in: alert, downloads, data: addresses, added style sheets, Python input()', { skip, timeout: 150000 }, async () => {
  const { page, errors } = await open(), frame = page.frameLocator('.pane-preview iframe.frame');
  await page.click('.tpl:has-text("Multi-file site")'); await page.waitForSelector('.pane-preview iframe.frame', { state: 'attached' });
  // This template also reads JSON with fetch() and links two pages: relative addresses work without a <base> of our own.
  await frame.locator('.card, li, article').first().waitFor({ timeout: 20000 }); assert.doesNotMatch(await studioLogs(page), /^error/m);
  assert.equal(await page.evaluate(() => window.PocketStudio.setFile('css/theme.css', '#t { color: rgb(1, 2, 3); }')), true);
  await page.evaluate(() => window.PocketStudio.setFile('index.html', `<!doctype html><title>x</title><p id="t">text</p><button id="b">go</button><script>
    document.getElementById('b').onclick = async () => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/theme.css'; l.onload = () => { document.title = 'styled'; }; document.head.appendChild(l);
      const a = document.createElement('a'); a.href = 'data:text/plain;base64,aGVsbG8='; a.download = 'note.txt'; a.click();
      const d = await (await fetch('data:application/json,{"n":7}')).json();
      alert('Score ' + d.n + ' ' + confirm('Again?') + ' ' + prompt('Name?', 'Ann'));
    };<\/script>`));
  await page.click('.nav-btn:has-text("Preview")'); await page.click('.pane-preview .btn.run'); await frame.locator('#b').click();
  assert.equal(await frame.locator('#pf-alert p').innerText(), 'Score 7 true Ann'); await frame.locator('#pf-alert button').click(); assert.equal(await frame.locator('#pf-alert').count(), 0);
  await page.waitForFunction(() => window.__saved.length > 0); assert.deepEqual(await page.evaluate(() => window.__saved.pop()), { name: 'note.txt', size: 5, head: 'hello' });
  assert.equal(await frame.locator('#t').evaluate((e) => getComputedStyle(e).color), 'rgb(1, 2, 3)');
  await page.click('.nav-btn:has-text("Projects")'); await page.click('.tpl:has-text("Python")'); await page.waitForFunction(() => window.PocketStudio.files().includes('main.py'));
  await page.evaluate(() => window.PocketStudio.setFile('main.py', 'name = input("Name? ")\nprint("Hi " + name)\n'));
  await page.click('.nav-btn:has-text("Preview")'); await page.click('.pane-preview .btn.run'); await frame.locator('#py-in').fill('Zoe', { timeout: 60000 }); await frame.locator('form button').click();
  await frame.locator('#out', { hasText: 'Hi Zoe' }).waitFor({ timeout: 30000 }); assert.doesNotMatch(await studioLogs(page), /not in the project|^error/m);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('a package that cannot be downloaded is named in the error', { skip, timeout: 60000 }, async () => {
  const { page, errors } = await open(); await page.route('**/cdn.jsdelivr.net/**', (r) => r.abort());
  await page.click('.tpl:has-text("React + TypeScript")'); await page.frameLocator('.pane-preview iframe.frame').locator('#root .list li').first().waitFor({ timeout: 30000 });   // React itself is part of the studio
  await page.click('.nav-btn:has-text("Projects")'); await page.click('.tpl:has-text("3D scene")'); await waitLog(page, /did not start, because a package could not be downloaded: .*three/, 30000);
  assert.deepEqual(errors, []); await page.context().close();
});

test('AI agent through Claude: example, build, play, done', { skip, timeout: 200000 }, async () => {
  let turn = 0; const call = (t, a) => `<pf-call tool="${t}">${JSON.stringify(a)}</pf-call>`;
  const steps = [call('examples.use', { system: 'nes', game: 'shmup', title: 'Night Shift' }) + call('project.build', {}), call('game.play', { script: [{ wait: 200 }, { press: ['start'], frames: 8 }, { hold: ['right'], frames: 40 }, { shot: 'flying' }] }), '<pf-done>Night Shift is ready.</pf-done>'];
  const { page, errors } = await open(() => steps[Math.min(turn++, 2)], { width: 390, height: 844 }, {});
  await page.click('.nav-btn:has-text("AI")'); await page.fill('.composer textarea', 'Make a NES shooter called Night Shift'); await page.click('.composer .send');
  await page.locator('.agent:not(.running) .ag-head').waitFor({ timeout: 120000 });
  assert.match(await page.locator('.msg.assistant').last().innerText(), /Done and checked/); assert.equal(turn, 3);
  await page.click('.nav-btn:has-text("Preview")'); await waitLog(page, /Game started: NES/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('Discover: free games that come along open with a picture, the others are a link; Claude looks things up on the web', { skip, timeout: 120000 }, async () => {
  const { page, errors } = await open(() => 'Try [this mod](https://example.org/mod) and [that](https://made-up.example/).', { width: 390, height: 844 });
  await page.evaluate(async () => { const s = await window.claude.use('sample'); s.limits = async () => ({ webSearch: { max: 5 } }); });
  await page.click('.make-card:has-text("Free games")'); await page.waitForSelector('.dc-shot img[src^="data:image/"]', { timeout: 20000 }); assert.equal(await page.locator('.dc-card').count() >= 20, true);
  await page.click('.dc-chip, .chip:has-text("Works offline")'); await page.waitForFunction(() => /1,\d{3} results/.test(document.querySelector('.dc-line').innerText)); await page.fill('.dc-games .dc-find input', 'Anguna'); await page.locator('.dc-card').first().click(); assert.match(await page.locator('.dc-acts a.btn.primary').getAttribute('href'), /^https:\/\/raw\.githubusercontent\.com\//);
  await page.click('.dc-back'); await page.fill('.dc-games .dc-find input', 'Porklike'); await page.locator('.dc-card').first().click(); await page.click('.dc-acts button.primary'); await waitLog(page, /Game started: /, 60000);
  await page.locator('.nav-btn:visible', { hasText: 'Projects' }).first().click(); await page.click('.make-card:has-text("Ask and find")'); await page.fill('.sc-box textarea', 'a mod for celeste'); await page.keyboard.press('Enter'); await page.waitForSelector('.sc-it .rich');
  assert.match(JSON.stringify(await page.evaluate(() => window.__sampled.at(-1))), /"web":true/); const html = await page.locator('.sc-it').innerHTML(); assert.match(html, /href="https:\/\/example\.org\/mod"/); assert.doesNotMatch(html, /made-up/); assert.deepEqual(errors, []);
  await page.context().close();
});
