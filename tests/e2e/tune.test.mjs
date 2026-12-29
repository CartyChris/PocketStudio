// Tune Lab against `next start` (run `npm run build` first): a phone draws, plays and undoes; a laptop writes in the grid,
// saves, reopens from the file list and exports; MIDI in; a console game gets its player; nothing is cut off at any width.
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
const PORT = 3265, URL0 = 'http://localhost:' + PORT;
let axe = null;
try { axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { try { axe = readFileSync(process.env.AXE_PATH || '', 'utf8'); } catch { axe = null; } }
let server, browser;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
});
after(async () => { await browser?.close(); server?.kill(); });
onFail(() => browser, 'tune');
async function open(viewport) {
  const touch = viewport.width < 600, ctx = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch });
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', '{"aiAgent":false}'); } catch { /* a sandboxed preview frame */ } });
  const page = await ctx.newPage(); page.errors = []; page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(URL0); await page.waitForSelector('.forge-label');
  return page;
}
const lab = async (page) => { await page.click('.make-card:has-text("Tune Lab")'); await page.waitForSelector('.tl-canvas'); };
const btn = (page, name) => page.locator('.tl').getByRole('button', { name, exact: true });
/** Seg controls are radios. */
const seg = (page, name) => page.locator('.tl').getByRole('radio', { name, exact: true });
const notes = async (page) => Number(/(\d+) notes/.exec(await page.locator('.tl-canvas').getAttribute('aria-label'))[1]);
const hasNotes = (page, n) => page.waitForFunction((k) => document.querySelector('.tl-canvas')?.getAttribute('aria-label')?.includes('roll, ' + k + ' notes'), n);
/** Anything wider than the window, apart from strips that scroll on their own. */
const cutOff = (page) => page.evaluate(() => {
  const out = [], own = '.tl-order *, pre, pre *, .tl-say';
  for (const el of document.querySelectorAll('.sheet, .sheet *')) { if (el.matches(own)) continue; const r = el.getBoundingClientRect(); if (r.width && (r.right > innerWidth + 1 || r.left < -1)) out.push((el.className?.baseVal ?? el.className) + ' ' + Math.round(r.left) + '-' + Math.round(r.right)); }
  const b = document.querySelector('.sheet-body'); if (b.scrollWidth > b.clientWidth + 1) out.push('the sheet scrolls sideways by ' + (b.scrollWidth - b.clientWidth));
  return out;
});
const files = (page) => page.evaluate(() => window.PocketStudio.files());

test('phone: tap a note, drag it longer, undo, get a tune and hear it, no accessibility violations', { timeout: 120000 }, async () => {
  const page = await open({ width: 390, height: 844 });
  await lab(page); assert.equal(await notes(page), 0);
  const box = await page.locator('.tl-canvas').boundingBox(), cell = (box.width - 44) / 8;
  await page.touchscreen.tap(box.x + 44 + cell * 1.5, box.y + 120); await hasNotes(page, 1);
  await page.mouse.move(box.x + 44 + cell * 4.5, box.y + 150); await page.mouse.down(); await page.mouse.move(box.x + 44 + cell * 6.5, box.y + 150, { steps: 6 }); await page.mouse.up(); await hasNotes(page, 2);
  await btn(page, 'Undo').tap(); await hasNotes(page, 1);
  await btn(page, 'Redo').tap(); await hasNotes(page, 2);
  await btn(page, 'Spooky').tap(); await btn(page, 'Give me a start').tap();
  await btn(page, 'Stop').waitFor(); await page.waitForFunction(() => document.querySelector('.tl-part.now'));                    // the playhead really moves
  assert.ok(await notes(page) >= 4);
  await btn(page, 'Stop').tap(); await btn(page, 'Play').waitFor();
  if (axe) {
    await page.evaluate(axe);
    for (const p of ['Make', 'Sound', 'Parts', 'Files']) {
      await seg(page, p).tap(); await page.locator('.tl-panel').waitFor();
      const v = await page.evaluate(async () => (await window.axe.run(document.querySelector('.sheet'))).violations.map((x) => x.id + ': ' + x.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(', '))); assert.deepEqual(v, [], p);
    }
  }
  assert.deepEqual(page.errors, []); await page.context().close();
});

test('nothing is cut off from 320 to 1920 pixels, and touch targets are big enough', { timeout: 180000 }, async () => {
  for (const [width, height] of [[320, 640], [390, 844], [430, 932], [768, 1024], [1366, 768], [1920, 1080]]) {
    const page = await open({ width, height }); await lab(page); await btn(page, 'Give me a start').click(); await btn(page, 'Stop').click();
    for (const p of ['Make', 'Sound', 'Parts', 'Files']) { await seg(page, p).click(); assert.deepEqual(await cutOff(page), [], width + ' ' + p); }
    await seg(page, 'Chord').click(); assert.deepEqual(await cutOff(page), [], width + ' chord tool');
    await btn(page, 'Drums').click(); await page.waitForSelector('.tl-pad'); assert.deepEqual(await cutOff(page), [], width + ' drums');
    await seg(page, 'Grid').click(); await page.waitForSelector('.tl-grid'); assert.deepEqual(await cutOff(page), [], width + ' grid');
    if (width < 600) { const small = await page.evaluate(() => [...document.querySelectorAll('.tl button')].filter((b) => { const r = b.getBoundingClientRect(); return r.height && r.height < 39.5; }).map((b) => b.className + ' ' + b.textContent)); assert.deepEqual(small, [], width + ' small targets'); }
    await page.context().close();
  }
});

test('laptop: grid entry with the keyboard, save, close, reopen from the file list, export a player that starts', { timeout: 120000 }, async () => {
  const page = await open({ width: 1366, height: 768 });
  await page.click('.tpl:has-text("Blank page")'); await page.waitForSelector('.brand-name:has-text("Blank page")');
  await page.click('.nav-btn:has-text("Projects")'); await lab(page);
  await seg(page, 'Grid').click(); await page.locator('.tl-cell[data-at="0:0"]').click();
  for (const k of ['z', 'c', 'b']) await page.keyboard.press(k);                                                              // C, E, G, two steps each
  await page.waitForSelector('.tl-cell[data-at="4:0"].note');
  assert.deepEqual(await page.locator('.tl-cell.note').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))), ['Lead, step 1, C4', 'Lead, step 3, E4', 'Lead, step 5, G4']);
  await page.keyboard.press('ArrowUp'); await page.waitForSelector('.tl-cell.cur[data-at="5:0"]');
  await page.keyboard.press('Control+z'); await page.waitForFunction(() => document.querySelectorAll('.tl-cell.note').length === 2); await page.keyboard.press('Control+Shift+z'); await page.waitForFunction(() => document.querySelectorAll('.tl-cell.note').length === 3);
  await seg(page, 'Files').click(); await page.fill('.tl-title input', 'Kitchen waltz'); await btn(page, 'Save to project').click();
  await page.waitForFunction(() => window.PocketStudio.files().includes('music/kitchen-waltz.tune.json'));
  await btn(page, 'Player to project').click(); await page.waitForFunction(() => window.PocketStudio.files().includes('music/kitchen-waltz.js'));
  assert.match(await page.locator('.tl-how pre').innerText(), /tune_kitchen_waltz\.start\(\)/);
  // The exported file on a page of its own.
  const js = await page.evaluate(() => window.PocketStudio.file('music/kitchen-waltz.js')), other = await page.context().newPage(); await other.setContent('<button>Play</button>'); await other.addScriptTag({ content: js });
  await other.evaluate(() => { document.querySelector('button').onclick = () => window.tune_kitchen_waltz.start({ volume: 0.2 }); }); await other.click('button'); assert.equal(await other.evaluate(() => window.tune_kitchen_waltz.playing), true); await other.evaluate(() => window.tune_kitchen_waltz.stop()); assert.equal(await other.evaluate(() => window.tune_kitchen_waltz.playing), false); await other.close();
  // A new tune, then the saved one again by tapping its file.
  await btn(page, 'New tune').click(); await page.keyboard.press('Escape'); await page.waitForSelector('.tl', { state: 'detached' });
  await page.click('.nav-btn:has-text("Code")'); await page.click('[aria-label="Files (Ctrl+P)"]'); await page.click('.tree-name:has-text("kitchen-waltz.tune.json")');
  await page.waitForSelector('.tl-canvas'); await hasNotes(page, 3); await seg(page, 'Files').click(); assert.equal(await page.inputValue('.tl-title input'), 'Kitchen waltz');
  assert.deepEqual(page.errors, []); await page.context().close();
});

test('laptop: the tune being made survives a reload; a MIDI file opens; WAV and MIDI download', { timeout: 120000 }, async () => {
  const page = await open({ width: 1366, height: 768 }); await lab(page);
  await page.locator('.tl-canvas').focus(); await page.keyboard.press('Enter'); await hasNotes(page, 1);
  await page.keyboard.press('Escape'); await page.waitForSelector('.tl', { state: 'detached' }); await page.reload(); await page.waitForSelector('.forge-label'); await lab(page); await hasNotes(page, 1);
  await seg(page, 'Files').click();
  const track = [0, 0x90, 60, 100, 96, 0x80, 60, 0, 0, 0x90, 64, 100, 96, 0x80, 64, 0, 0, 0xff, 0x2f, 0], midi = Buffer.from([...Buffer.from('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, ...Buffer.from('MTrk'), 0, 0, 0, track.length, ...track]);
  await page.setInputFiles('.tl input[type=file]', { name: 'two.mid', mimeType: 'audio/midi', buffer: midi }); await hasNotes(page, 2);
  await page.setInputFiles('.tl input[type=file]', { name: 'no.mid', mimeType: 'audio/midi', buffer: Buffer.from('not music') }); await page.waitForSelector('.toast.bad:has-text("not a MIDI file")'); assert.equal(await notes(page), 2);
  for (const [name, ext] of [['WAV', '.wav'], ['MIDI file', '.mid'], ['Tune file', '.tune.json']]) { const [d] = await Promise.all([page.waitForEvent('download'), btn(page, name).click()]); assert.ok(d.suggestedFilename().endsWith(ext), d.suggestedFilename()); }
  assert.deepEqual(page.errors, []); await page.context().close();
});

test('laptop: an NES game gets the tune as source, with how to call it and what is lost', { timeout: 120000 }, async () => {
  const page = await open({ width: 1366, height: 768 });
  await page.locator('.tpl', { hasText: 'New NES game' }).first().click(); await page.waitForFunction(() => window.PocketStudio.files().includes('rom.json'));
  await page.click('.nav-btn:has-text("Projects")'); await lab(page); await btn(page, 'Battle').click(); await btn(page, 'Give me a start').click(); await btn(page, 'Stop').click();
  await seg(page, 'Files').click(); await btn(page, 'Add to this NES game').click();
  await page.locator('.tl-how li', { hasText: 'jsr song_init' }).waitFor(); assert.match(await page.locator('.tl-how').innerText(), /same loudness/);
  assert.ok((await files(page)).some((f) => /^music\/.*\.asm$/.test(f))); assert.deepEqual(page.errors, []); await page.context().close();
});
