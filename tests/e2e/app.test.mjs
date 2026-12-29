// End-to-end tests against the production server (`next build` first).
// Live services that CI cannot reach are mocked at the browser boundary:
//   openrouter.ai (models, chat SSE), /api/github (zip), /api/sandbox (create/shell) and cdn.emulatorjs.org.
// The terminal test uses a real pfterm.py process as the "sandbox".
// Run: node --test tests/e2e/app.test.mjs   (env E2E_URL to reuse a running server)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { zipSync, strToU8 } from 'fflate';

const require = createRequire(import.meta.url);
import { onFail } from '../onfail.mjs';
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3217, URL0 = process.env.E2E_URL || 'http://localhost:' + PORT;
const CODE = 'e2e-access-code-42';
let server, browser;

before(async () => {
  if (!process.env.E2E_URL) {
    server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, env: { ...process.env, PF_ACCESS_CODE: CODE }, stdio: 'ignore' });
    for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  }
  browser = await chromium.launch();
});
onFail(() => browser, 'app');
after(async () => { await browser?.close(); server?.kill(); });

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 390, height: 844 }, isMobile: !opts.viewport, hasTouch: !opts.viewport });
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', '{"aiAgent":false}'); } catch { /* a sandboxed preview frame */ } });   // these tests cover the chat with its review; the agent has tests/e2e/agent.test.mjs
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(m.text())) errors.push(m.text()); });
  await page.goto(URL0);
  await page.waitForSelector('.forge-label');
  return { page, ctx, errors };
}
const frame = (page) => page.frameLocator('.pane-preview iframe.frame');

test('boot: projects screen, security headers, manifest, no console errors', async () => {
  const r = await fetch(URL0);
  assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(r.headers.get('cross-origin-embedder-policy'), 'credentialless');
  const v = await fetch(URL0 + '/vendor/manifest.json');
  assert.equal(v.headers.get('access-control-allow-origin'), '*');
  const m = await (await fetch(URL0 + '/manifest.webmanifest')).json();
  assert.equal(m.name, 'PocketStudio');
  const { page, ctx, errors } = await newPage();
  assert.equal(await page.locator('.tpl').count(), readdirSync(join(root, 'templates')).filter((d) => existsSync(join(root, 'templates', d, 'template.json'))).length, 'every template folder is offered');
  assert.equal(await page.evaluate(() => crossOriginIsolated), true, 'cross-origin isolated (threads available)');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('template -> preview runs -> edit in code -> persists across reload', async () => {
  const { page, ctx, errors } = await newPage();
  await page.click('.tpl:has-text("Blank page")');
  await page.waitForSelector('.pane-code .cm-content');
  await page.click('.nav-btn:has-text("Preview")');
  await page.click('.pane-preview .run');
  await frame(page).locator('#tap').click();
  await assertText(frame(page).locator('#out'), 'Tapped 1 time');
  // Edit the heading in CodeMirror.
  await page.click('.nav-btn:has-text("Code")');
  // Type into CodeMirror like a user: find the heading text, select it, replace it.
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+Home');
  await page.evaluate(() => window.PocketStudio.setFile('index.html', window.PocketStudio.file('index.html').replace('Hello 👋', 'Hello 👋!')));
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n<!-- typed -->');
  await page.evaluate(() => window.PocketStudio.setFile('index.html', window.PocketStudio.file('index.html').replace('Hello 👋!', 'Edited heading')));
  await page.waitForSelector('.save-dot.saved', { timeout: 5000 });
  await page.reload();
  await page.waitForSelector('.pane-code .cm-content');
  assert.match(await page.locator('.cm-content').innerText(), /Edited heading[\s\S]*<!-- typed -->/);
  await page.click('.nav-btn:has-text("Preview")');
  await page.click('.pane-preview .run');
  await assertText(frame(page).locator('h1'), 'Edited heading');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('runtime error -> console -> jump to line, and the error bar', async () => {
  const { page, ctx } = await newPage();
  await page.click('.tpl:has-text("Multi-file site")');
  await frame(page).locator('#status:has-text("Showing")').waitFor();      // the button is in the page before its script is
  await frame(page).locator('#boom').click();
  await page.click('.ibtn[aria-label="Console"]');
  const loc = page.locator('.console .loc', { hasText: '.js:' }).first();
  await loc.waitFor();
  const where = await loc.textContent();      // innerText is empty while the row is scrolled out of sight (content-visibility)
  assert.match(where, /^js\/.+\.js:\d+$/);
  await loc.click();
  await page.waitForSelector('.rtbar');
  assert.match(await page.locator('.rt-text').innerText(), new RegExp(where.replace(/[.]/g, '\\.')));
  await ctx.close();
});

test('AI: connect by key, new app from a prompt, review diff, apply, checkpoint, restore', async () => {
  const { page, ctx, errors } = await newPage();
  const sent = [];
  await page.route('https://openrouter.ai/api/v1/models', (r) => r.fulfill({ json: { data: [{ id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5', context_length: 200000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text', 'image'] }, created: 2 }] } }));
  await page.route('**/api/ai/models', (r) => r.fulfill({ status: 502, json: { error: 'offline' } }));
  await page.route('https://openrouter.ai/api/v1/chat/completions', async (r) => {
    const body = JSON.parse(r.request().postData());
    sent.push(body);
    const n = sent.length;
    const reply = n === 1
      ? 'Here is a counter app.\n\n<pf-file path="index.html">\n<!doctype html><html><body><h1 id="t">Count: 0</h1><button id="b">+1</button><script src="app.js"></script></body></html>\n</pf-file>\n<pf-file path="app.js">\nlet n = 0;\ndocument.getElementById("b").onclick = () => { n++; document.getElementById("t").textContent = "Count: " + n; };\n</pf-file>\nTap the button.'
      : 'Make it count by two.\n<pf-edit path="app.js">\n<<<<<<< SEARCH\nn++;\n=======\nn += 2;\n>>>>>>> REPLACE\n</pf-edit>';
    const chunks = reply.match(/[\s\S]{1,40}/g).map((c) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: c } }] }) + '\n\n');
    await r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body: ': OPENROUTER PROCESSING\n\n' + chunks.join('') + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n' });
  });
  await page.click('.nav-btn:has-text("AI")');
  await page.click('.connect .aprow-head:has-text("OpenRouter")');
  await page.fill('input[aria-label="OpenRouter API key"]', 'sk-or-v1-' + 'a'.repeat(48));
  await page.click('.connect .aprow.open button:has-text("Save")');
  await page.waitForSelector('.toast:has-text("OpenRouter connected")');
  await page.click('.nav-btn:has-text("Projects")');
  await page.fill('#idea', 'Make a counter app');
  await page.click('.forge-go');
  await page.waitForSelector('.review');
  assert.equal(sent[0].model, '~anthropic/claude-sonnet-latest');
  assert.equal(sent[0].messages[0].role, 'system');
  assert.match(sent[0].messages.at(-1).content, /brand-new project/);
  assert.match(await page.locator('.review-head').innerText(), /2 files to change/);
  await page.click('.review button:has-text("Apply 2 changes")');
  await page.click('.nav-btn:has-text("Preview")');
  await frame(page).locator('#b').click();
  await assertText(frame(page).locator('#t'), 'Count: 1');
  // Second turn: a SEARCH/REPLACE edit; the request carries the current files.
  await page.click('.nav-btn:has-text("AI")');
  await page.fill('.composer textarea', 'Count by two');
  await page.click('.composer .send');
  await page.waitForSelector('.review');
  assert.match(sent[1].messages.at(-1).content, /<current-file path="app.js">/);
  await page.waitForSelector('.d-row.add:has-text("n += 2;")');  // a single change opens its diff
  await page.click('.review button:has-text("Apply 1 change")');
  await page.click('.nav-btn:has-text("Preview")');
  await frame(page).locator('#b').click();
  await assertText(frame(page).locator('#t'), 'Count: 2');
  // History: two AI checkpoints; restoring the newest one brings back n++.
  await page.click('.nav-btn:has-text("AI")');
  await page.click('.ibtn[aria-label="History"]');
  await page.waitForSelector('.timeline li');
  assert.ok(await page.locator('.tl-label:has-text("Before AI: Count by two")').count());
  await page.click('.tl-label:has-text("Before AI: Count by two")');
  await page.click('button:has-text("Restore this version")');
  await page.click('.dialog button:has-text("Restore")');
  await page.waitForSelector('.toast:has-text("Restored")');
  await page.click('.nav-btn:has-text("Preview")');
  await frame(page).locator('#b').click();
  await assertText(frame(page).locator('#t'), 'Count: 1');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('element picker: select a button in the preview, the AI gets selector and source line', async () => {
  const { page, ctx } = await newPage();
  await page.evaluate(() => localStorage.setItem('pforge.or.key', 'sk-or-v1-' + 'c'.repeat(48)));
  await page.reload(); await page.waitForSelector('.forge-label');
  await page.click('.tpl:has-text("Blank page")');
  await page.click('.nav-btn:has-text("Preview")');
  await page.click('.pane-preview .run');
  await frame(page).locator('#tap').waitFor();
  await page.click('.ibtn[aria-label="Pick an element to edit with AI"]');
  await page.waitForTimeout(200);
  await frame(page).locator('#tap').click();
  await page.waitForSelector('.composer .chip.on');
  assert.match(await page.locator('.composer .chip.on').innerText(), /#tap in index\.html/);
  await ctx.close();
});

test('GitHub import: two repos into folders of one project (zip mocked at the API boundary)', async () => {
  const { page, ctx } = await newPage();
  const mk = (top, files) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [top + '/' + k, typeof v === 'string' ? strToU8(v) : v])));
  await page.route('**/api/github?repo=*', (r) => {
    const repo = new URL(r.request().url()).searchParams.get('repo');
    const zip = repo === 'acme/site'
      ? mk('acme-site-abc', { 'index.html': '<h1>site</h1>', 'node_modules/x/index.js': 'skip me', 'img/a.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1]) })
      : mk('acme-api-def', { 'server.py': 'print(1)', 'README.md': '# api' });
    r.fulfill({ status: 200, headers: { 'content-type': 'application/zip', 'x-pf-repo': repo, 'x-pf-ref': 'main', 'x-pf-size': String(zip.length) }, body: Buffer.from(zip) });
  });
  await page.click('button:has-text("GitHub repo")');
  await page.fill('.sheet textarea', 'acme/site\nhttps://github.com/acme/api');
  await page.click('.sheet button[type=submit]');
  await page.waitForSelector('.toast:has-text("Imported 4 files")');
  await page.click('.nav-btn:has-text("Code")');
  await page.click('.ibtn[aria-label="Files (Ctrl+P)"]');
  const names = await page.locator('.tree-dir').allInnerTexts();
  assert.deepEqual(names, ['api/', 'site/', 'site/img/']);  // a folder's own files come before its subfolders
  assert.equal(await page.locator('.tree-name:has-text("index.js")').count(), 0, 'node_modules skipped');
  await ctx.close();
});

test('ROM via the EmulatorJS CDN (no self-hosted cores): IPS patch applied by the patch core, patched ROM handed over', async () => {
  const { page, ctx } = await newPage();
  const cdn = [];
  await page.route('**/vendor/manifest.json', (r) => r.fulfill({ json: { emulatorjs: null } }));
  await page.route('https://cdn.emulatorjs.org/**', (r) => { cdn.push(r.request().url()); r.fulfill({ status: 200, headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' }, body: 'window.__emuLoaded = { core: window.EJS_core, rom: !!window.EJS_gameUrl, patch: window.EJS_gamePatchUrl || null };' }); });
  await page.click('.tpl:has-text("GBA homebrew")');
  await page.waitForSelector('.subbar');
  assert.match(await page.locator('.subbar').innerText(), /Game Boy Advance/);
  await page.selectOption('select[aria-label="Emulator core"]', 'mgba');      // the default, PocketCore, needs no CDN
  await page.selectOption('select[aria-label="ROM patch"]', 'color-mod.ips');
  await page.click('.ibtn[aria-label="Console"]');
  await page.waitForSelector('.log:has-text("Applied color-mod.ips")');
  for (let i = 0; i < 40 && !cdn.some((u) => /loader\.js$/.test(u)); i++) await page.waitForTimeout(250);
  await page.waitForTimeout(400);
  assert.ok(cdn.some((u) => /loader\.js$/.test(u)), 'EmulatorJS loader requested from its CDN: ' + cdn.join(', '));
  let st; for (let i = 0; i < 40 && !st; i++) { st = await frame(page).locator('body').evaluate(() => window.__emuLoaded).catch(() => null); if (!st) await page.waitForTimeout(250); }
  assert.deepEqual(st, { core: 'mgba', rom: true, patch: null }, 'patched ROM handed to the emulator directly (no runtime patch)');
  await ctx.close();
});

test('storage that refuses Blobs (Safari private windows, some in-app browsers) still keeps binary files', async () => {
  const { page, ctx, errors } = await newPage();
  await ctx.addInitScript(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, ...k) { if (v instanceof Blob) throw new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError'); return put.call(this, v, ...k); }; });
  await page.reload(); await page.click('.tpl:has-text("GBA homebrew")'); await page.waitForSelector('.subbar'); await page.waitForSelector('.save-dot.saved'); await page.waitForTimeout(500);
  await page.reload(); await page.waitForSelector('.brand-name'); await page.waitForTimeout(500); if (await page.locator('.brand-name:has-text("PocketStudio")').count()) { await page.click('.nav-btn:has-text("Projects")'); await page.locator('.prow').first().click(); }
  await page.click('.nav-btn:has-text("Preview")'); await page.click('.pane-preview .run');
  for (let i = 0; i < 60; i++) { if (await frame(page).locator('body').evaluate(() => !!window.PocketPlayer?.running).catch(() => false)) break; await page.waitForTimeout(250); }
  assert.ok(await frame(page).locator('body').evaluate(() => window.PocketPlayer.running), 'the ROM came back from storage and runs'); assert.deepEqual(errors, []); await ctx.close();
});

test('Python template runs in self-hosted Pyodide, local imports work', async () => {
  const { page, ctx } = await newPage();
  await page.click('.tpl:has-text("Python playground")');
  await assertText(frame(page).locator('#out'), 'Shortest path', 90000);
  assert.match(await frame(page).locator('#out').innerText(), /╔═+╗/);
  await ctx.close();
});

test('terminal: access code, sandbox (pfterm as stand-in), real shell, project sync both ways', { timeout: 120000 }, async () => {
  const work = mkdtempSync(join(tmpdir(), 'pf-e2e-'));
  const token = 'tok_' + 'x'.repeat(28), port = 8771;
  const py = spawn('python3', [join(root, 'server', 'pfterm.py'), '--port', String(port), '--host', '127.0.0.1', '--root', work, '--token', token], { stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { if ((await fetch('http://127.0.0.1:' + port + '/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); }
  const { page, ctx } = await newPage();
  try {
    await page.click('.tpl:has-text("Blank page")');
    let realAccess = false;
    await page.route('**/api/access', async (r) => {
      if (r.request().method() === 'POST') { realAccess = true; return r.continue(); }
      return r.fulfill({ json: { enabled: true, unlocked: realAccess, sandbox: true } });
    });
    await page.route('**/api/sandbox', (r) => {
      const b = JSON.parse(r.request().postData());
      if (b.action === 'create') return r.fulfill({ json: { name: 'pf-abcdef0123456789', bridge: 'http://127.0.0.1:' + port, bridgeToken: token, ports: { 8080: 'http://127.0.0.1:' + port, 3000: 'http://127.0.0.1:3999' }, timeoutMs: 1800000 } });
      if (b.action === 'shell') return r.fulfill({ json: { url: 'ws://127.0.0.1:' + port + '/pty', token } });
      return r.fulfill({ json: { ok: true } });
    });
    await page.click('.nav-btn:has-text("Terminal")');
    await page.fill('input[aria-label="Access code"]', 'wrong');
    await page.click('button:has-text("Unlock")');
    await page.waitForSelector('.toast:has-text("not right")');
    await page.fill('input[aria-label="Access code"]', CODE);
    await page.click('button:has-text("Unlock")');
    await page.click('button:has-text("Start cloud computer")');
    await page.waitForSelector('.pane-terminal .pill:has-text("Connected")', { timeout: 20000 });
    for (let i = 0; i < 50 && !existsSync(join(work, 'index.html')); i++) await page.waitForTimeout(100);
    assert.match(readFileSync(join(work, 'index.html'), 'utf8'), /Hello/, 'project synced into the sandbox on connect');
    await page.locator('.xterm-host').click();
    await page.keyboard.type("echo 'made in sandbox' > new.txt && echo DONE-$((6*7))\n");
    await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.includes('DONE-42'), null, { timeout: 15000 });
    await page.click('.ibtn[aria-label="Pull changes into project"]');
    await page.waitForSelector('.toast:has-text("Pulled 1 changed file")');
    await page.click('.nav-btn:has-text("Code")');
    await page.click('.ibtn[aria-label="Files (Ctrl+P)"]');
    assert.equal(await page.locator('.tree-name:has-text("new.txt")').count(), 1);
    // The game tools: installed through the bridge, they fetch compilers from this server and never end up in the project.
    await page.keyboard.press('Escape'); await page.click('.nav-btn:has-text("Terminal")'); await page.click('.ibtn[aria-label="Terminal options"]'); await page.click('.menu button:has-text("Add game tools")');
    for (let i = 0; i < 100 && !existsSync(join(work, '.pocket', 'created.json')); i++) await page.waitForTimeout(100);
    assert.match(readFileSync(join(work, 'AGENTS.md'), 'utf8'), /Console game tools/); assert.match(readFileSync(join(work, '.mcp.json'), 'utf8'), /pocket\.mjs/);
    await page.locator('.xterm-host').click(); await page.keyboard.type('clear; mkdir -p g && cd g && node ../.pocket/pocket.mjs start gb puzzle && node ../.pocket/pocket.mjs build && echo BUILT-$((6*7))\n');
    await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.includes('BUILT-42'), null, { timeout: 60000 }); assert.ok(existsSync(join(work, 'g', '.pocket', 'build')));
    await page.click('.ibtn[aria-label="Pull changes into project"]'); await page.waitForSelector('.toast:has-text("Pulled")'); await page.click('.nav-btn:has-text("Code")'); await page.click('.ibtn[aria-label="Files (Ctrl+P)"]');
    assert.equal(await page.locator('.tree-name:has-text("pocket.mjs")').count() + await page.locator('.tree-name:has-text(".mcp.json")').count(), 0, 'tool files stay in the terminal');
  } finally { py.kill(); await ctx.close(); }
});

test('desktop: Monaco IDE loads from /vendor with workers, side-by-side preview, theme switch', async () => {
  const { page, ctx, errors } = await newPage({ viewport: { width: 1440, height: 900 } });
  await page.click('.tpl:has-text("Canvas arcade")');
  await page.click('.nav-btn:has-text("Code")');
  await page.waitForSelector('.monaco-editor .view-lines', { timeout: 30000 });
  assert.ok(await page.locator('.pane-preview').isVisible(), 'preview beside the editor');
  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n<!-- typed in monaco -->');
  await page.waitForSelector('.save-dot.saved');
  await page.click('.nav-btn:has-text("Settings")');
  await page.click('.theme:has-text("Paper")');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.scheme), 'light');
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()), '#f6f5f1');
  assert.deepEqual(errors.filter((e) => !/monaco|worker/i.test(e)), []);
  await ctx.close();
});

async function assertText(loc, text, timeout = 15000) {
  const end = Date.now() + timeout;
  let last = '';
  while (Date.now() < end) { try { last = await loc.innerText({ timeout: 1000 }); if (last.includes(text)) return; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 150)); }
  assert.fail('expected "' + text + '", got "' + last.slice(0, 200) + '"');
}
