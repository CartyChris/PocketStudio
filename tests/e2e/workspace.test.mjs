// The workspace against `next start` (run `npm run build` first): panes and their divider, nothing cut off at common window sizes,
// search in all files, the file list, tabs, shortcuts and the editor's helpers, on a phone and on computers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onFail } from '../onfail.mjs';
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3267, URL0 = 'http://localhost:' + PORT;
let server, browser;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
onFail(() => browser, 'workspace');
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
    let scrolls = false; for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1 && !p.classList.contains('scroll')) { scrolls = true; break; }
    if (scrolls) continue;
    if (r.left < -1 || r.right > innerWidth + 1) bad.push((el.getAttribute('aria-label') || el.className || el.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    const pane = el.closest('.scrim') ? null : el.closest('.pane')?.getBoundingClientRect();      // a sheet lies over the whole window, whichever pane opened it
    if (pane && (r.right > pane.right + 1 || r.left < pane.left - 1)) bad.push('outside its pane: ' + (el.getAttribute('aria-label') || el.className));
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
  let at = await bar.boundingBox(); await page.mouse.move(at.x, y); await page.mouse.down(); await page.mouse.move(viewport.width - 5, y, { steps: 6 }); await page.mouse.up();
  assert.ok((await box(page, '.pane-preview')).width >= 319, 'preview keeps its smallest width'); assert.deepEqual(await cutOff(page), []);
  at = await bar.boundingBox(); await page.mouse.move(at.x, y); await page.mouse.down(); await page.mouse.move(90, y, { steps: 6 }); await page.mouse.up();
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

const PAGE = '<link rel="stylesheet" href="css/site.css">\n<script src="src/hero.js"></script>\n<h1 id="up">hero</h1>';
const FILES = { 'src/hero.js': 'function jump() {}\nconst hero = 1; // hero\nfunction land() {}\n', 'css/site.css': '.hero { color: #ff0000; }\n#up { margin: 0; }\n' };
const read = (page, f) => page.evaluate((p) => window.PocketStudio.file(p), f);
const names = (page) => page.evaluate(() => window.PocketStudio.files().sort());

for (const [name, viewport] of [['phone', PHONE], ['laptop', LAPTOP]]) test('search in all files on a ' + name + ': options, jump, replace with a preview, undo', { timeout: 120000 }, async () => {
  const { page, ctx, errors } = await open(viewport); await project(page, PAGE, FILES);
  if (viewport === PHONE) { await page.click('.pane-code [aria-label="More file actions"]'); await page.click('.pane-code .menu button:has-text("Search in all files")'); } else await page.keyboard.press('Control+Shift+F');
  await page.fill('.finder [aria-label="Search for"]', 'HERO'); await page.waitForSelector('.finder-sum:has-text("5 results in 3 files")'); assert.deepEqual(await cutOff(page), []);
  await page.click('.finder .chip:has-text("Match case")'); await page.waitForSelector('.finder-sum:has-text("Nothing found")'); await page.click('.finder .chip:has-text("Match case")');
  await page.click('.finder .chip:has-text("Pattern")'); await page.fill('.finder [aria-label="Search for"]', '(a+)+$'); await page.waitForSelector('.finder-sum:has-text("almost forever")'); await page.click('.finder .chip:has-text("Pattern")');
  await page.fill('.finder [aria-label="Search for"]', 'hero'); await page.click('.finder .chip:has-text("Which files")'); await page.fill('.finder-globs input >> nth=0', '*.js'); await page.waitForSelector('.finder-sum:has-text("2 results in 1 file")');
  await page.click('.find-hit >> nth=1'); await page.waitForSelector('.ftab.on:has-text("hero.js")'); await page.waitForSelector('.status:has-text("Ln 2")');
  if (viewport === PHONE) { await page.click('.pane-code [aria-label="More file actions"]'); await page.click('.pane-code .menu button:has-text("Search in all files")'); } else await page.keyboard.press('Control+Shift+F');
  assert.equal(await page.inputValue('.finder [aria-label="Search for"]'), 'hero', 'the search is still there'); await page.fill('.finder-globs input >> nth=0', '');
  await page.click('.finder [aria-label="Replace"]'); await page.fill('.finder [aria-label="Replace with"]', 'frog'); await page.waitForSelector('.find-text ins:has-text("frog")');
  await page.click('.finder [aria-label="Replace in line 1 of css/site.css"]'); await page.waitForFunction(() => window.PocketStudio.file('css/site.css').startsWith('.frog')); assert.match(await read(page, 'src/hero.js'), /hero/);
  await page.waitForSelector('.finder-sum:has-text("4 results in 2 files")'); await page.click('.finder button:has-text("Replace all")'); await page.waitForFunction(() => /frog = 1; \/\/ frog/.test(window.PocketStudio.file('src/hero.js')));
  await page.click('.toast:has-text("Replaced 4 matches") button:has-text("Undo")'); await page.waitForFunction(() => /hero = 1; \/\/ hero/.test(window.PocketStudio.file('src/hero.js')));
  assert.match(await read(page, 'css/site.css'), /frog/, 'undo takes back one step'); assert.deepEqual(errors, []); await ctx.close();
});

for (const [name, viewport] of [['phone', PHONE], ['wide screen', DESK]]) test('files on a ' + name + ': folders, rename with references, move, copy, delete several', { timeout: 120000 }, async () => {
  const { page, ctx, errors } = await open(viewport); await project(page, PAGE, FILES);
  const at = viewport === PHONE ? '.sheet' : '.files-col', list = async () => { if (viewport === PHONE && !(await page.locator('.sheet .tree').count())) { await page.click('.pane-code [aria-label="Files (Ctrl+P)"]'); await page.waitForSelector('.sheet .tree'); } };
  const act = async (path, what) => { await list(); await page.locator(at + ' [aria-label="Actions for ' + path + '"]').click({ force: true }); await page.click(at + ' .menu button:has-text("' + what + '")'); };
  await list(); await page.click(at + ' .tree-dir:has-text("css/")'); assert.equal(await page.locator(at + ' .tree-name:has-text("site.css")').count(), 0, 'closed'); await page.click(at + ' .tree-dir:has-text("css/")');
  await act('css/site.css', 'Rename'); await page.waitForSelector(at + ' .tree-rename'); await page.fill(at + ' .tree-rename', 'look.css'); await page.keyboard.press('Enter');
  await page.waitForSelector('.refs-row:has-text("css/look.css")'); assert.deepEqual(await cutOff(page), []); await page.click('.sheet button:has-text("Update 1 reference")'); await page.waitForFunction(() => window.PocketStudio.file('index.html').includes('href="css/look.css"'));
  await act('src/hero.js', 'Move to'); await page.click('.move-dir:has-text("css/")'); await page.waitForSelector('.refs-row:has-text("css/hero.js")'); await page.click('.sheet button:has-text("Leave them")'); assert.deepEqual(await names(page), ['css/hero.js', 'css/look.css', 'index.html']);
  await act('css/hero.js', 'Duplicate'); await page.waitForFunction(() => window.PocketStudio.files().includes('css/hero copy.js'));
  await act('css/hero copy.js', 'Choose several'); await page.click(at + ' .tree-name[title="css/look.css"]'); await page.click(at + ' .tree-picked button:has-text("Delete")'); await page.click('.dialog button:has-text("Delete")');
  await page.waitForFunction(() => window.PocketStudio.files().length === 2); await page.click('.toast:has-text("Deleted 2 files") button:has-text("Undo")'); await page.waitForFunction(() => window.PocketStudio.files().length === 4);
  if (viewport !== PHONE) {
    await page.focus(at + ' .tree-name[title="index.html"]'); await page.keyboard.press('ArrowDown'); assert.equal(await page.evaluate(() => document.activeElement.dataset.path), 'css/'); await page.keyboard.press('ArrowLeft'); await page.waitForFunction(() => document.activeElement.getAttribute('aria-expanded') === 'false');
    await page.reload(); await page.waitForSelector('.files-col .tree-dir'); assert.equal(await page.getAttribute('.files-col .tree-dir', 'aria-expanded'), 'false', 'folders stay as they were');
    await page.click('.files-col [aria-label="Hide the files column"]'); assert.equal(await page.locator('.files-col').count(), 0);
  }
  assert.deepEqual(errors, []); await ctx.close();
});

test('tabs: close, middle click, keys, close others, and the place in a file after a reload', { timeout: 90000 }, async () => {
  const { page, ctx, errors } = await open(LAPTOP); await project(page, PAGE, { ...FILES, 'long.txt': Array.from({ length: 300 }, (_, i) => 'line ' + (i + 1)).join('\n') });
  const tabs = () => page.locator('.ftab').evaluateAll((l) => l.map((t) => t.dataset.tab)); assert.deepEqual(await tabs(), ['index.html', 'src/hero.js', 'css/site.css', 'long.txt']);
  await page.click('.ftab[data-tab="src/hero.js"]', { button: 'middle' }); assert.deepEqual(await tabs(), ['index.html', 'css/site.css', 'long.txt']);
  await page.keyboard.press('Control+Shift+Period'); await page.waitForSelector('.ftab.on:has-text("index.html")'); await page.keyboard.press('Control+Shift+Comma'); await page.waitForSelector('.ftab.on:has-text("long.txt")');
  await page.keyboard.press('Control+g'); await page.fill('[aria-label="Line number"]', '250'); await page.keyboard.press('Enter'); await page.waitForSelector('.status:has-text("Ln 250")');
  await page.waitForFunction(() => /"long\.txt":\[250,/.test(localStorage.getItem('pforge.workspace.v1') || '')); await page.waitForSelector('.save-dot.saved');
  await page.reload(); await page.waitForSelector('.pane-code .cm-content', { timeout: 30000 }); await page.click('.ftab[data-tab="long.txt"]'); await page.waitForSelector('.status:has-text("Ln 250")'); await page.waitForSelector('.cm-line:has-text("line 250")');
  await page.focus('.ftab.on'); await page.keyboard.press('Shift+ArrowLeft'); assert.deepEqual(await tabs(), ['index.html', 'long.txt', 'css/site.css']);
  await page.focus('.ftab.on'); await page.keyboard.press('Delete'); assert.deepEqual(await tabs(), ['index.html', 'css/site.css']); await page.waitForSelector('.ftab.on:has-text("site.css")');
  await page.click('.pane-code [aria-label="More file actions"]'); await page.click('.pane-code .menu button:has-text("Close other tabs")'); assert.deepEqual(await tabs(), ['css/site.css']); assert.equal((await names(page)).length, 4, 'files stay');
  assert.deepEqual(errors, []); await ctx.close();
});

test('shortcuts: the list, views, console; symbols and colours in the editor', { timeout: 90000 }, async () => {
  const { page, ctx, errors } = await open(LAPTOP); await project(page, PAGE, FILES);
  await page.locator('.cm-content').click(); await page.keyboard.type('?'); assert.equal(await page.locator('.keys-groups').count(), 0, 'typing is typing');
  await page.focus('.nav-btn >> nth=0'); await page.keyboard.press('Shift+?'); await page.waitForSelector('.keys-groups:has-text("Search in all files")'); assert.deepEqual(await cutOff(page), []); await page.keyboard.press('Escape');
  await page.keyboard.press('Control+4'); await page.waitForSelector('.app[data-view="ai"]'); await page.keyboard.press('Control+2'); await page.waitForFunction(() => document.activeElement?.closest('.cm-editor'));
  await page.keyboard.press('Control+Backquote'); await page.waitForSelector('.pane-preview .console'); await page.keyboard.press('Control+Backquote'); await page.waitForSelector('.pane-preview .console', { state: 'detached' });
  await page.click('.ftab[data-tab="src/hero.js"]'); await page.keyboard.press('Control+Shift+O'); await page.fill('[aria-label="Symbol or line"]', 'lan'); assert.match(await page.locator('.syms li.on').innerText(), /land/); await page.keyboard.press('Enter'); await page.waitForSelector('.status:has-text("Ln 3")');
  await page.click('.ftab[data-tab="css/site.css"]'); await page.waitForSelector('.cm-color input');
  await page.locator('.cm-color input').first().evaluate((el) => { el.value = '#00ff00'; el.dispatchEvent(new Event('change', { bubbles: true })); }); await page.waitForFunction(() => window.PocketStudio.file('css/site.css').includes('color: #00ff00;'));
  assert.deepEqual(errors, []); await ctx.close();
});
