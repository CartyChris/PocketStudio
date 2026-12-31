// The deployed site, used like a person would: desktop Chrome, and an iPhone profile in WebKit (Safari's engine).
//   LIVE_URL=https://your-site.vercel.app npm run test:live      (LIVE_ENGINES=chromium for one engine only)
// Every step runs against the real server, the real CDNs and the real GitHub. Screenshots go to tests/.out/live.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pw from 'playwright';
const URL0 = (process.env.LIVE_URL || '').replace(/\/+$/, ''), https = URL0.startsWith('https:'), skip = !URL0 && 'set LIVE_URL';
const out = join(dirname(fileURLToPath(import.meta.url)), '..', '.out', 'live'); mkdirSync(out, { recursive: true });
const engines = (process.env.LIVE_ENGINES || 'chromium,webkit').split(',');

test('server: health, headers, API guards, installable', { skip }, async () => {
  const h = await fetch(URL0 + '/api/health'); assert.equal(h.status, 200); const j = await h.json(); console.log(JSON.stringify(j)); assert.equal(j.ok, true); assert.equal(j.app, 'pocketstudio');
  const home = await fetch(URL0 + '/'); assert.equal(home.status, 200); assert.equal(home.headers.get('cross-origin-opener-policy'), 'same-origin'); assert.equal(home.headers.get('cross-origin-embedder-policy'), 'credentialless');
  const m = await (await fetch(URL0 + '/manifest.webmanifest')).json(); assert.equal(m.display, 'standalone'); for (const i of m.icons) assert.equal((await fetch(URL0 + i.src)).status, 200, i.src);
  for (const f of ['/vendor/kits/worker.js', '/vendor/cores/mgba.data', '/vendor/emulatorjs/cores/melonds-legacy-wasm.data', '/vendor/emulatorjs/cores/mupen64plus_next-legacy-wasm.data', '/vendor/pyodide/pyodide.asm.wasm', '/vendor/pf-core.wasm', '/vendor/pocket/pocket.mjs', '/sw.js']) { const r = await fetch(URL0 + f); assert.equal(r.status, 200, f); await r.body?.cancel(); }
  assert.equal((await fetch(URL0 + '/api/github?repo=octocat/Hello-World')).status, 403, 'calls from other sites are refused');
  assert.equal((await fetch(URL0 + '/api/sandbox', { method: 'POST', headers: { origin: URL0, 'content-type': 'application/json' }, body: '{"action":"create"}' })).status >= 400, true, 'no terminal without the code');
  const models = await fetch(URL0 + '/api/ai/models'); assert.equal(models.status, 200); assert.ok((await models.json()).models.length > 20, 'a live model list');
});

for (const engine of engines) {
  const phone = engine === 'webkit', name = phone ? 'iPhone (WebKit)' : 'Desktop (Chrome)', pre = phone ? 'iphone-' : 'desktop-';
  let browser, ctx, page, step = 'opens'; const errors = [];
  const opt = { skip, timeout: 200000 }, logs = () => page.evaluate(() => window.PocketStudio.logs().join('\n')), frame = () => page.frameLocator('.pane-preview iframe.frame');
  const nav = (t) => page.locator('.nav-btn:visible', { hasText: t }).first().click();
  const shot = async (n) => { await page.waitForTimeout(500); await page.screenshot({ path: join(out, pre + n + '.png') }); };
  const until = async (rx, ms) => { const end = Date.now() + ms; for (;;) { const l = await logs(); if (rx.test(l)) return l; if (Date.now() > end) { await shot('failed-' + rx.source.replace(/\W+/g, '-').slice(0, 30)); throw new Error('Waited for ' + rx + '. Console:\n' + l + '\nPage errors: ' + errors.join(' | ')); } await page.waitForTimeout(300); } };
  const opened = async (title) => { step = title; await page.locator('.brand-name', { hasText: title }).waitFor({ timeout: 20000 }); await page.waitForFunction(() => !document.querySelector('.stage-wait'), null, { timeout: 120000 }); };
  const tpl = async (t) => { await nav('Projects'); await page.locator('.tpl', { hasText: t }).first().click(); };
  const starter = async (chip, card) => { await nav('Projects'); await page.click('.st-open'); await page.locator('.st-tabs .chip', { hasText: new RegExp('^' + chip + '$') }).click(); await page.locator('.st-card', { hasText: card }).click(); await opened(card); };

  test(name + ': opens', opt, async () => {
    browser = await pw[engine].launch(engine === 'chromium' ? { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', ...(process.env.LIVE_INSECURE ? ['--ignore-certificate-errors'] : [])] } : {});
    ctx = await browser.newContext(phone ? { ...pw.devices['iPhone 15 Pro'] } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }); page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('[' + step + '] ' + e.message.slice(0, 200)));
    await page.goto(URL0 + '/', { waitUntil: 'load', timeout: 60000 }); await page.waitForSelector('.forge-label'); assert.ok(await page.locator('.tpl').count() > 15);
    if (phone) assert.match(await page.locator('.install:visible').first().innerText(), /Add to Home Screen/); else assert.equal(await page.evaluate(() => crossOriginIsolated), true, 'threads are available');
    await shot('home'); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= screen.width + 1), 'nothing scrolls sideways');
  });
  for (const [chip, card, sys] of [['SNES', 'Crag Caper', 'SNES'], ['Genesis', 'Cinder Sprint', 'Genesis'], ['PlayStation', 'Block Hop', 'PlayStation']]) test(name + ': builds and plays a ' + chip + ' game', opt, async () => {
    await starter(chip, card); await until(/Game started: /, 90000); await page.waitForTimeout(2500); assert.doesNotMatch(await logs(), /^error/m); assert.match(await page.locator('.pane-preview').innerText(), phone ? /./ : /Running(?! with)/); await shot(sys.toLowerCase());
  });
  test(name + ': Nintendo DS and N64 run in EmulatorJS', opt, async () => {
    const run = async () => { const f = () => frame().locator('body').evaluate(() => EJS_emulator.gameManager.getFrameNum()); const a = await f(); await page.waitForTimeout(4000); const b = await f(); console.log('  frames in 4 s: ' + (b - a)); assert.ok(b - a > 10, 'it runs');
      if (phone) { const r = await page.locator('.pane-preview iframe.frame').boundingBox(); await page.touchscreen.tap(r.x + r.width / 2, r.y + 110); await frame().locator('.ejs_virtualGamepad_button.b_start').waitFor({ timeout: 8000 }); await page.waitForTimeout(1500); } }; // a finger brings the buttons up
    await tpl('New Nintendo DS game'); await opened('Nintendo DS'); await until(/Emulator started: melonds/, 90000); await run(); await shot('ds');
    await starter('N64', 'Coral Hop'); await until(/Emulator started: mupen/, 90000); await run(); await page.waitForTimeout(3000); await shot('n64'); assert.doesNotMatch(await logs(), /^error/m);
  });
  test(name + ': React and 3D templates load their packages from the web', opt, async () => {
    await tpl('React + TypeScript'); await opened('React'); await frame().locator('#root > *').first().waitFor({ timeout: 60000 }); assert.doesNotMatch(await logs(), /^error/m); await shot('react');
    await tpl('3D'); await page.waitForTimeout(800); await frame().locator('canvas').first().waitFor({ timeout: 60000 }); await page.waitForTimeout(2500); assert.doesNotMatch(await logs(), /^error/m); await shot('3d');
  });
  test(name + ': Python runs', opt, async () => { await tpl('Python'); await frame().locator('body', { hasText: 'program finished' }).waitFor({ timeout: 90000 }); assert.doesNotMatch(await logs(), /^error/m); });
  test(name + ': a game becomes one HTML file', opt, async () => {
    await starter('NES', 'Ledge Leaper'); await until(/Game started: /, 60000);
    const dl = page.waitForEvent('download', { timeout: 60000 }); await page.locator('.emubar button', { hasText: 'HTML' }).click(); const d = await dl; assert.match(d.suggestedFilename(), /\.html$/); await d.saveAs(join(out, pre + 'game.html'));
    const g = await ctx.newPage(); await g.goto('file://' + join(out, pre + 'game.html')); await g.locator('canvas').first().waitFor({ timeout: 20000 }); await g.close();
  });
  test(name + ': GitHub import through the server', opt, async () => {
    const r = await page.evaluate(async () => { const x = await fetch('/api/github?repo=octocat/Hello-World'); return { s: x.status, n: (await x.arrayBuffer()).byteLength }; }); assert.equal(r.s, 200); assert.ok(r.n > 100);
  });
  test(name + ': Discover downloads and plays free games from their collections', opt, async () => {
    for (const [title, sys] of phone ? [['Tobu Tobu Girl Deluxe', 'Game Boy Color'], ['Anguna', 'Game Boy Advance']] : [['Twin Dragons', 'NES'], ["Dragon's Castle", 'Genesis'], ['N-Warp Daisakusen', 'SNES'], ['Silver Valley', 'Master System']]) {
      await nav('Projects'); await page.locator('.make-card', { hasText: 'Free games' }).click(); await page.locator('.dc-games .dc-find input').fill(title); if (sys === 'Game Boy Color' || sys === 'NES') { await page.waitForTimeout(2500); await shot('discover-' + sys.replace(/\W+/g, '').toLowerCase()); }
      const card = page.locator('.dc-card', { hasText: title }).first(); await card.click(); if (sys === 'Game Boy Advance' || sys === 'SNES') { await page.waitForTimeout(1500); await shot('discover-game'); }
      await page.locator('.dc-acts .btn.primary').click(); await opened(title); await until(/Game started: /, 90000); await page.waitForTimeout(3500); assert.doesNotMatch(await logs(), /^error/m); await shot('library-' + sys.replace(/\W+/g, '').toLowerCase());
    }
  });
  test(name + ': Ask finds games, mods, help and lessons on the web', opt, async () => {
    await nav('Projects'); await page.locator('.make-card', { hasText: 'Ask and find' }).click(); await page.locator('.sc-box textarea').waitFor(); await page.waitForTimeout(500); const all = {}; // an opening sheet moves the focus once
    for (const q of ['free puzzle game for game boy advance', 'mods for Stardew Valley', 'kaizo hacks for super mario world', 'stuck in Minecraft: how do I find diamonds?', 'tutorial for canvas game collision in javascript']) {
      const n = await page.locator('.sc-it').count(); await page.locator('.sc-box textarea').fill(q); await page.locator('.sc-box button[type=submit]').click(); await page.waitForFunction((k) => document.querySelectorAll('.sc-it:not([aria-busy])').length > k, n, { timeout: 40000 });
      const last = page.locator('.sc-it').last(); const more = last.locator('button', { hasText: 'Show all' }); if (await more.count()) await more.click(); all[q] = { from: [...new Set((await last.locator('.sc-from').allInnerTexts()).map((x) => x.split(',')[0]))], steps: await last.locator('.sc-steps').innerText() }; if (/Stardew|Minecraft/.test(q)) await shot('ask-' + (/Stardew/.test(q) ? 'mods' : 'guides'));
    }
    console.log(JSON.stringify(all, null, 1)); const seen = new Set(Object.values(all).flatMap((x) => x.from)); assert.ok(['PocketStudio library', 'itch.io', 'GameBanana'].every((x) => seen.has(x)) && seen.size >= 7, 'sources that answered: ' + [...seen]); assert.ok(Object.values(all).every((x) => x.from.length), 'every question found something');
    const web = await page.evaluate(async () => { const g = async (q) => { const r = await fetch('/api/web?' + q); return { s: r.status, j: await r.json().catch(() => null) }; }; return { read: await g('do=read&url=' + encodeURIComponent('https://gbdev.io/pandocs/')), private: (await g('do=read&url=' + encodeURIComponent('http://169.254.169.254/'))).s, mdn: await g('do=find&src=mdn&topic=making&q=canvas'), file: (await (await fetch('/api/web?do=file&url=' + encodeURIComponent('https://raw.githubusercontent.com/gbdev/database/HEAD/README.md'))).arrayBuffer()).byteLength }; });
    console.log(JSON.stringify(web).slice(0, 700)); assert.equal(web.read.s, 200); assert.match(web.read.j.text, /Game Boy/); assert.equal(web.private, 400); assert.ok(web.mdn.j.hits.length); assert.ok(web.file > 500); await page.locator('.sc-foot button', { hasText: 'New chat' }).click(); await page.keyboard.press('Escape');
  });
  test(name + ': screens for AI, code and settings', opt, async () => {
    await nav('Code'); await page.waitForTimeout(2500); await shot('code'); await nav('AI'); await shot('ai'); await nav('Terminal'); await shot('terminal');
  });
  if (!phone) test(name + ': opens offline after one visit, and plays a game made before', { ...opt, skip: skip || (!https && 'needs https') }, async () => {
    const c = await browser.newContext(), p = await c.newPage(); await p.goto(URL0 + '/'); await p.waitForSelector('.forge-label'); // a first visit: no worker yet
    await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 }); await p.click('.st-open'); await p.locator('.st-tabs .chip', { hasText: /^NES$/ }).click(); await p.locator('.st-card', { hasText: 'Ledge Leaper' }).click();
    await p.waitForFunction(() => window.PocketStudio.logs().some((l) => /Game started: /.test(l)), null, { timeout: 90000 }); await p.waitForTimeout(4000);
    await c.setOffline(true); await p.reload(); await p.locator('.brand-name', { hasText: 'Ledge Leaper' }).waitFor({ timeout: 20000 }); assert.ok(await p.evaluate(() => [...document.styleSheets].some((x) => x.cssRules.length > 50)), 'styles are there');
    await p.locator('.nav-btn:visible', { hasText: 'Preview' }).first().click(); await p.evaluate(() => window.PocketStudio.run()); await p.waitForFunction(() => window.PocketStudio.logs().some((l) => /Game started: /.test(l)), null, { timeout: 60000 });
    await p.waitForTimeout(1500); await p.screenshot({ path: join(out, 'desktop-offline.png') }); await c.close();
  });
  test(name + ': no uncaught errors', opt, async () => { assert.deepEqual(errors, []); });
  after(async () => { await browser?.close(); });
}
