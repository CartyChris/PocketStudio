// The newer templates against `next start` (run `npm run build` first), on a phone and a laptop: each one is started from
// its card, runs in the sandboxed preview without an error, and does the main thing a person would do with it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onFail } from '../onfail.mjs';
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), out = join(root, 'tests', '.out');
const PORT = 3269, URL0 = 'http://localhost:' + PORT;
let server, browser;
before(async () => {
  mkdirSync(out, { recursive: true });
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
onFail(() => browser, 'templates-new');
after(async () => { await browser?.close(); server?.kill(); });
const SIZES = [['phone', { width: 390, height: 844 }], ['laptop', { width: 1366, height: 768 }]];

/** Starts a template from its card and waits until `ready` is in the preview. */
async function open(name, viewport, ready) {
  const phone = viewport.width < 600, ctx = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, acceptDownloads: true });
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', '{"aiAgent":false}'); } catch { /* a sandboxed preview frame */ } });
  const page = await ctx.newPage(), errors = [], outside = []; page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== URL0 && u.hostname !== 'pocketforge.invalid') outside.push(r.url()); });
  await page.goto(URL0); await page.waitForSelector('.forge-label'); await page.click('.tpl:has-text("' + name + '")');
  const f = page.frameLocator('.pane-preview iframe.frame'); await f.locator(ready).first().waitFor({ timeout: 30000 });
  if (/slides|text/.test(ready)) await until('the script of the page', () => f.locator('body').evaluate(() => !!window.__game));      // its text box is there before that
  return { page, f, errors, outside, ctx, phone, game: (key) => f.locator('body').evaluate((_, k) => window.__game[k], key) };
}
const until = async (what, fn, ms = 30000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } assert.fail(what + ' did not happen, last seen: ' + v); };
/** Nothing is cut off, buttons are big enough for a finger, and no error was logged. */
async function tidy(s, name) {
  await s.page.screenshot({ path: join(out, 'tpl-' + name + '-' + (s.phone ? 'phone' : 'laptop') + '.png') });
  const r = await s.f.locator('body').evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('button, select')].filter((b) => b.offsetParent && !b.closest('[inert]')).map((b) => [b.textContent.trim().slice(0, 20) || b.id, b.getBoundingClientRect()]).filter(([, b]) => b.height > 0 && b.height < 39.5).map(([t, b]) => t + ' ' + b.height), out: [...document.querySelectorAll('button')].filter((b) => b.offsetParent && !b.closest('[inert]')).map((b) => [b.textContent.trim().slice(0, 20) || b.id, b.getBoundingClientRect()]).filter(([, b]) => b.width && (b.left < -1 || b.right > innerWidth + 1)).map(([t]) => t) }));
  assert.ok(r.wide <= 1, name + ' scrolls sideways by ' + r.wide); assert.deepEqual(r.out, [], name + ': buttons cut off at the side'); if (s.phone) assert.deepEqual(r.small, [], name + ': buttons too small for a finger');
}
async function done(s) {
  assert.deepEqual(s.errors, []); assert.deepEqual((await s.page.evaluate(() => window.PocketStudio.logs())).filter((l) => /^error/.test(l)), []); assert.deepEqual(s.outside, [], 'nothing from outside'); await s.ctx.close();
}

for (const [size, viewport] of SIZES) {
  test('Deep Below on a ' + size, { timeout: 120000 }, async () => {
    const s = await open('Deep Below', viewport, '#choices button'), { f, page, game } = s; await tidy(s, 'roguelike-title');
    await f.locator('#seed').fill('test 1'); await f.getByRole('button', { name: 'New dungeon', exact: true }).click(); assert.equal(await game('playing'), true); assert.equal(await game('seed'), 'test 1');
    await f.locator('#wait').click(); assert.equal(await game('turn'), 1); const was = await game('hero');
    for (const k of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'd', 'w']) await f.locator('#c').press(k); assert.ok((await game('turn')) >= 3); await tidy(s, 'roguelike');
    if (s.phone) { const b = await f.locator('#c').boundingBox(), t = await game('turn'); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await until('a tap on yourself waits', async () => (await game('turn')) > t || !(await game('playing'))); }
    assert.ok(was.hp > 0); const turn = await game('turn');
    await page.click('.pane-preview .run'); await f.getByRole('button', { name: /^Go on, floor 1/ }).click(); assert.equal(await game('turn'), turn, 'the run goes on where it was'); await done(s);
  });

  test('Where It Goes on a ' + size, { timeout: 120000 }, async () => {
    const s = await open('Where It Goes', viewport, '#add'), { f, page } = s;
    const add = async (amount, note, kind) => { await f.locator('#add').click(); if (kind) await f.locator('#kindIn').click(); await f.locator('#amount').fill(amount); await f.locator('#text').fill(note); await tidy(s, 'budget-form'); await f.locator('#ok').click(); await f.locator('#sheet').waitFor({ state: 'hidden' }); };
    await add('12,50', 'Pizza, large'); await add('100', 'Sold "old" bike', true); await f.locator('#list', { hasText: 'Pizza, large' }).waitFor(); assert.match(await f.locator('#sumOut').innerText(), /12\.50/); assert.match(await f.locator('#sumLeft').innerText(), /87\.50/); assert.match(await f.locator('#cats').innerText(), /Eating out/);
    await tidy(s, 'budget'); await f.locator('#search').fill('bike'); assert.equal(await f.locator('#list li').count(), 1); await f.locator('#search').fill('');
    const [file] = await Promise.all([page.waitForEvent('download'), f.locator('#save').click()]), path = join(out, 'budget-' + size + '.csv'); await file.saveAs(path); assert.match(readFileSync(path, 'utf8'), /,-12\.50,Eating out,"Pizza, large"\r\n/);
    await f.locator('#list button', { hasText: 'Pizza' }).click(); await f.locator('#del').click(); await f.locator('#list li').nth(1).waitFor({ state: 'detached' }); await f.locator('#file').setInputFiles(path); await f.locator('#noteText', { hasText: '1 added, 1 were already here.' }).waitFor(); assert.equal(await f.locator('#list li').count(), 2);
    await f.locator('#theme').selectOption('dark'); assert.equal(await f.locator('html').getAttribute('data-theme'), 'dark'); await done(s);
  });

  test('Night Circuit on a ' + size, { timeout: 120000 }, async () => {
    const s = await open('Night Circuit', viewport, '#go'), { f, game } = s; await tidy(s, 'racer-title'); await f.locator('#cars button', { hasText: 'Wisp' }).click(); assert.equal(await f.locator('#cars button', { hasText: 'Wisp' }).getAttribute('aria-pressed'), 'true');
    await f.locator('#go').click(); await until('the start', async () => (await game('state')) === 'race'); await until('speed', async () => (await game('speed')) > 4000); await tidy(s, 'racer');
    assert.equal(await f.locator('[data-hold="left"]').isVisible(), s.phone, 'steering buttons are there for fingers only');
    const ink = await f.locator('#c').evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, seen = new Set(); for (let i = 0; i < d.length; i += 4004) seen.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4)); return seen.size; }); assert.ok(ink > 15, 'the road is drawn');
    await f.locator('#pause').click(); assert.equal(await game('state'), 'paused'); const z = await game('z'); await f.locator('#title', { hasText: 'Paused' }).waitFor(); assert.equal(await game('z'), z); await f.locator('#go').click(); await until('driving on', async () => (await game('z')) > z); await done(s);
  });

  test('Hold the Hill on a ' + size, { timeout: 150000 }, async () => {
    const s = await open('Hold the Hill', viewport, '#shop button'), { f, game } = s, pick = async (x, y) => { const p = await f.locator('body').evaluate((_, [a, b]) => window.__game.square(a, b), [x, y]); await f.locator('#c').click({ position: p }); };
    await pick(3, 1); await f.locator('[data-kind="sling"]').click(); assert.equal(await game('towers'), 0, 'not on the path');
    for (const [x, y] of [[3, 2], [4, 2], [5, 2]]) { await pick(x, y); await f.locator('[data-kind="sling"]').click(); } assert.equal(await game('towers'), 3); assert.equal(await game('gold'), 10); await f.locator('#sell').waitFor(); await tidy(s, 'towers-shop');
    await f.locator('#go').click(); await f.locator('#speed').click(); await f.locator('#speed').click(); await until('a monster beaten', async () => (await game('kills')) > 0, 60000); await tidy(s, 'towers'); await until('the wave beaten', async () => (await game('phase')) === 'build', 60000); assert.equal(await game('lives'), 15); assert.ok((await game('gold')) > 60); await done(s);
  });

  test('Pocket Synth on a ' + size, { timeout: 120000 }, async () => {
    const s = await open('Pocket Synth', viewport, '#keys .key'), { f, page, game } = s; await f.locator('#play').click(); await until('the beat', async () => (await game('step')) > 1); assert.equal(await game('context'), 'running'); await tidy(s, 'synth'); await f.locator('#play').click(); assert.equal(await game('playing'), false);
    const kick = f.locator('[data-lane="kick"]').nth(1); await kick.click(); assert.equal(await kick.getAttribute('aria-label'), 'Kick 2, loud'); assert.equal((await f.locator('body').evaluate(() => window.__game.pattern())).kick[1], 2);
    await f.locator('#write').click(); await f.locator('[data-note="52"]').click(); await until('the note written', async () => (await f.locator('body').evaluate(() => window.__game.pattern())).tune[0] === 52); assert.equal(await game('held'), 0, 'the key is let go');
    const knob = f.locator('[data-knob="tone"]'), v = +(await knob.getAttribute('aria-valuenow')); await knob.press('ArrowUp'); assert.equal(+(await knob.getAttribute('aria-valuenow')), v + 4);
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), f.locator('#loop').click()]), path = join(out, 'loop-' + size + '.wav'); await file.saveAs(path); const wav = readFileSync(path); assert.equal(wav.toString('latin1', 0, 4), 'RIFF'); let loud = 0; for (let i = 44; i + 1 < wav.length; i += 2) loud = Math.max(loud, Math.abs(wav.readInt16LE(i))); assert.ok(loud > 3000, 'the file has sound in it: ' + loud); await done(s);
  });

  test('Slides from text on a ' + size, { timeout: 120000 }, async () => {
    const s = await open('Slides from text', viewport, '#text'), { f, page, game } = s; assert.equal(await game('slides'), 6); await tidy(s, 'slides');
    await f.locator('#text').fill('# My talk\nfor friends\nNote: breathe\n---\n## Why\n\n+ first\n+ second\n---\n# End'); await until('three slides', async () => (await game('slides')) === 3); await f.locator('#theme').selectOption('night');
    if (s.phone) { await f.locator('#tabSlides').click(); await f.locator('#list li').nth(2).waitFor(); await tidy(s, 'slides-list'); await f.locator('#list button').first().click(); } else await f.locator('#text').press('Control+Home');
    await f.locator('#show').click(); assert.equal(await game('page'), 0); await f.locator('#notesButton').click(); assert.equal(await f.locator('#noteText').innerText(), 'breathe'); await tidy(s, 'slides-stage');
    for (let i = 0; i < 3; i++) await f.locator('#next').click(); assert.equal(await f.locator('#where').innerText(), '2 / 3', 'the two points come first'); await f.locator('#next').press('ArrowRight'); assert.equal(await f.locator('#where').innerText(), '3 / 3'); await f.locator('#close').click(); await f.locator('#stage').waitFor({ state: 'hidden' });
    const [file] = await Promise.all([page.waitForEvent('download'), f.locator('#save').click()]); assert.equal(file.suggestedFilename(), 'my-talk.html'); const path = join(out, 'talk-' + size + '.html'); await file.saveAs(path);
    const alone = await s.ctx.newPage(), wrong = []; alone.on('pageerror', (e) => wrong.push(e.message)); await alone.goto('file://' + path); assert.equal(await alone.locator('.frame:visible').count(), 1); await alone.keyboard.press('End'); await alone.locator('.frame:visible h1', { hasText: 'End' }).waitFor(); assert.deepEqual(wrong, []); await alone.close(); await done(s);
  });
}

test('the React template starts without asking anyone else for anything', { timeout: 90000 }, async () => {
  const s = await open('React + TypeScript', SIZES[0][1], '#root .list li'); const row = s.f.locator('#root .list li').first(); await row.locator('button').first().click(); await s.f.locator('text=1 of 2 done today').waitFor(); await done(s);
});
