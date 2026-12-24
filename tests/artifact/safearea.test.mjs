// Regression test for the blank band at the top of the Claude artifact on iPhone (reported 2026-12-11).
// Claude's mobile viewer lays the page out below its own toolbar but still reports the phone's safe-area
// insets to the page (measured from the screenshot: ~116pt top, ~35pt bottom). Honouring them double-counts
// and pushes the studio header down by a whole toolbar's height. The artifact build therefore ignores the
// insets (scripts/build-artifact.mjs). This test emulates those insets with Chromium's safe-area override and
// checks the header and the nav stay compact; a negative control re-applies the insets to prove the check
// can see the bug.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = join(root, 'dist-artifact');
const skip = !existsSync(join(dist, 'index.html')) && 'run npm run build:artifact first';
const PORT = 3243, URL0 = 'http://localhost:' + PORT + '/';
const INSETS = { top: 116, bottom: 35, left: 0, right: 0 };
let server, browser;

before(async () => {
  if (skip) return;
  server = spawn(process.execPath, [join(root, 'tests', 'artifact', 'serve.mjs'), dist, String(PORT)], { stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

async function phone() {
  // 420 x 756: the page area the iPhone viewer gave the artifact in the screenshot (below the host toolbar).
  const ctx = await browser.newContext({ viewport: { width: 420, height: 756 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { window.claude = { use: async () => null }; });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: INSETS });
  await page.goto(URL0);
  await page.waitForSelector('.forge-label', { timeout: 30000 });
  return { page, ctx };
}
const measure = (page) => page.evaluate(() => {
  const r = (s) => document.querySelector(s).getBoundingClientRect();
  const top = r('.top'), nav = r('.nav'), app = r('.app'), brand = r('.brand');
  return { topH: top.height, brandTop: brand.top, navH: nav.height, navBottom: nav.bottom, appTop: app.top, appBottom: app.bottom, vh: innerHeight, overflowX: document.documentElement.scrollWidth - innerWidth };
});

test('with iPhone safe-area insets the header and nav stay compact and the studio fills the page', { skip }, async () => {
  const { page, ctx } = await phone();
  const m = await measure(page);
  assert.ok(m.topH <= 72, 'header is ' + m.topH + 'px tall (a blank band means the insets were double-counted)');
  assert.ok(m.brandTop <= 16, 'brand row starts ' + m.brandTop + 'px from the top');
  assert.ok(m.navH <= 66, 'nav is ' + m.navH + 'px tall');
  assert.equal(Math.round(m.appTop), 0, 'studio starts at the top of the page');
  assert.equal(Math.round(m.appBottom), m.vh, 'studio reaches the bottom of the page');
  assert.equal(Math.round(m.navBottom), m.vh, 'nav sits on the bottom edge');
  assert.ok(m.overflowX <= 0, 'no sideways scrolling');
  await page.screenshot({ path: join(root, 'tests', '.out', 'artifact-iphone-insets.png') }).catch(() => {});
  await ctx.close();
});

test('negative control: honouring the insets brings the band back, so the check above can fail', { skip }, async () => {
  const { page, ctx } = await phone();
  await page.evaluate(() => {
    const s = document.documentElement.style;
    s.setProperty('--safe-t', 'env(safe-area-inset-top)', 'important');
    s.setProperty('--safe-b', 'env(safe-area-inset-bottom)', 'important');
  });
  const m = await measure(page);
  assert.ok(m.topH >= 116 + 56, 'with the insets honoured the header grows to ' + m.topH + 'px');
  assert.ok(m.navH >= 35 + 54, 'with the insets honoured the nav grows to ' + m.navH + 'px');
  await ctx.close();
});
