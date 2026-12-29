// One tour of what a person does, in one browser engine at a time, against `next start` (run `npm run build` first):
//   BROWSER=firefox node --test --test-concurrency=1 tests/e2e/browsers.test.mjs      (chromium, firefox or webkit)
// The other end-to-end files go deeper, in Chromium. This one only asks: does each thing work at all in this engine?
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const playwright = await import('playwright');
const ENGINE = process.env.BROWSER || 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(ENGINE), 'BROWSER is chromium, firefox or webkit, not ' + ENGINE);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), PORT = 3271, URL0 = 'http://localhost:' + PORT, out = mkdtempSync(join(tmpdir(), 'pf-browsers-'));
const SIZES = [['phone', { width: 390, height: 844 }], ['laptop', { width: 1366, height: 768 }]];
let server, browser;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await playwright[ENGINE].launch();
});
after(async () => { await browser?.close(); server?.kill(); });

// Playwright cannot make Firefox behave like a phone (isMobile), so there it is a narrow window with a mouse.
const like = (viewport) => (viewport.width < 600 && ENGINE !== 'firefox' ? { viewport, isMobile: true, hasTouch: true } : { viewport });
async function context(viewport, prefs = { aiAgent: false, warnLeave: false }) {
  const ctx = await browser.newContext({ ...like(viewport), acceptDownloads: true });
  await ctx.addInitScript((p) => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', JSON.stringify(p)); } catch { /* a sandboxed preview frame */ } }, prefs);
  return ctx;
}
async function open(ctx) {
  const page = await ctx.newPage(); page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  // Safari's engine lists the viewport keys it does not know as errors; interactive-widget is for Chrome and Firefox on Android, others ignore it.
  page.on('console', (m) => { if (m.type() === 'error' && !(ENGINE === 'webkit' && m.text() === 'Viewport argument key "interactive-widget" not recognized and ignored.') && !/Failed to load resource|ERR_|net::|NetworkError/.test(m.text())) page.errors.push(m.text()); });
  await page.goto(URL0); await page.waitForSelector('.forge-label', { state: 'attached' }); await page.waitForSelector('.splash', { state: 'detached' });
  return page;
}
const go = (page, name) => page.click(`.nav-btn:has-text("${name}")`);
const frame = (page) => page.frameLocator('.pane-preview iframe.frame').first();
const saved = (page) => page.waitForSelector('.save-dot.saved');
const text = (page, path = 'index.html') => page.evaluate((p) => window.PocketStudio.file(p), path);
const hasText = (page, t, path = 'index.html') => page.waitForFunction(([p, x]) => window.PocketStudio.file(p)?.includes(x), [path, t], { timeout: 15000 });
async function write(page, t, path = 'index.html') { assert.equal(await page.evaluate(([p, x]) => window.PocketStudio.setFile(p, x), [path, t]), true); }
async function blank(page) { await go(page, 'Projects'); await page.click('.tpl:has-text("Blank page")'); await page.waitForSelector('.brand-name:has-text("Blank page")'); await saved(page); }
async function run(page) { await go(page, 'Preview'); await page.click('.pane-preview .run'); }
/** Starts a project whose page is `html` and waits for `ready` inside the preview. */
async function show(page, html, ready = '#up') { await blank(page); await write(page, html); await run(page); await frame(page).locator(ready).waitFor({ timeout: 20000 }); }
const says = (loc, t, timeout = 20000) => loc.filter({ hasText: t }).first().waitFor({ timeout });
/** Firefox's driver can leave a question to a frame that was replaced without an answer, for ever. */
const soon = (p, ms = 4000) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('no answer from the page')), ms); })]).finally(() => clearTimeout(t)); };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** Asks the running game the way a person can: through the console under the preview. */
async function byConsole(page, code) {
  const line = page.locator('.repl input'), answers = page.locator('.console .log.result'); if (!(await line.count())) await page.click('.pane-preview .ibtn[aria-label="Console"]');
  const n = await answers.count(); await line.fill('JSON.stringify(' + code + ')'); await line.press('Enter');
  await answers.nth(n).waitFor({ state: 'attached', timeout: 20000 }); return JSON.parse((await answers.nth(n).textContent()).replace('← ', ''));
}
/** Waits until a console game has drawn a second of frames; gives a function that asks its page. */
async function player(page, system, seconds = 120) {
  const on = `!!window.PocketPlayer?.running && window.PocketPlayer.machine.frames > 60 && JSON.parse(document.getElementById('pp-meta').textContent).system === '${system}'`, end = Date.now() + seconds * 1000;
  for (let deaf = 0; Date.now() < end; await page.waitForTimeout(500)) {
    for (const f of page.frames()) { try { if (await soon(f.evaluate(on))) return (code) => soon(f.evaluate(code), 20000); } catch (e) { if (/no answer/.test(e.message)) deaf++; } }
    if (deaf > 2 && await byConsole(page, on).catch(() => false)) { console.log(system + ': the driver gets no answer from the frame, the studio does'); return (code) => byConsole(page, code); }
  }
  assert.fail(system + ' never started: ' + await page.locator('.pane-preview').innerText().catch(() => ''));
}
/** Watches the picture of a running game until it has changed, and asks for more than a blank screen. A title screen that
    stands still is left with Start (Enter), as a person would. */
async function moves(ask, what) {
  const look = () => ask('(() => { const p = window.PocketPlayer.machine.picture(), px = new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h); let h = 0; for (const v of px) h = (Math.imul(h, 31) + v) | 0; return { h, colours: new Set(px).size, frames: window.PocketPlayer.machine.frames }; })()');
  const first = await look(), seen = new Set([first.h]); let most = first.colours, last = first;
  for (let i = 0; i < 80 && (seen.size < 2 || most < 3); i++) {
    await pause(250); if (i % 16 === 8 && seen.size < 2) for (const t of ['keydown', 'keyup']) { await ask(`dispatchEvent(new KeyboardEvent('${t}', { code: 'Enter', key: 'Enter', bubbles: true }))`); await pause(300); }
    last = await look(); seen.add(last.h); most = Math.max(most, last.colours);
  }
  assert.ok(last.frames > first.frames, what + ' goes on: frame ' + last.frames); assert.ok(most >= 3, what + ' draws ' + most + ' colours'); assert.ok(seen.size > 1, what + ' draws a picture that changes');
}

for (const [size, viewport] of SIZES) {
  const it = (name, timeout, f) => test(`${ENGINE}, ${size}: ${name}`, { timeout }, async () => { const ctx = await context(viewport); try { await f(await open(ctx), ctx); } finally { await soon(ctx.close(), 30000); } });

  it('starts without errors, keeps a project over a reload, and shows an edit', 120000, async (page) => {
    await blank(page); await run(page); await frame(page).locator('#tap').click(); await says(frame(page).locator('#out'), 'Tapped 1 time');
    await go(page, 'Code'); await page.locator('.pane-code .monaco-editor .view-lines, .pane-code .cm-content').first().click({ timeout: 45000 }); await page.keyboard.type('typedhere'); await hasText(page, 'typedhere'); await saved(page);
    await write(page, (await text(page)).replace('Hello 👋', 'Edited heading')); await saved(page);
    await page.reload(); await page.waitForSelector('.brand-name:has-text("Blank page")'); assert.match(await text(page), /typedhere/); assert.match(await text(page), /Edited heading/);
    await run(page); await says(frame(page).locator('h1'), 'Edited heading');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing scrolls sideways'); assert.deepEqual(page.errors, []);
  });

  it('uploaded TypeScript and JSX compile', 90000, async (page) => {
    const file = (name, body, mimeType = 'text/plain') => ({ name, mimeType, buffer: Buffer.from(body) });
    await page.setInputFiles('.pane-projects input[type=file][multiple]', [
      file('index.html', '<!doctype html><html><body><main id="root"></main><script type="module" src="app.tsx"></script></body></html>', 'text/html'),
      file('sum.ts', 'export const sum = (...n: number[]): number => n.reduce((a: number, b) => a + b, 0);\n'),
      file('app.tsx', '/** @jsxRuntime classic */\n/** @jsx h */\nimport { sum } from \'./sum\';\nfunction h(tag: string, props: { id?: string } | null, ...kids: unknown[]): HTMLElement { const e = document.createElement(tag); if (props?.id) e.id = props.id; e.append(...kids.map(String)); return e; }\ndocument.getElementById(\'root\')!.append(<p id="up">sum is {sum(20, 22)}</p>);\n')]);
    await page.waitForSelector('.brand-name:has-text("Uploaded files")'); await run(page); await says(frame(page).locator('#up'), 'sum is 42', 45000);
  });

  it('Python runs', 150000, async (page) => { await page.click('.tpl:has-text("Python playground")'); await says(frame(page).locator('#out'), 'Shortest path', 120000); });

  it('console games: NES and SNES compile and play, and one becomes an HTML file that plays', 400000, async (page, ctx) => {
    for (const [chip, system] of [['NES', 'nes'], ['SNES', 'snes']]) {
      await go(page, 'Projects'); await page.click('.st-open'); await page.click(`.st-tabs .chip:text-is("${chip}")`); await page.waitForSelector(`.st-tabs .chip.on:text-is("${chip}")`); await page.locator('.st-card').first().click();
      const ask = await player(page, system); console.log(ENGINE, size, chip, 'runs'); await moves(ask, chip); console.log(ENGINE, size, chip, 'moves');
    }
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.click('.emubar button:has-text("HTML")')]), file = join(out, size + '.html'); await soon(dl.saveAs(file), 60000); console.log(ENGINE, size, 'HTML file saved');
    const alone = await ctx.newPage(); await alone.goto(pathToFileURL(file).href);
    await alone.waitForFunction(() => document.getElementById('pp-play')?.textContent === 'Play', null, { timeout: 60000 }); await alone.click('#pp-play'); await alone.waitForFunction(() => window.PocketPlayer?.running); console.log(ENGINE, size, 'HTML file runs');
    await moves((code) => soon(alone.evaluate(code), 20000), 'the HTML file'); assert.deepEqual(page.errors, []);
  });

  it('console, network list, and an endless loop that is stopped with its line', 120000, async (page) => {
    await show(page, `<!doctype html><html><body><h1 id="up">up</h1>
<button id="go">go</button><script>
console.log('plain words');
console.error(new Error('no more lives'));
fetch('data/missing.json').catch(() => {}); fetch('index.html');
document.getElementById('go').onclick = () => setTimeout(() => {
while (true) {}
}, 50);
</script></body></html>`);
    await page.click('.ibtn[aria-label="Console"]'); const con = page.locator('.console'), row = (t) => con.locator('.log', { hasText: t }).first();
    await row('no more lives').waitFor(); assert.match(await row('plain words').locator('.loc').textContent(), /^index\.html:3$/, 'the line of a log is found in this engine\'s stack'); assert.match(await row('no more lives').locator('.loc').textContent(), /^index\.html:4$/);
    await page.fill('.repl input', 'Promise.resolve(6 * 7)'); await page.keyboard.press('Enter'); await con.locator('.log.result', { hasText: '42' }).waitFor();
    await con.getByRole('button', { name: /^Network/ }).click(); await con.locator('.cv-net li.bad', { hasText: 'This file is not in the project.' }).waitFor(); await con.locator('.cv-net li', { hasText: 'Project file' }).first().waitFor();
    await con.getByRole('button', { name: /^Console/ }).click(); await frame(page).locator('#go').click();
    const loop = page.locator('.log.error', { hasText: 'This loop ran for 4 seconds without stopping' }); await loop.waitFor({ timeout: 30000 }); assert.equal(await loop.locator('.loc').textContent(), 'index.html:7'); assert.equal(await frame(page).locator('#up').innerText(), 'up');
  });

  it('a page with sessionStorage, cookies and IndexedDB', 60000, async (page) => {
    await show(page, `<!doctype html><html><body><p id="up"></p><script>
sessionStorage.setItem('s', '1'); document.cookie = 'c=2; path=/'; localStorage.setItem('l', '3');
var r = indexedDB.open('db', 1); r.onupgradeneeded = function () { r.result.createObjectStore('s'); };
r.onsuccess = function () { var t = r.result.transaction('s', 'readwrite'), s = t.objectStore('s'), got; s.put({ a: 4 }, 'k'); s.get('k').onsuccess = function (e) { got = e.target.result.a; }; t.oncomplete = function () { document.getElementById('up').textContent = [sessionStorage.getItem('s'), document.cookie, localStorage.getItem('l'), got].join('|'); }; };
</script></body></html>`, 'body'); await says(frame(page).locator('#up'), '1|c=2|3|4');
  });

  it('Level Studio paints and plays', 90000, async (page) => {
    await page.click('.make-card:has-text("Level Studio")'); await page.waitForSelector('.lv-board[data-view]');
    const count = () => page.locator('.lv-board').getAttribute('data-tiles').then(Number), n = await count(); await page.click('.lv-tool[aria-label="Pencil"]');
    const at = await page.evaluate(() => { const c = document.querySelector('.lv-board'), r = c.getBoundingClientRect(), [vx, vy, z] = c.dataset.view.split(' ').map(Number); return { x: r.left + (5.5 * 16 - vx) * z, y: r.top + (5.5 * 16 - vy) * z }; });
    await page.mouse.click(at.x, at.y); await page.waitForFunction((k) => Number(document.querySelector('.lv-board')?.dataset.tiles) === k, n + 1);
    await page.click('.lv-play'); await page.waitForSelector('.lv-playing[data-at]'); await page.waitForFunction(() => Number(document.querySelector('.lv-playing').dataset.at.split(' ')[1]) > 150);
    await page.click('.lv-play'); await page.waitForSelector('.lv-board[data-view]'); assert.equal(await count(), n + 1); assert.deepEqual(page.errors, []);
  });

  it('Tune Lab plays and exports a WAV', 90000, async (page, ctx) => {
    // Keeps hold of the sound clock the app makes, to see it move.
    await ctx.addInitScript(() => { const C = window.AudioContext; if (C) window.AudioContext = class extends C { constructor(...a) { super(...a); (window.__sound ||= []).push(this); } }; });
    await page.reload(); await page.click('.make-card:has-text("Tune Lab")'); await page.waitForSelector('.tl-canvas'); const btn = (name) => page.locator('.tl').getByRole('button', { name, exact: true });
    await btn('Give me a start').click(); await btn('Stop').waitFor(); await page.waitForFunction(() => window.__sound?.some((c) => c.state === 'running' && c.currentTime > 0.5), null, { timeout: 20000 }); await page.waitForSelector('.tl-part.now');
    await btn('Stop').click(); await btn('Play').waitFor(); await page.locator('.tl').getByRole('radio', { name: 'Files', exact: true }).click();
    const [d] = await Promise.all([page.waitForEvent('download'), btn('WAV').click()]); assert.match(d.suggestedFilename(), /\.wav$/); const wav = readFileSync(await d.path());
    assert.equal(wav.subarray(0, 4).toString() + wav.subarray(8, 12), 'RIFFWAVE'); assert.ok(wav.length > 20000 && wav.subarray(44).some((b) => b), 'there is sound in it'); assert.deepEqual(page.errors, []);
  });

  it('a backup downloads, and brings the project back in a fresh browser', 120000, async (page) => {
    const settings = (p) => p.locator('.top [aria-label="Settings"]:visible, .nav-btn:has-text("Settings"):visible').first().click();
    await blank(page); await write(page, 'precious'); await saved(page); await settings(page);
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Back up everything")')]), file = join(out, size + '-backup.zip'); await d.saveAs(file);
    const other = await context(viewport); try {
      const p2 = await open(other); await settings(p2); await p2.waitForSelector('.pane-settings button:has-text("Restore a backup")');
      await p2.setInputFiles('input[aria-label="Backup file"]', { name: 'backup.zip', mimeType: 'application/zip', buffer: readFileSync(file) }); await p2.click('.dialog button:has-text("Restore")'); await p2.waitForSelector('.report li');
      await go(p2, 'Projects'); await p2.click('.prow:has-text("Blank page")'); await hasText(p2, 'precious'); assert.deepEqual(p2.errors, []);
    } finally { await other.close(); }
  });

  it('two tabs on one project follow each other', 90000, async (one, ctx) => {
    await blank(one); const two = await open(ctx); await two.waitForSelector('.brand-name:has-text("Blank page")');
    await write(one, 'from one'); await hasText(two, 'from one'); await write(two, 'from two'); await hasText(one, 'from two');
    await saved(one); await saved(two); assert.equal(await one.locator('.savebar').count() + await two.locator('.savebar').count(), 0);
  });

  it('text fields: none an iPhone zooms into, and the message box grows with its text', 60000, async (page) => {
    await page.evaluate(() => localStorage.setItem('pforge.or.key', 'sk-or-v1-' + 'c'.repeat(48))); await page.reload(); await page.waitForSelector('.splash', { state: 'detached' });
    await go(page, 'AI'); const box = page.locator('.composer textarea'), one = (await box.boundingBox()).height; await box.fill('one\ntwo\nthree\nfour\nfive'); await page.waitForFunction((h) => document.querySelector('.composer textarea').getBoundingClientRect().height > h + 40, one); await box.fill(''); await page.waitForFunction((h) => document.querySelector('.composer textarea').getBoundingClientRect().height < h + 2, one);
    const small = await page.evaluate(() => (matchMedia('(pointer: coarse)').matches ? [...document.querySelectorAll('input, select, textarea')].filter((e) => !['checkbox', 'file', 'range', 'color', 'radio'].includes(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.outerHTML.slice(0, 90)) : [])); assert.deepEqual(small, []);
  });

  it('command palette by keyboard', 60000, async (page) => {
    await page.keyboard.press('Control+k'); await page.waitForSelector('.palette'); assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Search commands');
    await page.fill('.palette input', 'dashbo'); await page.waitForSelector('.pal-item.on:has-text("Responsive dashboard")'); await page.keyboard.press('Enter');
    await page.waitForSelector('.brand-name:has-text("Responsive dashboard")'); assert.equal(await page.locator('.palette').count(), 0);
  });

  test(`${ENGINE}, ${size}: the agent writes a page and looks at it (scripted model)`, { timeout: 180000 }, async () => {
    const ctx = await context(viewport, { warnLeave: false }), page = await ctx.newPage(), asked = []; try {
      await ctx.addInitScript(() => { try { localStorage.setItem('pforge.or.key', 'sk-or-v1-' + 'c'.repeat(48)); } catch { /* a sandboxed preview frame */ } });
      const script = ['<pf-file path="index.html">\n<!doctype html><html><head><title>T</title></head><body style="background:#123;color:#fff"><button id="b" style="width:200px;height:80px;font-size:24px">Tap here</button></body></html>\n</pf-file>\n<pf-call tool="preview.look">{}</pf-call>', '<pf-done>A page with a button.</pf-done>'];
      await page.route('https://openrouter.ai/api/v1/models', (r) => r.fulfill({ json: { data: [] }, headers: { 'access-control-allow-origin': '*' } })); await page.route('**/api/ai/models', (r) => r.fulfill({ json: { models: [] } }));
      // Firefox and Safari's engine ask before sending the key across origins (a preflight), so that needs an answer too.
      await page.route('https://openrouter.ai/api/v1/chat/completions', async (r) => {
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, http-referer, x-title, x-openrouter-title', 'access-control-allow-methods': 'POST' };
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
        asked.push(JSON.parse(r.request().postData()).messages); const reply = script[Math.min(asked.length, script.length) - 1];
        await r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', ...cors }, body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: reply } }] }) + '\n\ndata: [DONE]\n\n' });
      });
      await page.goto(URL0); await page.waitForSelector('.splash', { state: 'detached' }); await go(page, 'AI'); await page.fill('.composer textarea', 'A page with one button'); await page.click('.composer .send');
      await page.locator('.agent:not(.running) .ag-head').waitFor({ timeout: 120000 }); assert.match(await page.locator('.msg.assistant').last().innerText(), /Done and checked/);
      const c = asked[1].at(-1).content, words = typeof c === 'string' ? c : c.map((x) => x.text || '').join('\n'); assert.match(words, /button "Tap here"/); assert.ok(typeof c !== 'string' && c.some((x) => x.type === 'image_url'), 'the model gets a picture of the page');
      assert.match(await text(page), /Tap here/);
    } finally { await ctx.close(); }
  });
}
