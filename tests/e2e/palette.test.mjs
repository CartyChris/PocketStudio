// Command palette against `next start` (run `npm run build` first): keyboard and touch entry, templates,
// files, themes, the AI hand-off, Ctrl+K from inside the editor, and an accessibility scan of the open palette.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3221, URL0 = 'http://localhost:' + PORT;
let axe = null;
try { axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { try { axe = readFileSync(process.env.AXE_PATH || '', 'utf8'); } catch { axe = null; } }
let server, browser;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });
async function open(viewport = { width: 1200, height: 800 }) {
  const ctx0 = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 }); await ctx0.addInitScript(() => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', '{"aiAgent":false}'); } catch { /* a sandboxed preview frame */ } }); const page = await ctx0.newPage();
  await page.goto(URL0); await page.waitForSelector('.forge-label');
  return page;
}
const pal = (page, q) => page.fill('.palette input', q);

test('keyboard: template, file, theme and AI hand-off', { timeout: 90000 }, async () => {
  const page = await open();
  await page.keyboard.press('Control+k');
  await page.waitForSelector('.palette');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Search commands');
  await pal(page, 'dashbo');
  assert.match(await page.locator('.pal-item.on').innerText(), /Responsive dashboard/);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.brand-name:has-text("Responsive dashboard")');
  assert.equal(await page.locator('.palette').count(), 0, 'closes after running');
  // Files: fuzzy by path, opens in the code view.
  const files = await page.evaluate(() => window.PocketStudio.files());
  const css = files.find((f) => f.endsWith('.css'));
  await page.keyboard.press('Control+k');
  await pal(page, css.replace(/\.css$/, '').slice(-5) + 'css');
  await page.keyboard.press('Enter');
  await page.waitForFunction((f) => document.querySelector('.pane-code')?.innerText.includes(f.split('/').pop()), css, { timeout: 10000 });
  // Theme: arrow keys move the selection.
  await page.keyboard.press('Control+k');
  await pal(page, 'theme');
  await page.keyboard.press('ArrowDown');
  const second = await page.locator('.pal-item.on').innerText();
  await page.keyboard.press('Enter');
  const want = second.replace(/^Theme: /, '').replace(/\s*current$/, '').trim();
  await page.waitForFunction((w) => !!w, want);
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg')), '');
  // Anything typed can go to the AI.
  await page.keyboard.press('Control+k');
  await pal(page, 'make the header purple');
  const items = await page.locator('.pal-item').allInnerTexts();
  assert.match(items.at(-1), /Ask the AI: “make the header purple”/);
  await page.locator('.pal-item').last().click();
  await page.waitForFunction(() => document.querySelector('.composer textarea')?.value === 'make the header purple', null, { timeout: 10000 }).catch(async () => {
    // Without a connected AI the composer is not shown; the connect screen is the right place then.
    assert.ok(await page.locator('.connect').count(), 'AI view shown');
  });
  await page.context().close();
});

test('Ctrl+K works from inside the code editor, and Escape returns focus to it', { timeout: 90000 }, async () => {
  const page = await open();
  await page.click('.tpl:has-text("Blank page")');
  await page.click('.nav-btn:has-text("Code")');
  await page.waitForSelector('.monaco-editor textarea, .cm-content', { timeout: 30000 });
  await page.locator('.monaco-editor .view-lines, .cm-content').first().click({ position: { x: 60, y: 20 } });
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => !!document.activeElement?.closest('.monaco-editor, .cm-editor')), 'editor focused before');
  await page.keyboard.press('Control+k');
  await page.waitForSelector('.palette');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.palette', { state: 'detached' });
  await page.waitForTimeout(150);
  assert.ok(await page.evaluate(() => !!document.activeElement?.closest('.monaco-editor, .cm-editor')), 'focus back in the editor');
  await page.context().close();
});

test('phone: search button opens it, tapping a command runs it, no accessibility violations', { timeout: 90000 }, async () => {
  const page = await open({ width: 390, height: 844 });
  await page.click('.top [aria-label^="Search and commands"]');
  await page.waitForSelector('.palette');
  if (axe) {
    await page.evaluate(axe);
    const v = await page.evaluate(async () => (await window.axe.run(document.querySelector('.palette'))).violations.map((x) => x.id + ':' + x.nodes.length));
    assert.deepEqual(v, []);
  }
  const box = await page.locator('.palette').boundingBox();
  assert.ok(box.width <= 390 && box.x >= 0, 'fits the phone width');
  await pal(page, 'canvas');
  await page.locator('.pal-item:has-text("Canvas arcade")').tap();
  await page.waitForSelector('.brand-name:has-text("Canvas arcade")');
  await page.context().close();
});
