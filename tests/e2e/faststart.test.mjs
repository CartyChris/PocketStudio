// Parts of the studio that are fetched later, against `next start` (run `npm run build` first): the first screen does not wait
// for them, a failed download can be tried again, and after a quiet moment everything opens without the server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3272, URL0 = 'http://localhost:' + PORT, PHONE = { width: 390, height: 844 }, LAPTOP = { width: 1366, height: 768 }, CODE = '**/_next/static/**';
let server, browser;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

const ready = async (page) => { await page.waitForSelector('.forge-label'); await page.waitForSelector('.splash', { state: 'detached' }); };
async function open(viewport, saving) {
  const touch = viewport.width < 600, ctx = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch });
  if (saving) await ctx.addInitScript(() => { Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true, effectiveType: '4g' } }); });
  const page = await ctx.newPage(), errors = [], code = { last: Date.now() };
  page.on('pageerror', (e) => errors.push(e.message)); page.on('request', (r) => { if (r.url().includes('/_next/static/')) code.last = Date.now(); });
  await page.goto(URL0); await ready(page);
  return { ctx, page, errors, code };
}
const tune = '.make-card:has-text("Tune Lab")', failed = '.sheet[aria-label="Tune Lab"] [role="alert"]';

test('a part that cannot be fetched says so, fits the screen, and opens when the connection is back', { timeout: 120000 }, async () => {
  for (const viewport of [PHONE, LAPTOP]) {
    const { ctx, page, errors } = await open(viewport, true);
    await page.route(CODE, (r) => r.abort()); await page.click(tune);
    await page.waitForSelector(failed + ':has-text("It needs a connection")');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.later .btn').getBoundingClientRect().height >= 36));
    await page.click(failed + ' button:has-text("Try again")'); await page.waitForSelector(failed + ' button:has-text("Reload the studio")');
    await page.unroute(CODE); await page.click(failed + ' button:has-text("Try again")');
    // A browser may remember the failed file; then the second button does it.
    await page.waitForSelector('.tl-canvas, ' + failed);
    if (!(await page.locator('.tl-canvas').count())) { await page.click(failed + ' button:has-text("Reload the studio")'); await page.waitForLoadState('load'); await ready(page); await page.click(tune); await page.waitForSelector('.tl-canvas'); }
    await page.keyboard.press('Escape'); await page.waitForSelector('.sheet', { state: 'detached' });
    assert.deepEqual(errors, []); await ctx.close();
  }
});

test('after a quiet moment the rest is here: every tool opens with the server out of reach', { timeout: 180000 }, async () => {
  const { ctx, page, errors, code } = await open(LAPTOP, false);
  for (let i = 0; i < 90 && Date.now() - code.last < 7000; i++) await page.waitForTimeout(1000);
  await page.route(CODE, (r) => r.abort());
  for (const [card, sheet, inside] of [['Tune Lab', 'Tune Lab', '.tl-canvas'], ['Level Studio', 'Level Studio', '.lv-board'], ['Pixel Studio', 'Pixel Studio', 'canvas'], ['Sound Lab', 'Sound Lab', '.sl-canvas'], ['Game engines', 'Game engines', '.el'], ['Game to HTML file', 'Game to one HTML file', '.port']]) {
    await page.click(`.make-card:has-text("${card}")`); await page.waitForSelector(`.sheet[aria-label="${sheet}"] ${inside}`); await page.keyboard.press('Escape'); await page.waitForSelector('.sheet', { state: 'detached' });
  }
  await page.click('.nav-btn:has-text("Settings"):visible'); await page.waitForSelector('.pane-settings .settings');
  await page.click('.nav-btn:has-text("AI")'); await page.waitForSelector('.pane-ai h2');
  await page.click('.nav-btn:has-text("Projects")'); await page.click('.tpl:has-text("Blank page")'); await page.waitForSelector('.brand-name:has-text("Blank page")');
  assert.deepEqual(errors, []); await ctx.close();
});
