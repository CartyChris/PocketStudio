// Regression test for hard-to-read text (reported 2026-12-19): the artifact's boot stylesheet hard-coded a dark-theme text
// colour on #pf-root, so every light theme showed near-white headings, labels and buttons on white (1.1:1).
// Renders the real artifact build in every theme, visits every view and the creative sheets, and fails on any visible text
// below WCAG AA. A negative control re-injects the old rule and expects the audit to catch it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { auditTheme, summarize, walker, PREF_KEY, engineFixtureDir } from '../audit/contrast-lib.mjs';
import { THEME_IDS } from '../audit/theme-ids.mjs';
const engineDir = await engineFixtureDir();   // also audits the Engine Lab with a real build and the Pack Editor open
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = join(root, 'dist-artifact');
const skip = !existsSync(join(dist, 'index.html')) && 'run npm run build:artifact first';
const PORT = 3244, URL0 = 'http://localhost:' + PORT + '/';
let server, browser;
before(async () => {
  if (skip) return;
  server = spawn(process.execPath, [join(root, 'tests', 'artifact', 'serve.mjs'), dist, String(PORT)], { stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

test('theme list in the test matches lib/core/themes.ts', { skip }, async () => {
  const { readFileSync } = await import('node:fs');
  const ids = [...readFileSync(join(root, 'lib', 'core', 'themes.ts'), 'utf8').matchAll(/\{ id: '([a-z]+)', name/g)].map((m) => m[1]);
  assert.deepEqual(THEME_IDS, ids, 'regenerate tests/audit/theme-ids.mjs');
});

for (const id of THEME_IDS) {
  test('no hard-to-read text in theme ' + id, { skip, timeout: 120000 }, async () => {
    const s = summarize(id, await auditTheme(browser, URL0, id, { engineDir }));
    assert.ok(s.checked > 300, 'the audit looked at only ' + s.checked + ' text nodes');
    const lines = s.bad.slice(0, 6).map((b) => `${b.ratio}:${b.need} ${b.where} ${b.sel} "${b.text}"`);
    assert.equal(s.bad.length, 0, s.bad.length + ' low-contrast texts:\n' + lines.join('\n'));
  });
}

test('negative control: the old hard-coded root colour is caught in a light theme', { skip, timeout: 60000 }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(([k]) => { localStorage.setItem(k, JSON.stringify({ theme: 'github' })); window.claude = { use: async () => null }; }, [PREF_KEY]);
  const page = await ctx.newPage();
  await page.goto(URL0); await page.waitForSelector('.forge-label');
  await page.evaluate(() => document.getElementById('pf-root').style.setProperty('color', '#e7eaf3', 'important'));   // what the old boot stylesheet did
  const r = await page.evaluate(walker);
  assert.ok(r.bad.length >= 10, 'the audit should flag the old bug heavily, flagged ' + r.bad.length);
  await ctx.close();
});
