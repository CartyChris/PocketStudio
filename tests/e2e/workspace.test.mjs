// The workspace against `next start` (run `npm run build` first): panes and their divider, nothing cut off at common window sizes,
// search in all files, the file list, tabs, shortcuts and the editor's helpers, on a phone and on computers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3267, URL0 = 'http://localhost:' + PORT;
let server, browser;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

const PHONE = { width: 390, height: 844 }, ZOOMED = { width: 1093, height: 614 }, LAPTOP = { width: 1366, height: 768 }, DESK = { width: 1920, height: 1080 };
async function open(viewport, prefs = {}) {
  const touch = viewport.width < 600, ctx = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch });
  await ctx.addInitScript((p) => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', p); } catch { /* a sandboxed preview frame */ } }, JSON.stringify({ aiAgent: false, editor: 'codemirror', ...prefs }));
  const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL0); await page.waitForSelector('.forge-label');
  return { page, ctx, errors };
}
/** A blank project whose index.html is this, plus other files made with the New file dialog. */
async function project(page, html, more = {}) {
  await page.click('.tpl:has-text("Blank page")'); await page.waitForSelector('.brand-name:has-text("Blank page")');
  await page.click('.nav-btn:has-text("Code")'); await page.waitForSelector('.pane-code .cm-content', { timeout: 30000 });
  for (const [path, text] of Object.entries(more)) {
    await page.click('.pane-code [aria-label="More file actions"]'); await page.click('.pane-code .menu button:has-text("New file")');
    await page.fill('.dialog input', path); await page.click('.dialog .primary');
    await page.waitForFunction((p) => window.PocketStudio.files().includes(p), path);
    assert.ok(await page.evaluate(([p, t]) => window.PocketStudio.setFile(p, t), [path, text]));
  }
  assert.ok(await page.evaluate((t) => window.PocketStudio.setFile('index.html', t), html));
}
const inner = (page) => page.frameLocator('.pane-preview iframe.frame').locator('body');
const box = async (page, sel) => { const b = await page.locator(sel).first().boundingBox(); assert.ok(b, sel + ' is on the screen'); return b; };
/** Everything a person can see or press lies between the left and right edge. Rows that scroll sideways on purpose are left out. */
const cutOff = (page) => page.evaluate(() => {
  const bad = [];
  if (document.documentElement.scrollWidth > innerWidth) bad.push('page scrolls sideways: ' + document.documentElement.scrollWidth);
  for (const el of document.querySelectorAll('.app button, .app input, .app select, .app textarea, .app a[href], .app h2, .app .pane, .app .bar')) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || el.closest('.sr-only, .monaco-editor, .cm-editor') || getComputedStyle(el).opacity === '0') continue;
    let scrolls = false; for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1 && getComputedStyle(p).flexDirection !== 'column') { scrolls = true; break; }
    if (scrolls) continue;
    if (r.left < -1 || r.right > innerWidth + 1) bad.push((el.getAttribute('aria-label') || el.className || el.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    const pane = el.closest('.pane')?.getBoundingClientRect(); if (pane && (r.right > pane.right + 1 || r.left < pane.left - 1)) bad.push('outside its pane: ' + (el.getAttribute('aria-label') || el.className));
  }
  return bad;
});

for (const viewport of [{ width: 320, height: 640 }, PHONE, { width: 911, height: 512 }, { width: 1024, height: 700 }, ZOOMED, { width: 1280, height: 720 }, LAPTOP, DESK, { width: 2560, height: 1300 }]) test('nothing is cut off at ' + viewport.width + ' by ' + viewport.height, { timeout: 120000 }, async () => {
  const { page, ctx, errors } = await open(viewport);
  await project(page, '<h1>Hi</h1>');
  for (const v of ['Projects', 'Code', 'Preview', 'AI', 'Terminal']) { await page.click(`.nav-btn:has-text("${v}")`); assert.deepEqual(await cutOff(page), [], v); }
  await page.click(viewport.width >= 1000 ? '.nav-btn:has-text("Settings")' : '.top [aria-label="Settings"]'); await page.waitForSelector('.pane-settings .settings'); assert.deepEqual(await cutOff(page), [], 'Settings');
  if (viewport.width >= 1180) {
    const s = await box(page, '.settings'), row = await box(page, '.pane-settings'); assert.ok(s.width <= 761 && Math.abs(s.x + s.width / 2 - (row.x + row.width / 2)) < 60, 'settings are a readable column in the middle');
    await page.click('.settings-jump button:has-text("Storage")'); await page.waitForFunction(() => document.activeElement?.textContent === 'Storage');
  }
  assert.deepEqual(errors, []); await ctx.close();
});

for (const viewport of [ZOOMED, LAPTOP, DESK]) test('the divider at ' + viewport.width + ': drag, keys, double-click, remembered, and the preview keeps running', { timeout: 120000 }, async () => {
  const { page, ctx } = await open(viewport);
  await project(page, '<h1 id="up">up</h1>'); await page.click('.pane-preview .run'); await inner(page).locator('#up').waitFor();
  await inner(page).evaluate(() => { window.__mark = 7; });
  const bar = page.locator('.splitter.split-main'), now = async () => Number(await bar.getAttribute('aria-valuenow')), start = await now();
  const b = await bar.boundingBox(), y = b.y + b.height / 2;
  // Into the preview and far beyond the edges: both panes keep their smallest width.
  await page.mouse.move(b.x, y); await page.mouse.down(); await page.mouse.move(b.x + 60, y, { steps: 4 }); await page.mouse.up(); assert.ok(await now() > start, 'wider');
  let at = await bar.boundingBox(); await page.mouse.move(at.x, y); await page.mouse.down(); await page.mouse.move(viewport.width + 50, y, { steps: 6 }); await page.mouse.up();
  assert.ok((await box(page, '.pane-preview')).width >= 319, 'preview keeps its smallest width'); assert.deepEqual(await cutOff(page), []);
  at = await bar.boundingBox(); await page.mouse.move(at.x, y); await page.mouse.down(); await page.mouse.move(0, y, { steps: 6 }); await page.mouse.up();
  assert.ok((await box(page, '.pane-code')).width >= 359, 'code keeps its smallest width'); assert.deepEqual(await cutOff(page), []);
  await bar.focus(); const low = await now(); await page.keyboard.press('ArrowRight'); assert.ok(await now() > low); await page.keyboard.press('End'); assert.equal(await now(), Number(await bar.getAttribute('aria-valuemax'))); await page.keyboard.press('Home'); assert.equal(await now(), low);
  await bar.dblclick(); assert.equal(await now(), start, 'back to the start');
  await bar.focus(); await page.keyboard.press('Shift+ArrowLeft'); const kept = await now();
  for (const v of ['AI', 'Preview', 'Code']) await page.click(`.nav-btn:has-text("${v}")`);
  assert.equal(await inner(page).evaluate(() => window.__mark), 7, 'the page in the preview was not loaded again');
  await page.waitForFunction(() => /"split"/.test(localStorage.getItem('pforge.workspace.v1') || '')); await page.reload(); await page.waitForSelector('.pane-code .cm-content', { timeout: 30000 });
  assert.equal(await now(), kept, 'remembered'); await ctx.close();
});

test('code only, preview only, both; Run brings the preview back', { timeout: 90000 }, async () => {
  const { page, ctx } = await open(LAPTOP); await project(page, '<h1 id="up">up</h1>');
  await page.click('.pane-toggles [aria-label="Code only"]'); assert.equal(await page.locator('.pane-preview').isVisible(), false); assert.equal(await page.locator('.splitter').count(), 0); assert.deepEqual(await cutOff(page), []);
  await page.click('.top-run'); await inner(page).locator('#up').waitFor(); assert.ok(await page.locator('.pane-code').isVisible());
  await page.click('.pane-toggles [aria-label="Preview only"]'); assert.equal(await page.locator('.pane-code').isVisible(), false); assert.deepEqual(await cutOff(page), []);
  await page.click('.nav-btn:has-text("AI")'); assert.ok(await page.locator('.pane-ai').isVisible()); await page.click('.nav-btn:has-text("Code")'); assert.ok(await page.locator('.pane-code').isVisible(), 'coming back shows the code');
  await ctx.close();
});

test('three panes on a wide screen', { timeout: 90000 }, async () => {
  const { page, ctx } = await open(DESK); await project(page, '<h1>up</h1>');
  await page.click('.pane-toggles [aria-label="Code, preview and AI"]');
  for (const p of ['code', 'preview', 'ai']) assert.ok(await page.locator('.pane-' + p).isVisible(), p);
  const [c, p, a] = [await box(page, '.pane-code'), await box(page, '.pane-preview'), await box(page, '.pane-ai')]; assert.ok(c.x < p.x && p.x < a.x && p.width >= 319 && a.width >= 339); assert.deepEqual(await cutOff(page), []);
  const bar = page.locator('.split-third'); await bar.focus(); await page.keyboard.press('ArrowLeft'); assert.ok((await box(page, '.pane-ai')).width > a.width, 'the AI column grows to the left');
  await page.setViewportSize(LAPTOP); assert.equal(await page.locator('.pane-ai').isVisible(), false, 'two panes when there is no room'); assert.deepEqual(await cutOff(page), []);
  await ctx.close();
});
