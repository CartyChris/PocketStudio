// The preview's tools against `next start` (run `npm run build` first), on a phone and a laptop: console filters, search
// and expandable values, the network list, screen sizes, live stylesheets, performance, pictures, clips, endless loops.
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
const PORT = 3262, URL0 = 'http://localhost:' + PORT;
let axe = null;
try { axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { try { axe = readFileSync(process.env.AXE_PATH || '', 'utf8'); } catch { axe = null; } }
let server, browser;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });
onFail(() => browser, 'preview-tools');
const PHONE = { width: 390, height: 844 }, LAPTOP = { width: 1366, height: 768 };
async function open(viewport, prefs = {}) {
  const phone = viewport.width < 600, ctx = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, acceptDownloads: true });
  await ctx.addInitScript((p) => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', JSON.stringify({ aiAgent: false, ...p })); } catch { /* a sandboxed preview frame */ } }, prefs);
  const page = await ctx.newPage(); await page.goto(URL0); await page.waitForSelector('.forge-label'); return page;
}
/** Asks the page again and again: a promise is true to waitForFunction before it has an answer. */
const until = async (page, ask) => { for (let i = 0; i < 80; i++) { if (await page.evaluate(ask)) return; await page.waitForTimeout(250); } assert.fail('nothing was stored in 20 seconds'); };
const frame = (page) => page.frameLocator('.pane-preview iframe.frame');
/** Starts a project whose page is `html`, shows the preview and waits for `ready` inside it. */
async function show(page, html, ready) {
  await page.click('.tpl:has-text("Blank page")'); await page.waitForSelector('.brand-name:has-text("Blank page")');
  assert.equal(await page.evaluate((h) => window.PocketStudio.setFile('index.html', h), html), true, 'the project is open');
  await page.locator('.nav-btn:visible', { hasText: 'Preview' }).first().click();
  await page.click('.pane-preview .run'); await frame(page).locator(ready).waitFor({ timeout: 15000 });
}
const menu = async (page, item) => { await page.click('[aria-label="Preview options"]'); await page.getByRole('menuitem', { name: item, exact: true }).click(); };
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const inside = async (page, sel) => { const b = await page.locator(sel).first().boundingBox(), v = page.viewportSize(); assert.ok(b && b.x >= -1 && b.x + b.width <= v.width + 1 && b.y + b.height <= v.height + 1, sel + ' is on the screen: ' + JSON.stringify(b)); return b; };

const TALK = `<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body><h1 id="up">up</h1><script>
console.log('plain words');
console.log({ hero: { name: 'Mo', items: ['key', 'map'] } });
for (let i = 0; i < 4; i++) console.warn('low on time');
console.group('Level'); console.log('inside the group'); console.groupEnd();
console.error(new Error('no more lives'));
fetch('data/missing.json').catch(() => {});
fetch('index.html');
</script></body></html>`;

for (const [name, viewport] of [['phone', PHONE], ['laptop', LAPTOP]]) test('console and network on a ' + name, { timeout: 90000 }, async () => {
  const page = await open(viewport); await show(page, TALK, '#up');
  await page.click('.ibtn[aria-label="Console"]');
  const con = page.locator('.console'), row = (t) => con.locator('.log', { hasText: t });
  await row('no more lives').first().waitFor();
  assert.equal(await row('low on time').locator('.log-n').textContent().then((t) => t.replace(/\D/g, '')), '4', 'repeated lines are joined');
  assert.match(await row('plain words').locator('.loc').textContent(), /^index\.html:2$/);
  await row('hero').locator('.cv-btn').first().click(); await con.locator('.cv-kids .cv-btn', { hasText: 'hero' }).click(); await con.locator('.cv-kids', { hasText: 'Mo' }).first().waitFor();
  await con.locator('.is-group .cv-btn').click(); await row('inside the group').waitFor({ state: 'detached' });
  await con.getByRole('button', { name: /^Errors/ }).click(); await row('plain words').waitFor({ state: 'detached' }); assert.ok(await row('no more lives').count());
  await con.getByRole('button', { name: 'All', exact: true }).click(); await page.fill('.cv-find', 'inside the'); await row('plain words').waitFor({ state: 'detached' }); assert.equal(await con.locator('.log').count(), 1, 'a search looks inside closed groups');
  await page.fill('.cv-find', 'zzzz'); await page.click('text=Show everything'); await row('plain words').waitFor();
  await inside(page, '.console .repl'); assert.ok((await sideways(page)) <= 0, 'nothing scrolls sideways');
  await page.fill('.repl input', 'Promise.resolve(6 * 7)'); await page.keyboard.press('Enter'); await con.locator('.log.result', { hasText: '42' }).waitFor();
  if (viewport === PHONE) for (const s of ['.cv-tabs button', '.cv-filter', '.cv-act', '.cv-find']) assert.ok((await page.locator(s).first().boundingBox()).height >= 39.5, s + ' is easy to tap');
  await con.getByRole('button', { name: /^Network/ }).click();
  await con.locator('.cv-net li.bad', { hasText: 'This file is not in the project.' }).waitFor(); await con.locator('.cv-net li', { hasText: 'Project file' }).first().waitFor();
  if (axe) { await page.evaluate(axe); const v = await page.evaluate(async () => (await window.axe.run(document.querySelector('.console'))).violations.map((x) => x.id + ':' + x.nodes.length)); assert.deepEqual(v, []); }
  await page.context().close();
});

for (const [name, viewport] of [['phone', PHONE], ['laptop', LAPTOP]]) test('screen sizes on a ' + name, { timeout: 90000 }, async () => {
  const page = await open(viewport); await show(page, '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body><p id="up"></p><script>const f = () => { up.textContent = innerWidth + "x" + innerHeight; }; f(); addEventListener("resize", f);</script></body></html>', '#up');
  await menu(page, 'Screen size');
  const says = (t) => frame(page).locator('#up', { hasText: t }).waitFor({ timeout: 8000 });
  await page.selectOption('.sz-pick', 'desktop'); await says('1920x1080'); await inside(page, '.device'); assert.ok((await sideways(page)) <= 0);
  await page.selectOption('.sz-pick', 'phone'); await says('390x844'); await page.click('[aria-label="Turn the screen"]'); await says('844x390'); await page.click('[aria-label="Turn the screen"]');
  await page.selectOption('.sz-pick', 'custom'); await page.fill('.sz-side[aria-label="Width"]', '700'); await page.keyboard.press('Enter'); await says(/^700x/);
  await page.fill('.sz-side[aria-label="Width"]', '7'); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.querySelector('.sz-side')?.value === '700');
  await inside(page, '.devbar'); await page.selectOption('.sz-pick', 'full'); await page.waitForFunction(() => !document.querySelector('.stage.sized'));
  await page.context().close();
});

test('run on every edit: a stylesheet is swapped in, and the page keeps its state', { timeout: 90000 }, async () => {
  const page = await open(LAPTOP, { autoRun: true }); await page.click('.tpl:has-text("Multi-file site")'); await page.waitForSelector('.brand-name:has-text("Multi-file site")');
  await page.locator('.nav-btn:visible', { hasText: 'Preview' }).first().click(); const body = frame(page).locator('body'); await body.waitFor({ timeout: 15000 });
  await page.waitForFunction(() => /^Running/.test(document.querySelector('.pane-preview .pill')?.textContent || ''));
  await body.evaluate(() => { window.stay = 1; });
  const css = await page.evaluate(() => { const S = window.PocketStudio, f = S.files().find((x) => S.file('index.html').includes(x) && x.endsWith('.css')); S.setFile(f, S.file(f) + '\nbody{outline:3px solid rgb(1, 2, 3)}'); return f; }); assert.ok(css);
  for (let i = 0; i < 60; i++) { if (await body.evaluate(() => getComputedStyle(document.body).outlineColor) === 'rgb(1, 2, 3)') break; await page.waitForTimeout(100); }
  assert.deepEqual(await body.evaluate(() => [getComputedStyle(document.body).outlineColor, window.stay]), ['rgb(1, 2, 3)', 1]); await page.context().close();
});

const DRAW = '<!doctype html><html><body><canvas id="up" width="160" height="120"></canvas><script>let n = 0; const g = up.getContext("2d"); (function f() { g.fillStyle = n++ % 2 ? "red" : "blue"; g.fillRect(0, 0, 160, 120); requestAnimationFrame(f); })();</script></body></html>';
for (const [name, viewport] of [['phone', PHONE], ['laptop', LAPTOP]]) test('performance, a picture and a clip on a ' + name, { timeout: 90000 }, async () => {
  const page = await open(viewport); await show(page, DRAW, '#up');
  await menu(page, 'Show performance'); await page.locator('.perf b').first().waitFor({ timeout: 8000 }); assert.match(await page.locator('.perf').innerText(), /frames a second[\s\S]*slowest frame/); await inside(page, '.perf'); assert.ok((await sideways(page)) <= 0);
  const [pic] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), menu(page, 'Save a picture')]); assert.match(pic.suggestedFilename(), /\.png$/);
  await page.click('[aria-label="Preview options"]'); const rec = page.getByRole('menuitem', { name: 'Record a clip' });
  if (await rec.count()) { await rec.click(); await page.locator('.rec-pill', { hasText: '0:01' }).waitFor({ timeout: 8000 }); await inside(page, '.rec-pill'); const [clip] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('.rec-pill button').click()]); assert.match(clip.suggestedFilename(), /\.(mp4|webm)$/); await page.locator('.rec-pill').waitFor({ state: 'detached' }); }
  await until(page, async () => (await indexedDB.databases()).some((d) => d.name === 'pocketstudio-thumbs') && new Promise((ok) => { const r = indexedDB.open('pocketstudio-thumbs'); r.onsuccess = () => { try { const q = r.result.transaction('t').objectStore('t').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.some((u) => /^data:image\//.test(u) && u.length <= 24576)); }; } catch { r.result.close(); ok(false); } }; r.onerror = () => ok(false); }));
  await page.context().close();
});

test('an endless loop ends with an error, and the studio stays usable; the switch is in Settings', { timeout: 90000 }, async () => {
  const page = await open(PHONE); await show(page, '<!doctype html><html><body><p id="up">up</p><script>setTimeout(() => {\nwhile (true) {}\n}, 100)</script></body></html>', '#up');
  await page.click('.ibtn[aria-label="Console"]'); const e = page.locator('.log.error', { hasText: 'This loop ran for 4 seconds without stopping' }); await e.waitFor({ timeout: 20000 }); assert.equal(await e.locator('.loc').textContent(), 'index.html:2');
  assert.equal(await frame(page).locator('#up').innerText(), 'up'); await page.evaluate(() => document.querySelector('[aria-label="Settings"]')?.click());
  await page.locator('.switch-row', { hasText: 'Stop endless loops' }).waitFor(); await page.context().close();
});

test('an outside link is offered, not followed', { timeout: 60000 }, async () => {
  const page = await open(PHONE); await show(page, '<!doctype html><html><body><a id="up" href="https://example.com/x">x</a></body></html>', '#up'); await frame(page).locator('#up').click();
  const a = page.locator('.note a', { hasText: 'Open in a new tab' }); await a.waitFor(); assert.equal(await a.getAttribute('href'), 'https://example.com/x'); assert.match(await a.getAttribute('rel'), /noopener/); assert.ok((await sideways(page)) <= 0);
  await page.context().close();
});
