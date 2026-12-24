// ROM Forge in the real app: a template builds in the browser, plays in Preview, and a typo points at the line.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3219, URL0 = process.env.E2E_URL || 'http://localhost:' + PORT;
let server, browser;
before(async () => {
  if (!process.env.E2E_URL) {
    server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
    for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  }
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
});
after(async () => { await browser?.close(); server?.kill(); });

/** The preview frame once its emulator is running. */
async function gameFrame(page) {
  for (let i = 0; i < 90; i++) {
    for (const f of page.frames()) {
      try { if (await f.evaluate(() => (window.PocketPlayer?.running && window.PocketPlayer.machine.frames > 30) || (!!window.EJS_emulator?.gameManager && window.EJS_emulator.gameManager.getFrameNum() > 30))) return f; } catch { /* navigating */ }
    }
    await page.waitForTimeout(500);
  }
  return null;
}

test('GBA template: compiles in the browser, plays, and reports a typo with its line', { timeout: 120000 }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL0);
  await page.click('.tpl:has-text("New GBA game")');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: join(root, 'tests', '.out', 'forge-open.png') });
  await page.click('.nav-btn:has-text("Preview")');
  await page.click('.pane-preview .run');
  const f = await gameFrame(page);
  if (!f) { await page.screenshot({ path: join(root, 'tests', '.out', 'forge-fail.png') }); assert.fail('the emulator never started'); }
  await page.screenshot({ path: join(root, 'tests', '.out', 'forge-gba.png') });
  await assert.doesNotReject(page.locator('.pane-preview button:has-text("Download ROM")').waitFor());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.pane-preview button:has-text("Download ROM")')]);
  assert.match(dl.suggestedFilename(), /\.gba$/);
  // Break the source the way a person would.
  await page.click('.nav-btn:has-text("Code")');
  await page.click('.pane-code .cm-content');
  await page.keyboard.press('Control+Home');
  await page.keyboard.type('int broken = nope;\n');
  await page.click('.nav-btn:has-text("Preview")');
  await page.click('.pane-preview .run');
  await page.locator('.pane-preview .log.error').first().waitFor({ timeout: 20000 });
  assert.match(await page.locator('.pane-preview .log.error').first().innerText(), /nope/);
  assert.match(await page.locator('.pane-preview .log.error .loc').first().innerText(), /main\.c:1/);
  await page.screenshot({ path: join(root, 'tests', '.out', 'forge-error.png') });
  assert.deepEqual(errors, []);
  await ctx.close();
});

/** A stand-in vision model: replies with the scripted actions and records what it was sent. */
async function scriptedModel(page, script) {
  const seen = [];
  await page.addInitScript(() => { try { localStorage.setItem('pforge.or.key', 'sk-or-v1-' + 'c'.repeat(48)); } catch { /* a sandboxed preview frame */ } });
  await page.route('https://openrouter.ai/api/v1/models', (r) => r.fulfill({ json: { data: [] } }));
  await page.route('**/api/ai/models', (r) => r.fulfill({ json: { models: [] } }));
  await page.route('https://openrouter.ai/api/v1/chat/completions', async (r) => {
    const content = JSON.parse(r.request().postData()).messages.at(-1).content;
    seen.push({ text: content[0].text, images: content.filter((p) => p.type === 'image_url').map((p) => p.image_url.url) });
    const reply = script(seen.length, seen.at(-1));
    await r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: JSON.stringify(reply) } }] }) + '\n\ndata: [DONE]\n\n' });
  });
  return seen;
}
const png = (url) => Buffer.from(url.split(',')[1], 'base64');

test('AI test sees a running game and its button presses move things', { timeout: 120000 }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const script = [{ type: 'press', key: 'start', ms: 200 }, { type: 'press', key: 'right', ms: 800 }];
  const seen = await scriptedModel(page, (n) => n <= script.length
    ? { see: 'step ' + n, issues: [], action: script[n - 1], done: false }
    : { see: 'the ship moved', issues: [], action: null, done: true, verdict: 'pass' });
  await page.goto(URL0);
  await page.click('.tpl:has-text("New GBA game")');
  await page.click('.pane-preview button[aria-label="AI test"]');
  await page.click('.playtest button:has-text("Start test")');
  await page.locator('.pt-report, .pt-error').first().waitFor({ timeout: 90000 });
  await page.screenshot({ path: join(root, 'tests', '.out', 'forge-playtest.png') });
  assert.equal(await page.locator('.pt-error').count(), 0, await page.locator('.pt-error').allInnerTexts().then((t) => t.join()));
  assert.match(await page.locator('.pt-report').innerText(), /Passed/);
  assert.equal(seen.length, 3);
  assert.equal(seen[0].images.length, 1);
  assert.equal(seen[2].images.length, 2, 'the screen changed, so before and after are both sent');
  assert.notDeepEqual(png(seen[2].images[0]), png(seen[2].images[1]));
  const { writeFileSync } = await import('node:fs');
  seen.forEach((s, i) => writeFileSync(join(root, 'tests', '.out', `forge-seen-game-${i}.png`), png(s.images.at(-1))));
  await ctx.close();
});

test('AI test sees a web app, taps it and reads the result', { timeout: 90000 }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const seen = await scriptedModel(page, (n, turn) => {
    const button = /button"([^"]*)"@(\d+),(\d+)/.exec(turn.text);
    return n === 1 && button ? { see: 'a button', issues: [], action: { type: 'tap', x: +button[2], y: +button[3] }, done: false }
      : { see: 'counted', issues: [], action: null, done: true, verdict: 'pass' };
  });
  await page.goto(URL0);
  await page.click('.tpl:has-text("Blank page")');
  await page.click('.nav-btn:has-text("Preview")');
  await page.click('.pane-preview button[aria-label="AI test"]');
  await page.click('.playtest button:has-text("Start test")');
  await page.locator('.pt-report, .pt-error').first().waitFor({ timeout: 60000 });
  assert.equal(await page.locator('.pt-error').count(), 0, await page.locator('.pt-error').allInnerTexts().then((t) => t.join()));
  await assert.doesNotReject(page.frameLocator('.pane-preview iframe.frame').locator('#out:has-text("Tapped 1 time")').waitFor({ timeout: 5000 }));
  const { writeFileSync } = await import('node:fs');
  seen.forEach((s, i) => writeFileSync(join(root, 'tests', '.out', `forge-seen-web-${i}.png`), png(s.images.at(-1))));
  assert.equal(seen[1].images.length, 2);
  assert.match(seen[1].text, /tapped button/);
  await ctx.close();
});

test('mod safety check: a text mod passes, a mod that corrupts code is caught', { timeout: 200000 }, async () => {
  // A ROM we own: built by the forge from the starter.
  const { load } = await import('../rom/harness.mjs');
  const { readFileSync, readdirSync } = await import('node:fs');
  const { buildRom } = await load('lib/forge/index');
  const dir = join(root, 'templates', 'make-gba');
  const rom = (await buildRom(new Map(readdirSync(dir).filter((f) => f !== 'template.json').map((f) => [f, readFileSync(join(dir, f), 'utf8')])), async (n) => new Uint8Array(readFileSync(join(root, 'toolchain', 'dist', n))))).rom;
  const code = Buffer.from(rom.subarray(0xc0, 0xd0)).toString('hex');
  const mods = {
    good: { rom: 'star.gba', enabled: true, ops: [{ type: 'text', find: 'CATCH STARS', to: 'CATCH MOONS' }] },
    bad: { rom: 'star.gba', enabled: true, ops: [{ type: 'bytes', at: '0xc0', from: code, to: 'feffffea'.repeat(4) }] }
  };
  for (const [name, mod] of Object.entries(mods)) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const page = await ctx.newPage();
    await page.goto(URL0);
    const { zipSync, strToU8 } = await import('fflate');
    const zip = zipSync({ 'star.gba': rom, 'mods/star.mod.json': strToU8(JSON.stringify(mod)) });
    await page.setInputFiles('input[type=file][accept*=".zip"] >> nth=0', { name: 'star.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
    await page.waitForFunction(() => document.querySelector('.pane-preview .run:not([disabled])'), null, { timeout: 20000 });
    await page.waitForTimeout(800);
    await page.click('.nav-btn:has-text("Preview")');
    await page.click('.pane-preview .run');
    await page.click('.pane-preview button:has-text("Safety check")', { timeout: 20000 });
    await page.click('button:has-text("Start check")');
    await page.locator('.pt-report, .pt-error').first().waitFor({ timeout: 90000 });
    await page.screenshot({ path: join(root, 'tests', '.out', `forge-safety-${name}.png`) });
    const text = await page.locator('.pt-report').innerText();
    if (name === 'good') {
      assert.match(text, /Looks safe|Please look/);
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Export patch")')]);
      assert.match(dl.suggestedFilename(), /\.bps$/);
    } else assert.match(text, /Broken/);
    await ctx.close();
  }
});
