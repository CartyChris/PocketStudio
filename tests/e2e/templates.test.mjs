// The two arcade templates (Neon Breakout, Tiny Platformer) really play: no console errors, Start works, input changes
// the game, pause freezes it, and everything still works inside a sandboxed cross-origin iframe (how the studio previews
// projects: sandbox="allow-scripts", so localStorage is blocked). The platformer is finished end to end by its autopilot,
// which proves all three levels are completable. Screenshots go to tests/.out/.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
let games, host, browser;
const listen = (srv, port) => new Promise((r) => srv.listen(port, r));
before(async () => {
  games = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); const f = join(root, 'templates', u.pathname.replace(/\.\./g, ''));
    try { res.writeHead(200, { 'content-type': (TYPES[extname(f)] || 'text/plain') + '; charset=utf-8' }); res.end(await readFile(f.endsWith('/') ? f + 'index.html' : f)); } catch { res.writeHead(404); res.end(); }
  });
  host = createServer((req, res) => {   // a different origin that embeds the game the way the studio does
    const name = new URL(req.url, 'http://x').searchParams.get('g');
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><body style="margin:0"><iframe id="f" sandbox="allow-scripts" style="border:0;width:390px;height:780px" src="http://localhost:3251/${name}/index.html"></iframe>`);
  });
  await listen(games, 3251); await listen(host, 3252);
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); games?.close(); host?.close(); });

async function open(name, mode) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  let f;
  if (mode === 'direct') { await page.goto(`http://localhost:3251/${name}/index.html`); f = page; }
  else { await page.goto(`http://localhost:3252/?g=${name}`); f = page.frameLocator('#f'); await page.waitForSelector('#f'); f = page.frames().find((x) => x !== page.mainFrame()); await f.waitForSelector('#start'); }
  return { page, f, ctx, errors };
}
const game = (f, key) => f.evaluate((k) => window.__game[k], key);

for (const mode of ['direct', 'sandboxed iframe']) {
  test(`Neon Breakout starts, follows input and scores (${mode})`, { timeout: 60000 }, async () => {
    const { page, f, ctx, errors } = await open('breakout', mode);
    assert.equal(await game(f, 'state'), 'title');
    await f.click('#start');
    assert.notEqual(await game(f, 'state'), 'title');
    await page.screenshot({ path: join(root, 'tests', '.out', `breakout-${mode.replace(' ', '-')}.png`) });
    const canvas = f.locator('#c'); const box = await canvas.boundingBox();
    const fr = mode === 'direct' ? { x: 0, y: 0 } : await page.locator('#f').boundingBox();
    const W = await game(f, 'width');
    await page.mouse.move(fr.x + box.x + box.width / 2, fr.y + box.y + box.height * 0.9); await page.mouse.down(); await page.mouse.up();   // tap launches the ball
    const t0 = Date.now(); let score = 0;
    while (Date.now() - t0 < 25000 && score === 0) {   // keep the paddle under the ball, like a player dragging
      const bx = await game(f, 'ballX');
      if (bx !== null) await page.mouse.move(fr.x + box.x + (bx / W) * box.width, fr.y + box.y + box.height * 0.9);
      await page.waitForTimeout(16); score = await game(f, 'score');
    }
    assert.ok(score > 0, 'no brick was hit in 25s');
    assert.ok(['playing', 'serve', 'paused'].includes(await game(f, 'state')));
    const ink = await f.evaluate(() => { const c = document.getElementById('c'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 40) if (d[i] + d[i + 1] + d[i + 2] > 120) n++; return n; });
    assert.ok(ink > 200, 'canvas looks blank');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test(`Tiny Platformer runs, pauses, takes touch input, and the autopilot beats all 3 levels (${mode})`, { timeout: 150000 }, async () => {
    const { page, f, ctx, errors } = await open('platformer', mode);
    assert.equal(await game(f, 'state'), 'title');
    await f.click('#start');
    assert.equal(await game(f, 'state'), 'playing');
    await page.screenshot({ path: join(root, 'tests', '.out', `platformer-${mode.replace(' ', '-')}.png`) });
    // touch: hold the right button, the player moves; release, it stops
    const x0 = await game(f, 'x');
    const rb = await f.locator('[data-k=right]').boundingBox(); const fr = mode === 'direct' ? { x: 0, y: 0 } : await page.locator('#f').boundingBox();
    const cdp = await ctx.newCDPSession(page);
    const pt = [{ x: fr.x + rb.x + rb.width / 2, y: fr.y + rb.y + rb.height / 2, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
    await page.waitForTimeout(700);
    const x1 = await game(f, 'x');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert.ok(x1 > x0 + 20, `touch right moved ${x1 - x0}px`);
    // pause freezes the world
    await f.click('#pause'); assert.equal(await game(f, 'state'), 'paused');
    const xp = await game(f, 'x'); await page.waitForTimeout(400); assert.equal(await game(f, 'x'), xp);
    await f.click('#start'); assert.equal(await game(f, 'state'), 'playing');
    // autopilot: finish all three levels (proves each is completable)
    await f.evaluate(() => window.__game.autoplay(true));
    const t0 = Date.now(); let cleared = 0, st = 'playing';
    while (Date.now() - t0 < 120000 && st !== 'won') {
      st = await game(f, 'state');
      if (st === 'clear') { cleared++; await f.click('#start'); }
      await page.waitForTimeout(100);
    }
    assert.equal(st, 'won', `autopilot reached level ${await game(f, 'level')} (state ${st}) in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    assert.equal(cleared, 2);
    await page.screenshot({ path: join(root, 'tests', '.out', `platformer-won-${mode.replace(' ', '-')}.png`) });
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}
