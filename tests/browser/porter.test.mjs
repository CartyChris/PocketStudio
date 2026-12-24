// The exported single file in a real browser: from disk, and inside a sandboxed frame with no network, as strict hosts show it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { load, root } from '../rom/harness.mjs';
import { buildPlayer } from '../../scripts/build-player.mjs';
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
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
