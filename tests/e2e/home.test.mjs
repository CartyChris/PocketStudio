// The first screen, against `next start` (run `npm run build` first): the first visit, eight and two hundred projects,
// search, order, pins and renaming, the keyboard alone, and every width from a small phone to a large monitor.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onFail } from '../onfail.mjs';
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3268, URL0 = 'http://localhost:' + PORT, PHONE = { width: 390, height: 844 }, LAPTOP = { width: 1366, height: 768 };
let server, browser;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
onFail(() => browser, 'home');
after(async () => { await browser?.close(); server?.kill(); });

const ready = async (page) => { await page.waitForSelector('.forge-label'); await page.waitForSelector('.splash', { state: 'detached' }); };
async function open(viewport, more = {}) {
  const touch = viewport.width < 600, ctx = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch, ...more });
  await ctx.addInitScript(() => {
    try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', '{"aiAgent":false,"warnLeave":false}'); } catch { /* a sandboxed preview frame */ }
    window.__blobReads = 0; const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (...a) { if (this.name === 'blobs') window.__blobReads++; return get.apply(this, a); };
  });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL0); await ready(page);
  return { ctx, page, errors };
}
/** Puts projects straight into the browser's storage, newest first, and opens the page again. */
async function seed(page, list) {
  await page.evaluate((rows) => new Promise((ok, no) => {
    const r = indexedDB.open('pocketforge-cloud'); r.onerror = () => no(r.error);
    r.onsuccess = () => { const t = r.result.transaction(['projects'], 'readwrite'), s = t.objectStore('projects'); rows.forEach((p, i) => s.put({ id: 'seed' + i, template: null, createdAt: Date.now() - 1e6 * (i + 1), updatedAt: Date.now() - 6e4 * (i + 1), kv: {}, chat: [], ...p })); t.oncomplete = () => { r.result.close(); ok(); }; };
  }), list);
  await page.reload(); await ready(page); await page.waitForSelector('.prow');
}
const page0 = { 'index.html': '<h1>Hello</h1>' };
const game = { 'index.html': '<canvas></canvas><script>let score = 0; addEventListener("keydown", () => score++); requestAnimationFrame(() => {});</script>' };
const EIGHT = [
  { name: 'Budget planner', files: page0 }, { name: 'Level 10', files: { 'rom.json': '{"system":"snes"}', 'main.c': '' } }, { name: 'Level 9', files: { 'rom.json': '{"system":"gba"}', 'main.c': '' } }, { name: 'Moon garden', files: game },
  { name: 'Maze maker', files: { 'main.py': 'print(1)' } }, { name: 'Recipe box', files: page0 }, { name: 'A very long project name that would never fit on one line of a phone', files: page0 }, { name: 'Zoo', files: { 'index.html': 'x'.repeat(5000) } }
];
const names = (page) => page.locator('.plist .pname').allInnerTexts();
/** Nothing sticks out sideways, and on touch screens every button is at least 40 px high. */
async function fits(page) {
  assert.deepEqual(await page.evaluate(() => {
    const out = [], pane = document.querySelector('.pane-projects .scroll');
    if (document.documentElement.scrollWidth > innerWidth) out.push('the page scrolls sideways'); if (pane.scrollWidth > pane.clientWidth + 1) out.push('the pane scrolls sideways');
    for (const e of pane.querySelectorAll('button, input, select, textarea, h2, h3')) {
      const r = e.getBoundingClientRect(); if (!r.width || r.width < 2) continue;
      if (!e.closest('.tpl-strip') && (r.left < -0.5 || r.right > innerWidth + 0.5)) out.push('outside: ' + (e.innerText || e.className).slice(0, 40));
      if (e.tagName === 'BUTTON' && matchMedia('(pointer: coarse)').matches && r.height < 39.5) out.push('small: ' + (e.innerText || e.getAttribute('aria-label')) + ' ' + r.height);
    }
    return out;
  }), []);
}

for (const [label, size] of [['phone', PHONE], ['laptop', LAPTOP]]) test(label + ': a first visit leads into something that works, without an account', { timeout: 120000 }, async () => {
  const { ctx, page, errors } = await open(size);
  assert.equal(await page.locator('.prow').count(), 0); assert.equal(await page.locator('.way').count(), 3); await fits(page);
  const idea = page.getByRole('button', { name: /^Start from an idea/ });
  assert.equal(await idea.getAttribute('aria-expanded'), 'false'); await idea.click(); assert.equal(await page.getByRole('list', { name: 'Ideas that are ready to run' }).getByRole('listitem').count(), 5); await fits(page);
  await page.getByRole('button', { name: 'A to-do list that remembers' }).click();
  await page.waitForSelector('.app[data-view="preview"] .brand-name:has-text("To-do app")'); await page.frameLocator('.pane-preview iframe.frame').locator('h1').first().waitFor({ timeout: 20000 });
  await page.click('.nav-btn:has-text("Projects")'); await page.waitForSelector('.pcard.last .pname:has-text("To-do app")'); assert.equal(await page.locator('.welcome').count(), 0, 'the welcome is only for people without projects');
  await page.getByRole('button', { name: 'Run To-do app' }).click(); await page.waitForSelector('.app[data-view="preview"]');
  assert.deepEqual(errors, []); await ctx.close();
});

test('the welcome: a game starts, files open, and closing it is for good', { timeout: 120000 }, async () => {
  let { ctx, page } = await open(PHONE);
  await page.getByRole('button', { name: /^Play a game and change it/ }).click(); await page.waitForSelector('.app[data-view="preview"] .brand-name:has-text("Neon Breakout")'); await page.frameLocator('.pane-preview iframe.frame').locator('canvas').first().waitFor({ timeout: 20000 }); await ctx.close();
  ({ ctx, page } = await open(LAPTOP));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /^Open my files/ }).click()]);
  await chooser.setFiles({ name: 'garden.html', mimeType: 'text/html', buffer: Buffer.from('<h1>My garden</h1>') });
  await page.waitForSelector('.brand-name:has-text("garden")'); await page.frameLocator('.pane-preview iframe.frame').locator('h1:has-text("My garden")').waitFor({ timeout: 20000 }); await ctx.close();
  ({ ctx, page } = await open(PHONE));
  await page.click('[aria-label="Close the welcome"]'); await page.waitForSelector('.welcome', { state: 'detached' });
  await page.reload(); await ready(page); assert.equal(await page.locator('.welcome').count(), 0); assert.ok(await page.locator('.tpl').first().isVisible()); await ctx.close();
});

test('eight projects: search, kinds, order and pins, remembered', { timeout: 120000 }, async () => {
  const { ctx, page, errors } = await open(LAPTOP); await seed(page, EIGHT);
  assert.equal(await page.locator('.pcard.last .pname').innerText(), 'Budget planner'); assert.equal(await page.locator('.prow').count(), 7, 'the last one and six more');
  await page.click('.pmore'); assert.equal(await page.locator('.prow').count(), 8); assert.equal((await names(page))[0], 'Level 10');
  await page.getByRole('searchbox', { name: 'Search projects' }).fill('level'); assert.deepEqual(await names(page), ['Level 10', 'Level 9']); assert.equal(await page.locator('.pcard.last').count(), 0);
  await page.fill('[aria-label="Search projects"]', 'level advance'); assert.deepEqual(await names(page), ['Level 9'], 'the console counts too');
  await page.fill('[aria-label="Search projects"]', 'nothing like this'); await page.click('.pnone button'); assert.equal(await page.inputValue('[aria-label="Search projects"]'), '');
  await page.selectOption('[aria-label="Kind of project"]', 'game'); assert.deepEqual(await names(page), ['Moon garden']); await page.selectOption('[aria-label="Kind of project"]', 'console'); assert.deepEqual(await names(page), ['Level 10', 'Level 9']);
  assert.deepEqual(await page.locator('.plist .cover-sys').allInnerTexts(), ['SNES', 'Game Boy Advance'], 'a console game without a picture shows its system');
  await page.selectOption('[aria-label="Kind of project"]', 'all'); await page.selectOption('[aria-label="Order of projects"]', 'name');
  assert.deepEqual((await names(page)).map((n) => n.slice(0, 7)), ['A very ', 'Level 9', 'Level 1', 'Maze ma', 'Moon ga', 'Recipe ', 'Zoo']);
  await page.click('[aria-label="Actions for Zoo"]'); await page.click('.menu button:has-text("Pin to top")'); assert.equal((await names(page))[0], 'Zoo');
  await page.reload(); await ready(page); await page.waitForSelector('.prow'); assert.equal((await names(page))[0], 'Zoo'); assert.equal(await page.inputValue('[aria-label="Order of projects"]'), 'name');
  await page.click('[aria-label="Actions for Zoo"]'); await page.click('.menu button:has-text("Unpin")'); assert.equal((await names(page))[0].slice(0, 6), 'A very');
  await page.click('[aria-label="Actions for Level 9"]'); await page.click('.menu button:has-text("Details")'); await page.waitForSelector('.sheet[aria-label="Level 9"]');
  const facts = await page.locator('.pdetails').innerText(); assert.match(facts, /Game Boy Advance game/); assert.match(facts, /Files\s+2/); assert.match(facts, /Not in a backup yet/);
  await page.keyboard.press('Escape'); await page.waitForSelector('.sheet', { state: 'detached' });
  await page.click('[aria-label="Actions for Level 9"]'); await page.click('.menu button:has-text("Delete")'); await page.waitForSelector('.pmore', { state: 'detached' }); await page.click('.toast button:has-text("Undo")'); await page.waitForSelector('.pmore');
  assert.deepEqual(errors, []); await ctx.close();
});

test('the keyboard alone: open, rename in place, cancel a rename', { timeout: 90000 }, async () => {
  const { ctx, page } = await open(LAPTOP); await seed(page, EIGHT.slice(0, 3));
  const on = () => page.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.innerText), tabTo = async (what) => { for (let i = 0; i < 40; i++) { if (what.test(await on())) return; await page.keyboard.press('Tab'); } assert.fail('Tab never reached ' + what); };
  const rename = async () => { await page.waitForFunction(() => document.activeElement?.closest('.menu')); await tabTo(/^Rename$/); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.activeElement?.closest('.prename')); };
  await page.focus('.pcard.last .prow'); await tabTo(/^Run Budget planner$/); await tabTo(/^Actions for Level 10$/); await page.keyboard.press('Enter'); await rename();
  await page.keyboard.type('Cave of glass'); await page.keyboard.press('Enter'); await page.waitForSelector('.plist .pname:has-text("Cave of glass")'); await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Actions for Cave of glass');
  await page.keyboard.press('Enter'); await rename(); await page.keyboard.type('Nope'); await page.keyboard.press('Escape'); await page.waitForSelector('.prename', { state: 'detached' }); assert.ok((await names(page)).includes('Cave of glass'));
  await page.reload(); await ready(page); await page.waitForSelector('.plist .pname:has-text("Cave of glass")');
  await page.focus('.plist .prow'); await page.keyboard.press('Enter'); await page.waitForSelector('.app[data-view="code"]');
  await ctx.close();
});

for (const [w, h] of [[320, 640], [390, 844], [844, 390], [1024, 700], [1366, 768], [1920, 1080]]) test(w + ' px wide: nothing is cut off, with and without projects', { timeout: 90000 }, async () => {
  const { ctx, page, errors } = await open({ width: w, height: h }); await fits(page);
  await seed(page, EIGHT); await page.click('.pmore'); await fits(page);
  // Every menu opens inside the window.
  for (const n of ['Budget planner', 'Level 10', 'Level 9', 'Zoo']) { await page.click(`[aria-label="Actions for ${n}"]`); const m = await page.locator('.menu').boundingBox(); assert.ok(m.x >= 0 && m.x + m.width <= w, n + ' menu at ' + m.x); await page.keyboard.press('Escape'); await page.waitForSelector('.menu', { state: 'detached' }); }
  const at = await page.evaluate(() => ['.home-a', '.home-b', '.home-wide'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.right, r.top]; }));
  if (w >= 1000) { assert.ok(at[1][0] > at[0][1], 'two columns'); assert.ok(at[2][1] - at[2][0] <= 1480, 'the lines stay readable'); } else assert.ok(at[1][2] > at[0][2], 'one column, projects first');
  assert.deepEqual(errors, []); await ctx.close();
});

test('templates: groups, a filter, and pictures that rest off the screen and with reduced motion', { timeout: 60000 }, async () => {
  const { ctx, page } = await open(LAPTOP), total = await page.locator('.tpl').count(), group = page.getByRole('group', { name: 'Kind of template' });
  assert.equal(await page.locator('.tpl-art svg').count(), total, 'a picture for each');
  await group.getByRole('button', { name: 'Games' }).click(); assert.equal(await page.locator('.tpl-group').count(), 1); assert.ok(await page.locator('.tpl:has-text("Tiny Platformer")').isVisible());
  await group.getByRole('button', { name: 'All' }).click(); assert.equal(await page.locator('.tpl').count(), total);
  const state = (n) => page.locator('.tpl-group').nth(n).locator('[class^="a-"]').first().evaluate((e) => getComputedStyle(e).animationPlayState);
  await page.locator('.tpl-group').first().scrollIntoViewIfNeeded(); await page.waitForFunction(() => document.querySelector('.tpl-group').classList.contains('live')); assert.equal(await state(0), 'running');
  await page.evaluate(() => document.querySelector('.pane-projects .scroll').scrollTo(0, 1e6)); await page.waitForFunction(() => !document.querySelector('.tpl-group').classList.contains('live')); assert.equal(await state(0), 'paused'); await ctx.close();
  const calm = await open(PHONE, { reducedMotion: 'reduce' }); assert.equal(await calm.page.locator('[class^="a-"]').first().evaluate((e) => getComputedStyle(e).animationName), 'none'); await calm.ctx.close();
});

test('two hundred projects: a short list first, no stored files are read, all of them on request', { timeout: 120000 }, async () => {
  const { ctx, page, errors } = await open(PHONE); await seed(page, Array.from({ length: 200 }, (_, i) => ({ name: 'Project ' + i, files: { 'index.html': 'hi', 'a.png': { bin: true, id: 'b' + i, size: 9, mime: 'image/png' } } })));
  assert.equal(await page.locator('.prow').count(), 7); await page.click('.pmore:has-text("Show all 200 projects")'); assert.equal(await page.locator('.prow').count(), 200);
  assert.equal(await page.locator('.plist .prow').last().evaluate((e) => getComputedStyle(e).contentVisibility), 'auto');
  await page.locator('.prow:has-text("Project 199")').scrollIntoViewIfNeeded(); assert.ok(await page.locator('.prow:has-text("Project 199")').isVisible());
  assert.equal(await page.evaluate(() => window.__blobReads), 0); await fits(page);
  await page.fill('[aria-label="Search projects"]', '199'); assert.deepEqual(await names(page), ['Project 199']);
  assert.deepEqual(errors, []); await ctx.close();
});
