// The game player in Preview, as people use it: controls, two players, pause and menu on a laptop; slots, cheats and touch on a phone.
// Run `npm run build` first.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { onFail } from '../onfail.mjs';
const require = createRequire(import.meta.url);
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3263, URL0 = process.env.E2E_URL || 'http://localhost:' + PORT;
let axe = null; try { axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { /* the scan is skipped */ }
let server, browser;
before(async () => {
  if (!process.env.E2E_URL) {
    server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
    for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  }
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
});
after(async () => { await browser?.close(); server?.kill(); });
onFail(() => browser, 'player');

/** Opens the NES example and waits for its player. */
async function game(viewport) {
  const phone = viewport.width < 600, ctx = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone }), page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL0); await page.waitForSelector('.forge-label'); await page.click('.tpl:has-text("NES homebrew")');
  const element = await page.waitForSelector('.pane-preview iframe.frame'); let frame = null;
  for (let i = 0; i < 120 && !frame; i++) { const f = await element.contentFrame().catch(() => null); if (f && await f.evaluate(() => !!window.PocketPlayer?.running && window.PocketPlayer.machine.frames > 30).catch(() => false)) frame = f; else await page.waitForTimeout(500); }
  assert.ok(frame, 'the game runs in Preview'); return { ctx, page, frame, errors, menu: frame.locator('#pp-menu'), said: (re) => frame.waitForFunction((t) => new RegExp(t).test(document.getElementById('pp-said').textContent), re.source) };
}
const frames = (f) => f.evaluate(() => window.PocketPlayer.machine.frames);

test('laptop: a new key, a shared keyboard, pause and next frame, all by keyboard', { timeout: 120000 }, async () => {
  const { ctx, page, frame, errors, menu, said } = await game({ width: 1366, height: 768 });
  await frame.locator('#pp-bar button:has-text("Menu")').click(); assert.equal(await frame.evaluate(() => document.activeElement.textContent), 'Resume', 'focus starts in the menu');
  await page.keyboard.press('Shift+Tab'); assert.ok(await frame.evaluate(() => document.getElementById('pp-menu').contains(document.activeElement)), 'Tab stays inside'); await page.keyboard.press('Tab'); assert.equal(await frame.evaluate(() => document.activeElement.textContent), 'Resume');
  await menu.locator('summary', { hasText: 'Controls' }).click(); await menu.getByRole('button', { name: 'A: X' }).click(); await page.keyboard.press('m'); await said(/A is now M/); await menu.getByRole('button', { name: 'A: M' }).click(); await page.keyboard.press('Escape'); assert.ok(await menu.isVisible(), 'Escape only stops waiting');
  await menu.getByRole('button', { name: 'Share the keyboard' }).click(); await menu.getByRole('button', { name: 'Player 2 keys' }).click(); assert.ok(await menu.getByRole('button', { name: 'Up: Up arrow' }).isVisible());
  if (axe) { await frame.evaluate(axe); assert.deepEqual(await frame.evaluate(async () => (await window.axe.run(document.getElementById('pp-menu'))).violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target).join(' '))), []); }
  const box = await menu.evaluate((m) => ({ cut: m.scrollWidth > m.clientWidth + 1 })); assert.equal(box.cut, false);
  await menu.getByRole('button', { name: 'Reset controls' }).click(); await page.keyboard.press('Escape'); await menu.waitFor({ state: 'hidden' }); await frame.waitForFunction(() => window.PocketPlayer.running);
  await page.keyboard.press('p'); await said(/Paused/); const a = await frames(frame); await page.keyboard.press('n'); assert.equal(await frames(frame), a + 1); await frame.locator('#pp-bar button:has-text("Next frame")').click(); assert.equal(await frames(frame), a + 2);
  await frame.locator('#pp-bar button:has-text("Continue")').click(); await frame.waitForFunction((n) => window.PocketPlayer.machine.frames > n + 5, a); assert.deepEqual(errors, []); await ctx.close();
});

test('phone: slots with undo, a typed cheat, bigger buttons for the left hand', { timeout: 120000 }, async () => {
  const { ctx, page, frame, errors, menu, said } = await game({ width: 390, height: 844 }), open = () => frame.locator('#pp-bar button:has-text("Menu")').tap();
  await open(); await menu.locator('summary', { hasText: 'Saved states' }).tap(); for (const s of [1, 2]) { await menu.getByRole('button', { name: 'Save to slot 1' }).tap(); await said(/State saved in slot 1/); if (s === 2) await menu.getByRole('button', { name: 'Undo overwrite of slot 1' }).tap(); } await said(/Slot 1 is back as it was/);
  assert.match(await menu.innerText(), /Progress is kept on this device/, 'the preview keeps the saves with the project');
  await menu.locator('summary', { hasText: 'Cheats' }).tap(); await menu.getByLabel('Code').fill('07F0:63'); await menu.getByRole('button', { name: 'Add cheat' }).tap(); await said(/added and switched on/);
  await menu.locator('summary', { hasText: 'Touch buttons' }).tap(); await menu.getByRole('button', { name: 'Swap left and right' }).tap(); await menu.getByRole('button', { name: 'Resume' }).tap(); await frame.waitForFunction(() => window.PocketPlayer.machine.read(0x7f0, 1)[0] === 0x63);
  const [d, f, c] = await Promise.all(['#pp-dpad', '#pp-face', '#pp-stage canvas'].map((s) => frame.locator(s).boundingBox())); assert.ok(d.x > f.x, 'the direction pad is on the right'); assert.ok(c.y + c.height <= Math.min(d.y, f.y) + 1, 'nothing over the picture');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); assert.deepEqual(errors, []); await ctx.close();
});
