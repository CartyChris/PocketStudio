// Discover end to end against `next start` (run `npm run build` first): find a free game, play it, ask with and without an AI.
// Other sites are played by this test, so it needs no network.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), PORT = 3231, URL0 = 'http://localhost:' + PORT, shots = process.env.PF_SHOTS;
let server, browser; if (shots) mkdirSync(shots, { recursive: true });
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });
const rom = readFileSync(join(root, 'templates', 'nes', 'color-lab.nes')), lib = JSON.parse(readFileSync(join(root, 'library', 'games.json'), 'utf8')), nes = lib.games.find((g) => g.s === 'nes' && g.k === 'game' && !g.have && g.i);
const cors = { 'access-control-allow-origin': '*' };
async function open(o = {}) {
  const ctx = await browser.newContext({ viewport: o.size || { width: 390, height: 844 }, hasTouch: !o.size, isMobile: !o.size }), page = await ctx.newPage(), errors = [], asked = []; page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message));
  await ctx.addInitScript((key) => { try { if (key && !localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', JSON.stringify({ aiProvider: 'groq', aiModel: 'openai/gpt-oss-120b' })); if (key) localStorage.setItem('pforge.ai.keys', JSON.stringify({ groq: 'gsk_' + 'k'.repeat(40) })); } catch { /* preview frame */ } }, o.ai);
  await page.route(/^https:\/\//, (r) => {
    const u = r.request().url(); asked.push(u);
    if (u.includes('raw.githubusercontent.com') && u.endsWith(encodeURIComponent(nes.p.split('/').pop()))) return o.noDirect ? r.abort() : r.fulfill({ status: 200, headers: cors, body: Buffer.concat([rom]) });
    if (u.includes('gamebanana.com')) return r.fulfill({ headers: cors, json: { _aRecords: [{ _sName: 'Snowy Peaks', _sProfileUrl: 'https://gamebanana.com/mods/1', _aGame: { _sName: 'Celeste' }, _aSubmitter: { _sName: 'Ana' }, _nLikeCount: 12 }] } });
    if (u.includes('api.github.com/search')) return r.fulfill({ headers: cors, json: { items: [{ full_name: 'a/celeste-mod', html_url: 'https://github.com/a/celeste-mod', description: 'A mod loader', stargazers_count: 90, language: 'C#' }] } });
    return r.abort();
  });
  await page.route('**/api/web?do=find**', (r) => r.fulfill({ json: { hits: r.request().url().includes('src=gamebanana') ? [{ title: 'Snowy Peaks', url: 'https://gamebanana.com/mods/1', text: 'A mod for Celeste by Ana, 12 likes.', from: 'GameBanana', topic: 'mods' }] : [] } }));
  await page.goto(URL0); await page.waitForSelector('.make-card'); return { ctx, page, errors, asked };
}
const snap = (page, name) => (shots ? page.screenshot({ path: join(shots, name + '.png') }) : null);
/** The list says how large the file is; the stand-in has another size. */
const resize = (page) => page.route('**/vendor/library/games.json', (r) => r.fulfill({ json: { ...lib, games: lib.games.map((g) => (g.id === nes.id ? { ...g, z: rom.length } : g)) } }));

test('find a game on a phone, look at it, play it; it is a project with credits, and Play on opens the same one', { timeout: 180000 }, async () => {
  const { ctx, page, errors, asked } = await open(); await resize(page);
  await page.click('.make-card:has-text("Free games")'); await page.waitForSelector('.dc-card'); await snap(page, 'games');
  assert.match(await page.locator('.dc-line').innerText(), /1,\d{3} results/);
  await page.fill('.dc-find input', nes.t); await page.click(`.dc-card:has(.dc-name:text-is("${nes.t.replace(/"/g, '\\"')}"))`); await page.waitForSelector('.dc-one h3'); await snap(page, 'details');
  assert.ok(await page.evaluate(() => { const s = document.querySelector('.sheet-body'); return s.scrollWidth <= s.clientWidth + 1; }), 'nothing sticks out sideways');
  await page.click('.dc-acts .btn.primary'); await page.waitForSelector('.sheet', { state: 'detached', timeout: 30000 });
  await page.waitForFunction((t) => document.body.innerText.includes(t), nes.t); assert.ok(asked.some((u) => u.includes('raw.githubusercontent.com/')));
  await page.click('.nav-btn:has-text("Projects")'); await page.click('.make-card:has-text("Free games")'); await page.click(`.dc-card:has(.dc-name:text-is("${nes.t.replace(/"/g, '\\"')}"))`); await page.click('.dc-acts .btn.primary:has-text("Play on")'); await page.waitForSelector('.sheet', { state: 'detached' });
  await page.click('.nav-btn:has-text("Projects")'); assert.equal(await page.locator('.pcard').count(), 1, 'no second copy'); assert.deepEqual(errors, []); await ctx.close();
});

test('a game that comes with PocketStudio opens without any other site; a failed download says so and offers the file', { timeout: 120000 }, async () => {
  const { ctx, page, asked } = await open({ noDirect: true }); await resize(page); await page.route('**/api/web**', (r) => r.fulfill({ status: 502, json: { error: 'The server answered 500.' } }));
  await page.click('.make-card:has-text("Free games")'); await page.fill('.dc-find input', nes.t); await page.click('.dc-card'); await page.click('.dc-acts .btn.primary');
  await page.waitForSelector('.dc-one .note.bad', { timeout: 30000 }); assert.match(await page.locator('.dc-one .note.bad').innerText(), /could not be downloaded/); assert.match(await page.locator('.dc-one .note.bad a').getAttribute('href'), /^https:\/\/raw\.githubusercontent\.com\//); await snap(page, 'failed');
  await page.click('.dc-back'); await page.fill('.dc-find input', ''); await page.click('.chip:has-text("Works offline")'); await page.waitForFunction(() => document.querySelectorAll('.dc-card').length > 10 && document.querySelectorAll('.dc-card').length < 40); const before = asked.length;
  await page.click('.dc-card >> nth=0'); await page.click('.dc-acts .btn.primary'); await page.waitForSelector('.sheet', { state: 'detached', timeout: 30000 }); assert.ok(!asked.slice(before).some((u) => /\.(gb|gbc|gba|nes)$/.test(u))); await ctx.close();
});

test('Ask without an AI shows results; with one it searches again, links only what it found and keeps the chat', { timeout: 120000 }, async () => {
  let a = await open(); await a.page.click('.make-card:has-text("Ask and find")'); await a.page.waitForSelector('.sc-hello'); await snap(a.page, 'ask-empty');
  await a.page.fill('.sc-box textarea', 'mods for Celeste'); await a.page.click('.sc-box button[type=submit]'); await a.page.waitForSelector('.sc-hits'); await snap(a.page, 'ask-results');
  const text = await a.page.locator('.sc-it').innerText(); assert.match(text, /Snowy Peaks/); assert.match(text, /No AI is connected/); assert.equal(await a.page.locator('.sc-hits a').first().getAttribute('rel'), 'noopener noreferrer'); await a.ctx.close();
  a = await open({ ai: true }); const { page } = a; let n = 0; const bodies = [];
  await page.route('**/api/ai/chat', async (r) => { bodies.push(JSON.parse(r.request().postData())); const t = n++ === 0 ? 'Let me look.\n<look for="mods">celeste snow</look>' : 'Try **[Snowy Peaks](https://gamebanana.com/mods/1)**, new levels in the snow.\n\n- Needs your own copy of Celeste\n- Not [this](https://made-up.example/x)'; await r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: t }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n' }); });
  await page.click('.make-card:has-text("Ask and find")'); await page.fill('.sc-box textarea', 'which mod for celeste adds snow levels?'); await page.keyboard.press('Enter');
  await page.waitForSelector('.sc-it .rich a[href="https://gamebanana.com/mods/1"]', { timeout: 30000 }); await snap(page, 'ask-answer');
  assert.equal(bodies.length, 2); assert.match(JSON.stringify(bodies[1].messages), /Snowy Peaks \| https:\/\/gamebanana/); const html = await page.locator('.sc-it').innerHTML(); assert.doesNotMatch(html, /made-up|&lt;look/); assert.match(await page.locator('.sc-it .rich').innerText(), /Not this/);
  // An answer goes on while the sheet is closed.
  await page.unroute('**/api/ai/chat'); await page.route('**/api/ai/chat', async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Later answer' }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n' }); });
  await page.fill('.sc-box textarea', 'and another one?'); await page.keyboard.press('Enter'); await page.waitForSelector('.sc-it[aria-busy]'); await page.click('.sheet-x'); await page.waitForTimeout(300);
  await page.click('.make-card:has-text("Ask and find")'); await page.waitForSelector('.sc-it:has-text("Later answer")');
  await page.click('.sheet-x'); await page.click('.make-card:has-text("Ask and find")'); await page.waitForSelector('.sc-me'); assert.equal(await page.locator('.sc-me').count(), 2); await page.reload(); await page.waitForSelector('.make-card'); await page.click('.make-card:has-text("Ask and find")'); await page.waitForSelector('.sc-me'); await page.click('.sc-foot button:has-text("New chat")'); await page.waitForSelector('.sc-hello'); assert.deepEqual(a.errors, []); await a.ctx.close();
});
test('websites: listed by purpose, searchable, open in a new tab; the palette leads there', { timeout: 60000 }, async () => {
  const { ctx, page } = await open({ size: { width: 1280, height: 860 } }); await page.click('.make-card:has-text("Free games")'); await page.waitForSelector('.dc-card'); await snap(page, 'games-wide'); await page.click('.dc-tabs button:has-text("Websites")');
  assert.ok(await page.locator('.dc-site').count() > 35); await snap(page, 'sites-wide'); await page.fill('.dc-sites .dc-find input', 'romhack'); const n = await page.locator('.dc-site').count(); assert.ok(n > 0 && n < 12); assert.equal(await page.locator('.dc-site').first().getAttribute('target'), '_blank'); await ctx.close();
});
