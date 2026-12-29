// Nothing gets lost, against `next start` (run `npm run build` first): recently deleted, the same project in two tabs,
// storage that runs full, and a backup of the whole studio, on a phone and a laptop.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onFail } from '../onfail.mjs';
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3260, URL0 = 'http://localhost:' + PORT, PHONE = { width: 390, height: 844 }, LAPTOP = { width: 1366, height: 768 };
let server, browser;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });
onFail(() => browser, 'safekeeping');
async function context(viewport = LAPTOP) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600, acceptDownloads: true });
  await ctx.addInitScript(() => {
    try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', '{"aiAgent":false,"warnLeave":false}'); } catch { /* a sandboxed preview frame */ }
    // Tests can make storage "full" with window.__full = true.
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...a) { if (window.__full) throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a); };
  });
  return ctx;
}
async function open(ctx) { const page = await ctx.newPage(); await page.goto(URL0); await page.waitForSelector('.forge-label', { state: 'attached' }); await page.waitForSelector('.splash', { state: 'detached' }); return page; }
async function blank(page, name = 'Blank page') { await page.click('.nav-btn:has-text("Projects")'); await page.click('.tpl:has-text("Blank page")'); await page.waitForFunction((n) => document.querySelector('.brand-name')?.textContent === n, name); await page.waitForSelector('.save-dot.saved'); }
const text = (page, path = 'index.html') => page.evaluate((p) => window.PocketStudio.file(p), path);
const write = (page, t, path = 'index.html') => page.evaluate(([p, x]) => window.PocketStudio.setFile(p, x), [path, t]);
const hasText = (page, t, path = 'index.html') => page.waitForFunction(([p, x]) => window.PocketStudio.file(p) === x, [path, t], { timeout: 10000 });
/** Reads or changes stored projects directly. `change` is merged into every record. */
const stored = (page, change = null) => page.evaluate((more) => new Promise((ok, no) => {
  const r = indexedDB.open('pocketforge-cloud'); r.onerror = () => no(r.error);
  r.onsuccess = () => { const t = r.result.transaction(['projects'], more ? 'readwrite' : 'readonly'), s = t.objectStore('projects'), g = s.getAll(); let out; g.onsuccess = () => { out = g.result; if (more) out.forEach((p) => s.put({ ...p, ...more })); }; t.oncomplete = () => { r.result.close(); ok(out); }; };
}), change);
/** Nothing sticks out sideways, and every visible button in `box` is on the screen. */
async function fits(page, box) {
  const bad = await page.evaluate((sel) => {
    const out = []; if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
    for (const e of document.querySelectorAll(sel + ', ' + sel + ' button')) { const r = e.getBoundingClientRect(); if (r.width && (r.left < -0.5 || r.right > innerWidth + 0.5)) out.push((e.textContent || e.className).slice(0, 40) + ' ' + Math.round(r.left) + '..' + Math.round(r.right)); if (e.tagName === 'BUTTON' && r.height && r.height < 40 && matchMedia('(pointer: coarse)').matches && !e.closest('.sheet-head')) out.push('small: ' + e.textContent + ' ' + r.height); }
    return out;
  }, box);
  assert.deepEqual(bad, []);
}
async function remove(page, name) {
  await page.click('.nav-btn:has-text("Projects")');
  await page.click(`[aria-label="Actions for ${name}"]`);
  await page.click('.menu button:has-text("Delete")');
  await page.waitForSelector('.toast:has-text("Moved")');
}

for (const [label, size] of [['phone', PHONE], ['laptop', LAPTOP]]) test(label + ': a deleted project can be undone, restored later, or removed for good', { timeout: 90000 }, async () => {
  const ctx = await context(size), page = await open(ctx);
  await blank(page); await write(page, 'precious'); await page.waitForSelector('.save-dot.saved');
  await remove(page, 'Blank page');
  assert.equal(await page.locator('.prow').count(), 0);
  await page.click('.toast button:has-text("Undo")');
  await page.waitForSelector('.brand-name:has-text("Blank page")'); assert.equal(await text(page), 'precious');
  await page.click('.nav-btn:has-text("Code")'); await page.waitForSelector('.pane-code .view-line:has-text("precious"), .pane-code .cm-line:has-text("precious")');   // the editor is back too
  await remove(page, 'Blank page');
  await page.click('.pane-projects .safe-row:has-text("Recently deleted (1)")');
  await page.waitForSelector('.trash li'); assert.match(await page.locator('.trash li').innerText(), /30 days left/); await fits(page, '.sheet');
  await page.click('[aria-label="Restore Blank page"]');
  await page.waitForSelector('.sheet:has-text("Nothing here")'); await page.click('.sheet-x');
  await page.click('.prow'); await page.waitForSelector('.brand-name:has-text("Blank page")'); assert.equal(await text(page), 'precious');
  await remove(page, 'Blank page');
  await page.click('.pane-projects .safe-row'); await page.click('[aria-label="Delete Blank page now"]');
  await page.click('.dialog button:has-text("Delete for good")');
  await page.waitForSelector('.sheet:has-text("Nothing here")');
  assert.deepEqual(await stored(page), []);
  await ctx.close();
});

test('two tabs: a clean tab follows, two edited tabs lose nothing', { timeout: 120000 }, async () => {
  const ctx = await context(), one = await open(ctx); await blank(one);
  const two = await open(ctx); await two.waitForSelector('.brand-name:has-text("Blank page")');
  await write(one, 'from one'); await hasText(two, 'from one');
  assert.equal(await two.locator('.sheet').count(), 0, 'no question when there is nothing to choose');
  await write(two, 'from two'); await hasText(one, 'from two');
  // Both change it at the same moment: the first save wins, the other tab asks.
  const clash = async (a, b) => {
    await Promise.all([write(one, a), write(two, b)]);
    const loser = await Promise.any([one, two].map((p) => p.waitForSelector('.sheet:has-text("Changed in two tabs")', { timeout: 15000 }).then(() => p)));
    const winner = loser === one ? two : one, mine = loser === one ? a : b, theirs = loser === one ? b : a;
    await loser.waitForSelector('.savebar'); assert.ok(await loser.locator('.save-dot.error').count());
    assert.equal(await text(loser), mine); assert.equal(await text(winner), theirs); assert.equal((await stored(loser)).find((p) => p.name === 'Blank page').files['index.html'], theirs, 'the first save was not overwritten');
    return { loser, winner, mine, theirs };
  };
  let r = await clash('A1', 'B1'); await fits(r.loser, '.sheet');
  await r.loser.click('.safe-choice:has-text("Use mine")');
  await hasText(r.winner, r.mine); await r.loser.waitForSelector('.savebar', { state: 'detached' });
  await r.loser.click('.nav-btn:has-text("Code")'); await r.loser.click('[aria-label="More file actions"]'); await r.loser.click('.menu button:has-text("History")');
  await r.loser.waitForSelector('.tl-label:has-text("The other tab\'s version")'); await r.loser.click('.sheet-x');
  r = await clash('A2', 'B2');
  await r.loser.click('.safe-choice:has-text("Use the other tab")'); await hasText(r.loser, r.theirs);
  r = await clash('A3', 'B3');
  await r.loser.click('.safe-choice:has-text("Keep both")');
  await r.loser.waitForSelector('.brand-name:has-text("Blank page (this tab)")');
  assert.equal(await text(r.loser), r.mine); assert.equal(await text(r.winner), r.theirs);
  const all = await stored(r.loser); assert.deepEqual(Object.fromEntries(all.map((p) => [p.name, p.files['index.html']])), { 'Blank page': r.theirs, 'Blank page (this tab)': r.mine });
  // Both go on without getting in each other's way.
  await write(r.loser, 'x'); await write(r.winner, 'y'); await r.loser.waitForSelector('.save-dot.saved'); await r.winner.waitForSelector('.save-dot.saved');
  assert.equal(await r.loser.locator('.savebar').count() + await r.winner.locator('.savebar').count(), 0);
  // Deleting it in one tab closes it in the other, with a way back.
  await remove(r.winner, 'Blank page (this tab)');
  await r.loser.click('.toast button:has-text("Restore")'); await r.loser.waitForSelector('.brand-name:has-text("Blank page (this tab)")');
  await ctx.close();
});

for (const [label, size] of [['phone', PHONE], ['laptop', LAPTOP]]) test(label + ': full storage stays visible, lets the work out, and stops steps that need a checkpoint', { timeout: 90000 }, async () => {
  const ctx = await context(size), page = await open(ctx); await blank(page);
  await page.evaluate(() => { window.__full = true; });
  await write(page, 'not stored yet');
  await page.waitForSelector('.savebar:has-text("Storage is full")'); await fits(page, '.savebar');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('.savebar button:has-text("Download ZIP")')]);
  assert.equal(d.suggestedFilename(), 'Blank-page.zip');
  await page.click('.nav-btn:has-text("Code")'); await page.click('[aria-label="More file actions"]'); await page.click('.menu button:has-text("Delete file")');
  await page.click('.dialog button:has-text("Delete")');
  await page.waitForSelector('.dialog:has-text("No checkpoint could be saved")'); await page.click('.dialog button:has-text("Cancel")');
  assert.equal(await text(page), 'not stored yet', 'the file is still there');
  await write(page, 'still typing'); await page.waitForFunction(() => document.querySelector('.save-dot')?.classList.contains('error'));
  await page.evaluate(() => { window.__full = false; });
  await page.click('.savebar button:has-text("Try again")');
  await page.waitForSelector('.savebar', { state: 'detached' }); await page.waitForSelector('.save-dot.saved');
  assert.equal((await stored(page))[0].files['index.html'], 'still typing');
  await ctx.close();
});

test('backup: one file brings everything back in another browser; the reminder and Duplicate', { timeout: 120000 }, async () => {
  const ctx = await context(), page = await open(ctx);
  for (const n of ['', ' 2', ' 3']) await blank(page, 'Blank page' + n);
  await write(page, 'third'); await page.waitForSelector('.save-dot.saved');
  await stored(page, { createdAt: Date.now() - 20 * 86400000, chat: [{ role: 'user', content: 'hello', at: 1 }], kv: { best: '7' } });
  await page.reload(); await page.waitForSelector('.splash', { state: 'detached' });
  await page.click('.nav-btn:has-text("Projects")'); await page.waitForSelector('.safe-nudge:has-text("No backup yet")');
  await page.click('.safe-nudge button:has-text("Back up")');
  await page.waitForSelector('.pane-settings button:has-text("Back up everything")');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Back up everything")')]);
  assert.match(d.suggestedFilename(), /^pocketstudio-backup-\d{4}-\d\d-\d\d\.zip$/); const file = join(root, 'tests', '.out', 'backup-e2e.zip'); await d.saveAs(file);   // the download itself goes when its browser context closes
  await page.waitForSelector('.pane-settings:has-text("Last backup: today")');
  await page.click('.nav-btn:has-text("Projects")'); assert.equal(await page.locator('.safe-nudge').count(), 0);
  await page.click('[aria-label="Actions for Blank page 2"]'); await page.click('.menu button:has-text("Duplicate")'); await page.waitForSelector('.pname:has-text("Blank page 2 copy")');
  const twin = (await stored(page)).find((p) => p.name === 'Blank page 2 copy'); assert.equal(twin.chat[0].content, 'hello'); assert.equal(twin.kv.best, '7');
  await ctx.close();

  const ctx2 = await context(PHONE), p2 = await open(ctx2), into = async () => {
    await p2.click('.top [aria-label="Settings"]'); await p2.waitForSelector('.pane-settings button:has-text("Restore a backup")');
    await p2.setInputFiles('input[aria-label="Backup file"]', file); await p2.click('.dialog button:has-text("Restore")'); await p2.waitForSelector('.report li');
    return p2.locator('.report').innerText();
  };
  assert.match(await into(), /Brought in: .*Blank page/); await fits(p2, '.pane-settings .safe');
  await p2.click('.nav-btn:has-text("Projects")'); assert.equal(await p2.locator('.prow').count(), 3);
  await p2.click('.prow:has-text("Blank page 3")'); await hasText(p2, 'third');
  assert.match(await into(), /Already here, skipped/); assert.equal((await stored(p2)).length, 3);
  // A file that is not a backup changes nothing.
  await p2.setInputFiles('input[aria-label="Backup file"]', { name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('nope') });
  await p2.waitForSelector('.toast:has-text("Nothing was restored")'); assert.equal((await stored(p2)).length, 3);
  await ctx2.close();
});
