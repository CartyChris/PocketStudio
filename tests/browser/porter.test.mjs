// The exported single file in a real browser: from disk, and inside a sandboxed frame with no network, as strict hosts show it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { load, root } from '../rom/harness.mjs';
import { buildPlayer } from '../../scripts/build-player.mjs';
const { chromium } = await import('playwright');
const out = root + '/tests/.out/', file = out + 'porter-gba.html'; let browser, html;

before(async () => {
  mkdirSync(out, { recursive: true });
  const { buildRom } = await load('lib/forge/index'), { buildSingleHtml } = await load('lib/porter/single');
  const files = new Map(readdirSync(root + '/templates/make-gba').filter((f) => f !== 'template.json').map((f) => [f, readFileSync(root + '/templates/make-gba/' + f, 'utf8')]));
  const { rom } = await buildRom(files, async (n) => new Uint8Array(readFileSync(root + '/toolchain/dist/' + n)));
  const made = await buildSingleHtml({ title: 'Starter & <Friends>', system: 'gba', rom, romName: 'starter.gba', core: new Uint8Array(readFileSync(root + '/cores/dist/mgba.wasm')), player: readFileSync(await buildPlayer(out + 'player.js'), 'utf8'), licence: readFileSync(root + '/cores/dist/mgba.license.txt', 'utf8') });
  html = made.html; writeFileSync(file, html); console.log('exported', (made.bytes / 1e6).toFixed(2) + ' MB', JSON.stringify(made.parts));
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(() => browser?.close());

async function playThrough(page, frame, errors, name) {
  await frame.waitForFunction(() => window.PocketPlayer?.ready.then(() => true), null, { timeout: 30000 });
  await page.screenshot({ path: out + name + '-start.png' });
  await frame.locator('#pp-play').click();
  const count = () => frame.evaluate(() => window.PocketPlayer.machine.frames), a = await count();
  await page.waitForTimeout(1200); const b = await count();
  assert.ok(b - a > 20, `frames advance (${a} to ${b})`);
  await page.screenshot({ path: out + name + '-play.png' });
  const colours = await frame.evaluate(async () => { const i = new Image(); i.src = window.PocketPlayer.shot(); await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return new Set(new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer)).size; });
  assert.ok(colours > 2, 'the picture has ' + colours + ' colours');
  // Same state, same number of frames, only the button differs.
  const [still, moved] = await frame.evaluate(() => { const p = window.PocketPlayer; p.pause(); p.press(['start'], 4); p.run(60); const s = p.machine.saveState(); p.press([], 40); const x = p.shot(); p.machine.loadState(s); p.press(['right'], 40); return [x, p.shot()]; });
  assert.notEqual(still, moved, 'holding right changes the picture');
  assert.deepEqual(errors, []);
}
const watch = (page) => { const errors = []; page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' && !/GPU stall|swiftshader/i.test(m.text())) errors.push(m.text()); }); page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message)); return errors; };

test('plays from disk on a phone, with touch, menu, filters and saved states', async () => {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, offline: true }), page = await c.newPage(), errors = watch(page);
  await page.goto(pathToFileURL(file).href); await playThrough(page, page.mainFrame(), errors, 'porter-phone');
  await page.evaluate(() => window.PocketPlayer.resume());
  await page.getByRole('button', { name: 'Menu' }).tap(); await page.screenshot({ path: out + 'porter-menu.png' });
  await page.getByRole('button', { name: 'Save state' }).tap(); await page.waitForTimeout(300); assert.match(await page.locator('#pp-toast').textContent(), /State saved/);
  for (const f of ['CRT', 'LCD', 'Smooth']) { await page.getByRole('button', { name: 'Menu' }).tap(); await page.getByRole('button', { name: f, exact: true }).tap(); assert.equal(await page.getByRole('button', { name: f, exact: true }).getAttribute('aria-pressed'), 'true'); await page.getByRole('button', { name: 'Resume' }).tap(); await page.waitForTimeout(150); await page.locator('#pp-stage').screenshot({ path: out + 'porter-' + f + '.png' }); }
  const steps = await page.evaluate(async () => { const m = window.PocketPlayer.machine, load = m.loadState.bind(m), b = document.querySelector('[aria-label^=Rewind]'); let ok = 0; m.loadState = (x) => { const r = load(x); ok += r ? 1 : -100; return r; }; b.dispatchEvent(new PointerEvent('pointerdown')); await new Promise((r) => setTimeout(r, 500)); b.dispatchEvent(new PointerEvent('pointerup')); m.loadState = load; return ok; });
  assert.ok(steps >= 3, 'rewind steps back through ' + steps + ' states');
  const right = await page.locator('#pp-dpad').boundingBox();
  const down = await page.evaluate(({ x, y }) => { const pad = document.getElementById('pp-pad'), fire = (t) => pad.dispatchEvent(new PointerEvent(t, { pointerId: 9, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true })); fire('pointerdown'); const on = [...document.querySelectorAll('#pp-dpad .on')].map((e) => e.dataset.d); fire('pointerup'); return on; }, { x: right.x + right.width - 12, y: right.y + right.height / 2 });
  assert.deepEqual(down, ['right']); assert.deepEqual(errors, []);
  await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(300); await page.screenshot({ path: out + 'porter-landscape.png' }); await c.close();
});

test('slots, shapes, cheats, a clip and moved buttons on a phone', async () => {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, offline: true, acceptDownloads: true }), page = await c.newPage(), errors = watch(page);
  await page.goto(pathToFileURL(file).href); await page.waitForFunction(() => window.PocketPlayer?.ready.then(() => true)); await page.locator('#pp-play').tap(); await page.waitForFunction(() => window.PocketPlayer.machine.frames > 60);
  const menu = page.locator('#pp-menu'), open = () => page.locator('#pp-bar').getByRole('button', { name: 'Menu' }).tap(), said = (re) => page.waitForFunction((t) => new RegExp(t).test(document.getElementById('pp-said').textContent), re.source), fold = (t) => menu.locator('summary', { hasText: t }).tap();
  await open(); await fold('Saved states'); await menu.getByRole('button', { name: 'Save to slot 2' }).tap(); await said(/State saved in slot 2\.$/); assert.match(await menu.locator('.slot').nth(1).innerText(), /Just now/); assert.equal(await menu.locator('.slot img').count(), 1); await page.screenshot({ path: out + 'porter-slots.png' });
  const [saves] = await Promise.all([page.waitForEvent('download'), menu.getByRole('button', { name: 'Export all saves' }).tap()]); assert.equal(saves.suggestedFilename(), 'starter-saves.json');
  await menu.getByRole('button', { name: 'Load slot 2' }).tap(); await said(/loaded from slot 2/);
  for (const shape of ['Square pixels', 'Fill', 'Original']) { await open(); await menu.getByRole('button', { name: shape, exact: true }).tap(); await menu.getByRole('button', { name: 'Resume' }).tap(); await page.waitForTimeout(150); const p = await page.locator('#pp-stage canvas').boundingBox(), s = await page.locator('#pp-stage').boundingBox(); assert.ok(p.x >= -1 && p.x + p.width <= 391 && p.y >= s.y - 1 && p.y + p.height <= s.y + s.height + 1, shape + ' fits'); if (shape === 'Fill') assert.ok(p.height > s.height - 2); else assert.ok(Math.abs(p.width / p.height - 1.5) < 0.02, shape); }
  await open(); await fold('Cheats'); await menu.getByLabel('Code').fill('nonsense'); await menu.getByRole('button', { name: 'Add cheat' }).tap(); await said(/is not a code for this system/); await menu.getByLabel('Name').fill('Marker'); await menu.getByLabel('Code').fill('0203FF00:5A'); await menu.getByRole('button', { name: 'Add cheat' }).tap(); await said(/Marker added and switched on/); await page.screenshot({ path: out + 'porter-cheats.png' });
  await menu.getByRole('button', { name: 'Resume' }).tap(); await page.waitForFunction(() => window.PocketPlayer.machine.read(0x0203ff00, 1)[0] === 0x5a);
  await open(); const [clip] = await Promise.all([page.waitForEvent('download'), (async () => { await menu.getByRole('button', { name: 'Record a clip' }).tap(); await page.waitForFunction(() => /0:02/.test(document.querySelector('#pp-bar .rec').textContent)); await page.locator('#pp-bar .rec').tap(); })()]); assert.match(clip.suggestedFilename(), /^starter\.(mp4|webm)$/); assert.ok(readFileSync(await clip.path()).length > 2000, 'the clip has something in it');
  await open(); await fold('Touch buttons'); await menu.getByRole('button', { name: 'Move the buttons' }).tap(); const d = await page.locator('#pp-dpad').boundingBox();
  await page.locator('#pp-dpad').focus(); for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowUp'); const u = await page.locator('#pp-dpad').boundingBox(), a = await page.locator('#pp-pad').boundingBox(); assert.ok(u.y < d.y && u.y >= a.y - 1, 'moves up and stops at the edge of its area'); await page.screenshot({ path: out + 'porter-move.png' });
  await page.getByRole('button', { name: 'Reset button places' }).tap(); await page.getByRole('button', { name: 'Done' }).tap(); await page.waitForFunction(() => window.PocketPlayer.running); assert.ok(Math.abs((await page.locator('#pp-dpad').boundingBox()).y - d.y) < 1); assert.deepEqual(errors, []); await c.close();
});

test('menu and touch buttons fit every phone, at every button size', async () => {
  for (const [width, height] of [[320, 568], [360, 740], [390, 844], [430, 932], [667, 375], [844, 390]]) {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, offline: true }), page = await c.newPage(); await page.goto(pathToFileURL(file).href); await page.waitForFunction(() => window.PocketPlayer?.ready.then(() => true)); await page.locator('#pp-play').tap(); await page.waitForFunction(() => window.PocketPlayer.running);
    for (const size of ['70', '100', '130']) {
      await page.locator('#pp-bar').getByRole('button', { name: 'Menu' }).tap(); await page.evaluate(() => document.querySelectorAll('#pp-menu details').forEach((d) => { d.open = true; }));
      const wide = await page.evaluate(() => { const m = document.getElementById('pp-menu'), r = m.getBoundingClientRect(); return { cut: m.scrollWidth > m.clientWidth + 1 || r.left < 0 || r.right > innerWidth + 1, small: [...m.querySelectorAll('button,summary,textarea,input:not([hidden])')].filter((b) => b.getClientRects().length && b.getBoundingClientRect().height < 43.5).map((b) => b.textContent || b.type) }; }); assert.deepEqual(wide, { cut: false, small: [] }, width + ' px menu');
      await page.locator('#pp-menu').getByLabel('Size', { exact: true }).fill(size); await page.locator('#pp-menu').getByRole('button', { name: 'Resume' }).tap(); await page.waitForTimeout(120);
      const bad = await page.evaluate(() => { const box = (e) => e.getBoundingClientRect(), hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1, d = box(document.getElementById('pp-dpad')), f = [...document.querySelectorAll('#pp-face button')].map(box), p = box(document.querySelector('#pp-stage canvas')), out = []; if (f.some((x) => hit(x, d))) out.push('buttons over the direction pad'); if (innerHeight > innerWidth && [d, ...f].some((x) => hit(x, p))) out.push('over the picture'); if ([d, ...f].some((x) => x.left < 0 || x.right > innerWidth || x.bottom > innerHeight)) out.push('off the screen'); return out; }); assert.deepEqual(bad, [], width + ' x ' + height + ' at ' + size + ' %');
    } await c.close();
  }
});

test('the player stays small', () => { const n = readFileSync(out + 'player.js').length; console.log('player.js', (n / 1024).toFixed(1) + ' KB'); assert.ok(n < 32337 + 40 * 1024, n + ' bytes'); });

test('plays inside a sandboxed frame with the network blocked', async () => {
  const server = createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><body style="margin:0"><iframe id="f" sandbox="allow-scripts" style="border:0;width:100vw;height:100vh"></iframe>'); });
  await new Promise((r) => server.listen(0, r));
  try {
    const c = await browser.newContext({ viewport: { width: 1000, height: 700 } }), page = await c.newPage(), errors = watch(page), asked = [];
    await page.goto('http://localhost:' + server.address().port); await page.route('**/*', (r) => { asked.push(r.request().url()); return r.abort(); });
    await page.evaluate((h) => { document.getElementById('f').srcdoc = h; }, html); await page.waitForTimeout(300);
    const frame = page.frames().find((f) => f !== page.mainFrame());
    await playThrough(page, frame, errors, 'porter-frame');
    assert.equal(await frame.evaluate(() => { try { return typeof localStorage; } catch { return 'refused'; } }), 'refused'); assert.deepEqual(asked.filter((u) => /^https?:/.test(u)), []); await c.close();
  } finally { server.close(); }
});
