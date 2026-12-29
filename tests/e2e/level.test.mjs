// Level Studio against `next start` (run `npm run build` first): paint, undo, save, reopen from Files, play in place, make a
// game, and nothing cut off from 320 to 1920 pixels. Also the "Level pack platformer" template on its own, plain and in a
// sandboxed frame from another origin, the way the studio previews projects.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { onFail } from '../onfail.mjs';
const require = createRequire(import.meta.url);
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3264, URL0 = 'http://localhost:' + PORT;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
let axe = null;
try { axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { try { axe = readFileSync(process.env.AXE_PATH || '', 'utf8'); } catch { axe = null; } }
let server, browser, files, host;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  files = createServer(async (req, res) => {
    const f = join(root, 'templates', 'leveled', new URL(req.url, 'http://x').pathname.replace(/\.\./g, ''));
    try { const body = await readFile(f); res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'text/plain', 'access-control-allow-origin': '*' }); res.end(body); } catch { res.writeHead(404); res.end(); }
  });
  host = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><body style="margin:0"><iframe id="f" sandbox="allow-scripts" style="border:0;width:390px;height:780px" src="http://localhost:${files.address().port}/index.html"></iframe>`); });
  await new Promise((r) => files.listen(0, r)); await new Promise((r) => host.listen(0, r));
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); files?.close(); host?.close(); });
onFail(() => browser, 'level');

const PHONE = { width: 390, height: 844 }, LAPTOP = { width: 1366, height: 768 };
async function open(viewport) {
  const touch = viewport.width < 600, ctx = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch });
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', '{"aiAgent":false}'); } catch { /* a sandboxed preview frame */ } });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL0); await page.waitForSelector('.forge-label');
  return { page, ctx, errors };
}
const studio = async (page) => { await page.click('.make-card:has-text("Level Studio")'); await page.waitForSelector('.lv-board[data-view]'); };
const blank = async (page) => { await page.click('.tpl:has-text("Blank page")'); await page.waitForSelector('.brand-name:has-text("Blank page")'); await page.click('.nav-btn:has-text("Projects")'); };
/** The middle of a map cell on the screen. */
const cell = (page, x, y) => page.evaluate(([cx, cy]) => { const c = document.querySelector('.lv-board'), r = c.getBoundingClientRect(), [vx, vy, z] = c.dataset.view.split(' ').map(Number); return { x: r.left + ((cx + 0.5) * 16 - vx) * z, y: r.top + ((cy + 0.5) * 16 - vy) * z }; }, [x, y]);
const tiles = (page) => page.locator('.lv-board').getAttribute('data-tiles').then(Number);
const until = (page, n) => page.waitForFunction((k) => Number(document.querySelector('.lv-board')?.dataset.tiles) === k, n);
const main = (page, path) => page.evaluate((p) => JSON.parse(window.PocketStudio.file(p)).layers.main.rows, path);

test('laptop: paint a line, undo, redo, save, reopen from Files, and see the text', { timeout: 120000 }, async () => {
  const { page, ctx, errors } = await open(LAPTOP);
  await blank(page); await studio(page);
  const before = await tiles(page);
  await page.click('.lv-tool[aria-label="Pencil"]');
  const a = await cell(page, 4, 4), b = await cell(page, 9, 4);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 3 }); await page.mouse.up();
  await until(page, before + 6);
  await page.click('.lv-bar [aria-label="Undo"]'); await until(page, before);
  await page.keyboard.press('Control+Shift+z'); await until(page, before + 6);
  // Rectangle, then fill the eraser over it: one step each.
  await page.click('.lv-tool[aria-label="Rectangle"]');
  const c = await cell(page, 20, 2), d = await cell(page, 22, 4);
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(d.x, d.y, { steps: 4 }); await page.mouse.up(); await until(page, before + 15);
  await page.keyboard.press('Control+z'); await until(page, before + 6);
  await page.click('.lv-save'); await page.waitForSelector('.toast:has-text("Saved levels/my-level.level.json")');
  const rows = await main(page, 'levels/my-level.level.json'); assert.equal(rows.length, 15); assert.match(rows[4], /^0\*4 \d+/);
  assert.ok((await page.evaluate(() => window.PocketStudio.files())).includes('levels/tiles-meadow.png'), 'the tile picture is saved too');
  await page.click('.sheet-x'); await page.waitForSelector('.lv', { state: 'detached' });
  // The file list opens it here again; the menu shows the text.
  await page.click('.nav-btn:has-text("Code")'); await page.click('.ibtn[aria-label="Files (Ctrl+P)"]'); await page.click('.tree-name:has-text("my-level.level.json")');
  await page.waitForSelector('.lv-title:has-text("levels/my-level.level.json")'); assert.equal(await tiles(page), before + 6);
  await page.click('.lv-bar [aria-label="More level actions"]'); await page.click('.menu button:has-text("Open as text")');
  await page.waitForSelector('.lv', { state: 'detached' }); await page.waitForSelector('.ftab.on:has-text("my-level.level.json")');
  assert.deepEqual(errors, []); await ctx.close();
});

test('laptop: the keyboard alone can paint and place, and unsaved work survives a reload', { timeout: 120000 }, async () => {
  const { page, ctx, errors } = await open(LAPTOP);
  await studio(page); const before = await tiles(page);
  await page.focus('.lv-board'); await page.keyboard.press('b');
  await page.click('.lv-zoom [aria-label="Show the whole level"]'); await page.focus('.lv-board');
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter'); await until(page, before + 1);
  const objects = Number(await page.locator('.lv-board').getAttribute('data-objects'));
  await page.keyboard.press('o'); await page.click('.lv-objs button:has-text("Sign")'); await page.focus('.lv-board'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
  await page.waitForFunction((n) => Number(document.querySelector('.lv-board').dataset.objects) === n + 1, objects);
  await page.waitForSelector('.lv-group:has-text("Shows its text")');
  await page.waitForFunction(() => (localStorage.getItem('pf.level.draft') || '').includes('"type'));
  await page.waitForFunction((n) => { const d = JSON.parse(localStorage.getItem('pf.level.draft')); return JSON.parse(d.text).objects.length === n + 1; }, objects);
  await page.reload(); await page.waitForSelector('.forge-label'); await studio(page); assert.equal(await tiles(page), before + 1);
  assert.deepEqual(errors, []); await ctx.close();
});

test('phone: tap to paint, two fingers move the view without painting, and play it in place', { timeout: 120000 }, async () => {
  const { page, ctx, errors } = await open(PHONE);
  await blank(page); await studio(page); const before = await tiles(page);
  await page.tap('.lv-tool[aria-label="Pencil"]');
  const p = await cell(page, 5, 5); await page.touchscreen.tap(p.x, p.y); await until(page, before + 1);
  const view = () => page.locator('.lv-board').getAttribute('data-view'), v0 = await view();
  const cdp = await ctx.newCDPSession(page), q = await cell(page, 3, 6), touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  await touch('touchStart', [[q.x, q.y]]); await touch('touchStart', [[q.x, q.y], [q.x + 80, q.y]]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [[q.x - i * 4, q.y], [q.x + 80 + i * 12, q.y]]);
  await touch('touchEnd', []);
  await page.waitForFunction((old) => document.querySelector('.lv-board').dataset.view !== old, v0);
  assert.equal(await tiles(page), before + 1, 'the pinch drew nothing'); const v1 = await view(); assert.ok(Number(v1.split(' ')[2]) > Number(v0.split(' ')[2]), 'spreading two fingers zooms in');
  await page.tap('.lv-play'); await page.waitForSelector('.lv-playing[data-at]');
  await page.waitForFunction(() => { const [x, y] = document.querySelector('.lv-playing').dataset.at.split(' ').map(Number); return x > 0 && y > 150; });
  const x0 = Number((await page.locator('.lv-playing').getAttribute('data-at')).split(' ')[0]), right = await page.locator('.lv-pad-btn[aria-label="Move right"]').boundingBox();
  await touch('touchStart', [[right.x + right.width / 2, right.y + right.height / 2]]);
  await page.waitForFunction((x) => Number(document.querySelector('.lv-playing').dataset.at.split(' ')[0]) > x + 40, x0); await touch('touchEnd', []);
  await page.tap('.lv-play'); await page.waitForSelector('.lv-board[data-view]'); assert.equal(await view(), v1, 'back where the editing stopped');
  assert.deepEqual(errors, []); await ctx.close();
});

test('laptop: playing with the keyboard, Escape goes back to the editor and not out of it', { timeout: 90000 }, async () => {
  const { page, ctx, errors } = await open(LAPTOP);
  await studio(page); await page.click('.lv-play'); await page.waitForSelector('.lv-playing[data-at]');
  const at = async () => (await page.locator('.lv-playing').getAttribute('data-at')).split(' ').map(Number);
  await page.waitForFunction(() => Number(document.querySelector('.lv-playing').dataset.at.split(' ')[1]) > 150); const [x, y] = await at();
  await page.keyboard.down('ArrowRight'); await page.waitForFunction((x0) => Number(document.querySelector('.lv-playing').dataset.at.split(' ')[0]) > x0 + 30, x); await page.keyboard.up('ArrowRight');
  await page.keyboard.down('Space'); await page.waitForFunction((y0) => Number(document.querySelector('.lv-playing').dataset.at.split(' ')[1]) < y0 - 20, y); await page.keyboard.up('Space');
  assert.equal(await page.locator('.lv-playing').count(), 1, 'Space did not press the Stop button');
  await page.keyboard.press('Escape'); await page.waitForSelector('.lv-board'); assert.equal(await page.locator('.lv').count(), 1);
  assert.deepEqual(errors, []); await ctx.close();
});

for (const viewport of [{ width: 320, height: 640 }, PHONE, { width: 430, height: 932 }, { width: 844, height: 390 }, LAPTOP, { width: 1920, height: 1080 }]) test(`nothing is cut off at ${viewport.width} by ${viewport.height}`, { timeout: 90000 }, async () => {
  const { page, ctx } = await open(viewport); await studio(page);
  for (const tab of ['Tiles', 'Layers', 'Objects', 'Level']) {
    if (await page.locator(`.lv-tabs button:has-text("${tab}")`).getAttribute('aria-selected') !== 'true') await page.click(`.lv-tabs button:has-text("${tab}")`);
    await page.waitForSelector('.lv-panel');
    const bad = await page.evaluate(() => {
      const out = [], W = innerWidth, H = innerHeight, panel = document.querySelector('.lv-panel'), touch = matchMedia('(pointer: coarse)').matches;
      if (document.documentElement.scrollWidth > W) out.push('the page scrolls sideways'); if (panel.scrollWidth > panel.clientWidth + 1) out.push('the panel scrolls sideways');
      for (const e of document.querySelectorAll('.lv button, .lv input, .lv select')) {
        const r = e.getBoundingClientRect(); if (!r.width) continue; const name = e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30) || e.type;
        if (r.left < -0.5 || r.right > W + 0.5) out.push(name + ' is outside the screen sideways');
        if (!e.closest('.lv-panel, .lv-tools') && (r.top < -0.5 || r.bottom > H + 0.5)) out.push(name + ' is above or below the screen');
        if (touch && (r.height < 39.5 || (e.tagName === 'BUTTON' && r.width < 39.5))) out.push(name + ' is too small to tap: ' + Math.round(r.width) + 'x' + Math.round(r.height));
      }
      const s = document.querySelector('.lv-stage').getBoundingClientRect(); if (s.width < 100 || s.height < 110) out.push('the canvas has no room: ' + s.width + 'x' + s.height);
      return out;
    });
    assert.deepEqual(bad, [], tab);
  }
  if (axe) { await page.evaluate(axe); assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document.querySelector('.sheet'))).violations.map((x) => x.id + ': ' + x.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', '))), []); }
  await page.screenshot({ path: join(root, 'tests', '.out', `level-studio-${viewport.width}.png`) });
  await ctx.close();
});

test('panels: change the set, a tile\'s kind and the size, hide a layer, export C, and undo all of it', { timeout: 120000 }, async () => {
  const { page, ctx, errors } = await open(LAPTOP);
  await blank(page); await studio(page); const before = await tiles(page);
  await page.click('.lv-more:has-text("Change or add tiles")'); await page.click('.lv-panel button:has-text("Cave")'); await page.waitForSelector('.lv-panel button[aria-pressed="true"]:has-text("Cave")');
  await page.fill('.lv-panel input[type="search"]', 'chest'); await page.click('.lv-art[aria-label="Add chest"]'); await page.waitForSelector('.lv-sheet canvas[data-count="49"]');
  await page.locator('.lv-panel .lv-field:has-text("Tile 49") select').selectOption('coin');
  await page.click('.lv-tabs button:has-text("Layers")'); await page.click('[aria-label="Foreground visible"]'); await page.waitForSelector('[aria-label="Foreground visible"][aria-pressed="false"]');
  await page.click('.lv-tabs button:has-text("Level")'); await page.fill('.lv-pair .lv-field:has-text("Width") input', '60'); await page.keyboard.press('Tab'); await page.click('.lv-panel button:has-text("Resize")'); await page.waitForSelector('.lv-board[aria-label*="60 by 15"]');
  await page.click('[aria-label="Add C header to the project"]'); await page.waitForSelector('.toast:has-text("Added levels/my-level.h")');
  assert.match(await page.evaluate(() => window.PocketStudio.file('levels/my-level.h')), /static const unsigned char lvl_my_level_main\[900\]/);
  await page.click('.lv-save'); await page.waitForSelector('.toast:has-text("Saved levels/my-level.level.json")');
  const l = await page.evaluate(() => JSON.parse(window.PocketStudio.file('levels/my-level.level.json'))); assert.equal(l.width, 60); assert.equal(l.sheet.count, 49); assert.ok(l.kinds.coin.includes(49)); assert.equal(l.layers.foreground.visible, false);
  while (await page.locator('.lv-bar [aria-label="Undo"]').isEnabled()) await page.click('.lv-bar [aria-label="Undo"]');
  await page.waitForSelector('.lv-board[aria-label*="48 by 15"]'); assert.equal(await tiles(page), before);
  assert.deepEqual(errors, []); await ctx.close();
});

test('a level becomes a finished game in its own project', { timeout: 120000 }, async () => {
  const { page, ctx, errors } = await open(PHONE);
  await studio(page); await page.tap('.lv-tabs button:has-text("Level")'); await page.tap('.lv-panel button:has-text("New game from this level")');
  await page.waitForSelector('.brand-name:has-text("My level")');
  const f = page.frameLocator('.pane-preview iframe.frame'); await f.locator('#start:not([disabled])').click();
  assert.equal(await f.locator('body').evaluate(() => window.__game.state), 'playing'); assert.equal(await f.locator('body').evaluate(() => window.__game.levels), 1);
  const names = await page.evaluate(() => window.PocketStudio.files());
  assert.ok(names.includes('levels/my-level.level.json') && names.includes('levels/level-kit.js') && names.includes('levels/tiles-meadow.png')); assert.ok(!names.includes('levels/one.level.json'));
  assert.deepEqual(errors, []); await ctx.close();
});

for (const mode of ['direct', 'sandboxed frame']) test(`the template starts, moves, jumps and pauses (${mode})`, { timeout: 60000 }, async () => {
  const ctx = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true }), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  let f = page; if (mode === 'direct') await page.goto(`http://localhost:${files.address().port}/index.html`); else { await page.goto(`http://localhost:${host.address().port}/`); f = await (await page.waitForSelector('#f')).contentFrame(); }
  await f.waitForSelector('#start:not([disabled])'); assert.equal(await f.evaluate(() => window.__game.levels), 3);
  await f.click('#start'); await f.waitForFunction(() => window.__game.play.player.ground); const x = await f.evaluate(() => window.__game.x), y = await f.evaluate(() => window.__game.y);
  await f.locator('[data-k="right"]').dispatchEvent('pointerdown', { pointerId: 5 }); await f.waitForFunction((x0) => window.__game.x > x0 + 30, x);
  await f.locator('[data-k="jump"]').dispatchEvent('pointerdown', { pointerId: 6 }); await f.waitForFunction((y0) => window.__game.y < y0 - 20, y);
  for (const k of ['right', 'jump']) await f.locator(`[data-k="${k}"]`).dispatchEvent('pointerup', { pointerId: 5 });
  await f.click('#pause'); assert.equal(await f.evaluate(() => window.__game.state), 'paused'); await f.click('#start'); assert.equal(await f.evaluate(() => window.__game.state), 'playing');
  const wide = await f.evaluate(() => [...document.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > innerWidth || r.height < 40); }).length); assert.equal(wide, 0);
  if (mode === 'direct') await page.screenshot({ path: join(root, 'tests', '.out', 'leveled.png') });
  assert.deepEqual(errors, []); await ctx.close();
});
