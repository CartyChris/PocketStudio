// The artifact on phones: every control of every screen can be reached with a finger, nothing scrolls sideways,
// the touch buttons of a running game do not cover each other, and a phone held sideways leaves the height to the game.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), dist = join(root, 'dist-artifact'), PORT = 3243, URL0 = 'http://localhost:' + PORT + '/';
const skip = !existsSync(join(dist, 'index.html')) && 'run npm run build:artifact first';
let server, browser;
before(async () => {
  if (skip) return;
  server = spawn(process.execPath, [join(root, 'tests', 'artifact', 'serve.mjs'), dist, String(PORT)], { stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

/** Controls that stick out of the screen, unless they sit in something a finger can scroll sideways; and the page itself scrolling sideways. */
const cut = () => {
  const W = screen.width, out = [];
  const sideways = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return true; return false; };
  for (const e of document.querySelectorAll('button, a[href], select, input:not([type=hidden]), textarea, summary')) {
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if ((r.right > W + 1 || r.left < -1) && !sideways(e)) out.push((e.getAttribute('aria-label') || e.innerText || e.tagName).trim().slice(0, 30) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
  }
  if (document.documentElement.scrollWidth > W + 1) out.push('the page is ' + document.documentElement.scrollWidth + ' wide'); return out;
};
async function phone(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true }), p = await ctx.newPage(), found = [];
  await p.goto(URL0); await p.waitForSelector('.forge-label', { timeout: 30000 });
  return { ctx, p, found, say: async (name) => { await p.waitForTimeout(300); for (const x of await p.evaluate(cut)) found.push(`${width}px ${name}: ${x}`); },
    nav: (t) => p.locator('.nav-btn:visible', { hasText: t }).first().click(),
    game: async (chip, card) => { await p.click('.st-open'); await p.locator('.st-tabs .chip', { hasText: new RegExp('^' + chip + '$') }).click(); await p.locator('.st-card', { hasText: card }).click(); await p.locator('.stage-wait').waitFor({ state: 'attached', timeout: 10000 }); await p.locator('.stage-wait').waitFor({ state: 'detached', timeout: 90000 }); await p.frameLocator('.pane-preview iframe.frame').locator('#pp-stage canvas').waitFor({ timeout: 20000 }); await p.waitForTimeout(700); } };
}
/** Touch buttons (and the picture) whose shapes overlap. Round buttons are measured as circles. */
const overlaps = (withPicture) => {
  const q = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility()).map((e) => { const r = e.getBoundingClientRect(); return { n: e.textContent.trim() || e.id || 'picture', round: getComputedStyle(e).borderRadius === '50%', l: r.left, t: r.top, r: r.right, b: r.bottom, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, d: r.width / 2 }; });
  const a = [...q('#pp-pad [data-b]'), ...q('#pp-dpad'), ...(withPicture ? q('#pp-stage canvas') : [])], hit = [];
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) { const x = a[i], y = a[j]; if (x.round && y.round ? Math.hypot(x.x - y.x, x.y - y.y) < x.d + y.d - 1 : Math.min(x.r, y.r) - Math.max(x.l, y.l) > 1 && Math.min(x.b, y.b) - Math.max(x.t, y.t) > 1) hit.push(x.n + ' over ' + y.n); }
  return { hit, height: innerHeight, dpad: Math.round(document.querySelector('#pp-dpad').getBoundingClientRect().width) };
};
const inGame = (p, arg) => p.frames().find((f) => f.parentFrame() === p.mainFrame()).evaluate(overlaps, arg);

for (const width of [320, 390, 430]) test(`every control can be reached at ${width} px`, { skip, timeout: 180000 }, async () => {
  const { ctx, p, found, say, nav, game } = await phone(width, 780);
  await say('home'); await p.click('.st-open'); await say('console games'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await game('NES', 'Ledge Leaper'); await say('preview');
  await p.locator('[aria-label="Preview options"]').click({ timeout: 4000 }); await say('preview options'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  for (const t of ['Code', 'AI', 'Terminal']) { await nav(t); await p.waitForTimeout(t === 'Code' ? 900 : 100); await say(t); }
  await nav('AI'); await p.locator('.model-btn').click(); await say('model list'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.locator('[aria-label="Settings"]:visible').first().click(); await say('settings');
  await nav('Projects'); await p.click('.tpl:has-text("NES homebrew")'); await p.waitForTimeout(2500); await say('ROM preview');
  await p.locator('.emubar button', { hasText: 'ROM Lab' }).click(); await p.waitForTimeout(600); await say('ROM Lab'); assert.ok(await p.locator('.sheet .seg button').count() >= 5);
  for (const t of await p.locator('.sheet .seg button').all()) { await t.click({ timeout: 3000 }); await say('ROM Lab, ' + await t.innerText()); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); await nav('Projects');
  for (const name of ['Game to HTML file', 'Sound Lab', 'Game engines', 'Pixel Studio']) { await p.locator('button', { hasText: name }).first().click({ timeout: 4000 }); await p.waitForTimeout(500); await say(name); await p.locator('.sheet [aria-label="Close"]:visible, [aria-label="Close"]:visible').first().click(); await p.waitForTimeout(300); }
  assert.deepEqual(found, []); await ctx.close();
});

test('touch buttons and the picture never cover each other upright; sideways the game gets the height', { skip, timeout: 240000 }, async () => {
  const { ctx, p, nav, game } = await phone(390, 700);
  for (const [chip, card] of [['NES', 'Ledge Leaper'], ['SNES', 'Crag Caper'], ['Genesis', 'Cinder Sprint']]) {
    await game(chip, card); const o = await inGame(p, true); assert.deepEqual(o.hit, [], chip); assert.ok(o.dpad >= 100, chip + ' direction pad ' + o.dpad); await nav('Projects');
  }
  await game('SNES', 'Crag Caper'); await p.setViewportSize({ width: 780, height: 390 }); await p.waitForTimeout(900);
  const o = await inGame(p, false); assert.deepEqual(o.hit, []); assert.ok(o.height > 320, 'height for the game: ' + o.height); assert.deepEqual(await p.evaluate(cut), []);
  await ctx.close();
});
