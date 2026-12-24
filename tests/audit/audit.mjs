// Whole-app audit, used before and after changes:
//   node tests/audit/audit.mjs <baseUrl> <label> [--artifact]
// For every template: does it run, and what errors appear (page errors, console errors, studio console errors).
// For every main view and sheet, at phone and desktop width: axe-core accessibility violations.
// Also: time until the studio is usable, and JavaScript transferred on first load.
// Writes tests/.out/audit-<label>.json and prints a summary. Needs axe-core (npm i axe-core).
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [base, label = 'run'] = process.argv.slice(2);
const artifact = process.argv.includes('--artifact');
let axePath;
try { axePath = require.resolve('axe-core/axe.min.js'); } catch { axePath = process.env.AXE_PATH; }
if (!axePath) { console.error('axe-core not found: run `npm i --no-save axe-core` or set AXE_PATH=/path/to/axe.min.js'); process.exit(2); }
const axe = readFileSync(axePath, 'utf8');
const TEMPLATES = ['Blank page', 'React + TypeScript', 'Canvas arcade', '3D scene (three.js)', 'Python playground', 'Responsive dashboard', 'To-do app', 'Multi-file site', 'NES homebrew + AI mod', 'GBA homebrew + mod', 'Game builds & ROMs'];
// Hosts this machine cannot reach; failures to them are environmental, not app defects.
const OFFLINE = /esm\.sh|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com|openrouter\.ai|cdn\.emulatorjs\.org/;

const browser = await chromium.launch();
async function context(viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: viewport.width < 600, isMobile: viewport.width < 600 });
  if (artifact) await ctx.addInitScript(() => {
    const sample = Object.assign(async () => ({ text: 'ok' }), { limits: async () => ({ maxPromptBytes: 262144 }) });
    window.claude = { use: async (n) => (n === 'sample' ? sample : n === 'downloads' ? { save: async () => ({}) } : null) };
  });
  return ctx;
}
function watch(page) {
  const errs = [];
  page.on('pageerror', (e) => errs.push({ kind: 'pageerror', text: e.message.slice(0, 300) }));
  page.on('console', (m) => { if (m.type() === 'error') errs.push({ kind: 'console', text: m.text().slice(0, 300) }); });
  page.on('requestfailed', (r) => errs.push({ kind: 'request', text: (r.failure()?.errorText || '') + ' ' + r.url().slice(0, 160) }));
  page.on('response', (r) => { if (r.status() >= 400) errs.push({ kind: 'http' + r.status(), text: r.url().slice(0, 160) }); });
  return errs;
}
const real = (errs) => errs.filter((e) => !OFFLINE.test(e.text) && !/ERR_ABORTED|net::ERR_FAILED.*vendor\/pf-core/.test(e.text) && !(e.kind === 'http404' && /pf-core\.wasm/.test(e.text)));

const report = { base, label, artifact, templates: [], a11y: [], load: null };

// ----- load
{
  const ctx = await context({ width: 1280, height: 800 });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto(base);
  await page.waitForSelector('.forge-label', { timeout: 60000 });
  const ready = Date.now() - t0;
  const js = await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /\.m?js(\?|$)/.test(e.name)).reduce((n, e) => n + (e.transferSize || e.encodedBodySize || 0), 0));
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return n ? Math.round(n.domContentLoadedEventEnd) : 0; });
  report.load = { readyMs: ready, domContentLoadedMs: nav, jsBytes: js };
  await ctx.close();
}

// ----- templates
for (const t of TEMPLATES) {
  const ctx = await context({ width: 1280, height: 800 });
  const page = await ctx.newPage();
  const errs = watch(page);
  await page.goto(base);
  await page.waitForSelector('.forge-label', { timeout: 60000 });
  await page.click('.tpl:has-text("' + t + '")');
  await page.waitForTimeout(t.includes('homebrew') || t.includes('Python') || t.includes('Game builds') ? 16000 : 7000);
  if (!(await page.locator('.pane-preview').isVisible())) await page.click('.nav-btn:has-text("Preview")').catch(() => {});
  const status = await page.locator('.pane-preview .status, .pane-preview [class*=status]').first().innerText().catch(() => '');
  const studio = await page.evaluate(() => (window.PocketStudio?.logs?.() || []).filter((l) => /^(error|warn)/.test(l)).slice(0, 12));
  const body = await page.frameLocator('.pane-preview iframe.frame').locator('body').innerText({ timeout: 3000 }).catch(() => '');
  report.templates.push({ template: t, status, studio, preview: body.slice(0, 160).replace(/\s+/g, ' '), errors: real(errs), offline: errs.filter((e) => OFFLINE.test(e.text)).length });
  await page.screenshot({ path: join(root, 'tests', '.out', 'audit-' + label + '-' + t.replace(/\W+/g, '_') + '.png') });
  await ctx.close();
}

// ----- accessibility, per view and width
const VIEWS = [
  ['Projects', async (p) => p.click('.nav-btn:has-text("Projects")')],
  ['Code', async (p) => { await p.click('.nav-btn:has-text("Code")'); await p.waitForTimeout(1500); }],
  ['Preview', async (p) => { await p.click('.nav-btn:has-text("Preview")'); await p.waitForTimeout(1500); }],
  ['AI', async (p) => p.click('.nav-btn:has-text("AI")')],
  ['Terminal', async (p) => p.click('.nav-btn:has-text("Terminal")')],
  ['Settings', async (p) => { const n = p.locator('.nav-btn:has-text("Settings"):visible'); if (await n.count()) await n.click(); else await p.click('.top [aria-label="Settings"]'); }],
  ['ROM Lab', async (p) => { await p.click('.nav-btn:has-text("Preview")'); await p.click('.emubar button:has-text("ROM Lab")'); await p.waitForTimeout(600); }],
  ['Models sheet', async (p) => { await p.click('.nav-btn:has-text("AI")'); if (await p.locator('.model-btn').count()) { await p.click('.model-btn'); await p.waitForTimeout(600); } }]
];
for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  const ctx = await context(vp);
  const page = await ctx.newPage();
  await page.goto(base);
  await page.waitForSelector('.forge-label', { timeout: 60000 });
  await page.click('.tpl:has-text("NES homebrew")');
  await page.waitForTimeout(6000);
  await page.evaluate(axe);
  for (const [name, go] of VIEWS) {
    await page.keyboard.press('Escape').catch(() => {});
    try { await go(page); } catch (e) { report.a11y.push({ view: name, width: vp.width, error: 'could not open: ' + e.message.slice(0, 120) }); continue; }
    await page.waitForTimeout(400);
    const res = await page.evaluate(async () => {
      const r = await window.axe.run(document, { resultTypes: ['violations'], rules: { 'region': { enabled: false } } });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, sample: v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\n').slice(1, 2).join('')) }));
    });
    // Horizontal overflow of the page body is a layout defect at any width.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    report.a11y.push({ view: name, width: vp.width, overflow, violations: res });
    if (vp.width < 600) await page.screenshot({ path: join(root, 'tests', '.out', 'audit-' + label + '-m-' + name.replace(/\W+/g, '_') + '.png') });
  }
  await ctx.close();
}
await browser.close();

mkdirSync(join(root, 'tests', '.out'), { recursive: true });
writeFileSync(join(root, 'tests', '.out', 'audit-' + label + '.json'), JSON.stringify(report, null, 1));
console.log('LOAD', JSON.stringify(report.load));
for (const t of report.templates) console.log('TPL', t.template, '|', t.status, '| errors:', t.errors.length, '| offline:', t.offline, '| studio:', t.studio.length, t.errors.slice(0, 3).map((e) => e.kind + ' ' + e.text).join(' ;; '), t.studio.slice(0, 3).join(' ;; '));
const tally = {};
for (const a of report.a11y) for (const v of a.violations || []) { const k = v.impact + ' ' + v.id; tally[k] = (tally[k] || 0) + v.nodes; }
console.log('A11Y', JSON.stringify(tally));
for (const a of report.a11y) if (a.error || a.overflow > 0) console.log('VIEW', a.view, a.width, a.error || 'overflow ' + a.overflow);
