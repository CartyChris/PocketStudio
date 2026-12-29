// Sharing against `next start` (run `npm run build` first): a link made on a laptop and opened on a phone-sized page
// (refused, then accepted, never run by itself), keys kept out, broken links, and saving to GitHub.
// api.github.com is answered by this file: no request leaves the machine, and the token is made up.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import { onFail } from '../onfail.mjs';
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3266, URL0 = 'http://localhost:' + PORT;
let axe = null;
try { axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { try { axe = readFileSync(process.env.AXE_PATH || '', 'utf8'); } catch { axe = null; } }
let server, browser;
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
onFail(() => browser, 'share');
after(async () => { await browser?.close(); server?.kill(); });
const LAPTOP = { width: 1366, height: 768 }, PHONE = { width: 390, height: 844 };
async function open(viewport, { url = URL0, prefs = { aiAgent: false } } = {}) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL0 });
  await ctx.addInitScript((p) => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', p); } catch { /* a sandboxed preview frame */ } }, JSON.stringify(prefs));
  const page = await ctx.newPage(); await page.goto(url); await page.waitForSelector('.forge-label', { state: 'attached' });
  return page;
}
const blank = async (page) => { await page.click('.tpl:has-text("Blank page")'); await page.waitForSelector('.brand-name:has-text("Blank page")'); await page.click('.nav-btn:has-text("Code")'); await page.waitForSelector('.save-dot.saved'); };
const share = async (page) => { await page.click('.top [aria-label="Share project"]'); await page.waitForSelector('[role="dialog"][aria-label="Share project"]'); };
const fits = async (page, what) => {
  await page.evaluate(() => Promise.all(document.querySelector('.sheet').getAnimations().map((a) => a.finished)));      // it slides in from below
  const r = await page.evaluate(() => { const s = document.querySelector('.sheet'), b = s.getBoundingClientRect(), y = s.querySelector('.sheet-body'); return { left: b.left, right: innerWidth - b.right, bottom: innerHeight - b.bottom, over: y.scrollWidth - y.clientWidth, page: document.documentElement.scrollWidth - innerWidth }; });
  assert.ok(r.left >= 0 && r.right >= 0 && r.bottom >= -1 && r.over <= 0 && r.page <= 0, what + ' fits: ' + JSON.stringify(r));
};
const scan = async (page, what) => {
  if (!axe) return;
  await page.evaluate(axe);
  assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document.querySelector('.sheet'))).violations.map((x) => x.id + ':' + x.nodes.map((n) => n.target).join(' '))), [], what);
};

test('a link made on the laptop opens on the phone, only after a yes, and runs only after Run', { timeout: 120000 }, async () => {
  const a = await open(LAPTOP); await blank(a);
  assert.ok(await a.evaluate(() => window.PocketStudio.setFile('index.html', '<title>x</title><h1 id="mark">Shared by a test</h1>')));
  await share(a);
  await a.waitForSelector('.sh-size:has-text("works everywhere")');
  assert.ok(await a.locator('.sh-qr').isVisible()); assert.ok(await a.locator('.sh-qr').evaluate(async (i) => { await i.decode(); return i.naturalWidth > 0; }), 'the code is a picture');
  await fits(a, 'laptop'); await scan(a, 'share sheet');
  await a.click('.sh button:has-text("Copy link")'); await a.waitForSelector('.toast:has-text("Link copied")');
  const link = await a.evaluate(() => navigator.clipboard.readText());
  assert.ok(link.startsWith(URL0 + '/#s=1.'), link.slice(0, 60));

  // "Run on every edit" is on for this person, and still nothing runs by itself.
  const b = await open(PHONE, { url: link, prefs: { aiAgent: false, autoRun: true } });
  const sheet = b.locator('[role="dialog"][aria-label="Shared project"]');
  await sheet.waitFor(); assert.match(await sheet.innerText(), /Someone shared Blank page: 1 file/); assert.match(await sheet.innerText(), /index\.html/);
  assert.equal(await b.evaluate(() => location.hash), '', 'the project is out of the address');
  await b.waitForFunction(() => document.activeElement?.textContent === 'Not now');      // so a stray Enter refuses
  await fits(b, 'phone'); await scan(b, 'shared project sheet');
  await sheet.locator('button:has-text("Not now")').tap(); await sheet.waitFor({ state: 'detached' });
  assert.equal(await b.locator('.plist li').count(), 0, 'nothing was kept');
  await b.evaluate((h) => { location.hash = h; }, link.slice(link.indexOf('#')));      // the same link again, in the open page
  await sheet.waitFor(); await sheet.locator('button:has-text("Open a copy")').tap();
  await b.waitForSelector('.brand-name:has-text("Blank page")');
  assert.match(await b.evaluate(() => window.PocketStudio.file('index.html')), /Shared by a test/);
  await b.click('.nav-btn:has-text("Preview")'); await b.waitForSelector('.pane-preview .note:has-text("came from a link")');
  await b.waitForTimeout(1500);                          // longer than the pause before "run on edit" starts something
  assert.equal(await b.locator('.pane-preview .pill').first().textContent(), 'Idle');
  await b.reload(); await b.waitForSelector('.brand-name:has-text("Blank page")'); await b.click('.nav-btn:has-text("Preview")'); await b.waitForTimeout(1500);
  assert.equal(await b.locator('.pane-preview .pill').first().textContent(), 'Idle', 'also not after a reload');
  await b.locator('.pane-preview .bar .run').tap();
  await b.waitForFunction(() => /Running/.test(document.querySelector('.pane-preview .pill')?.textContent || ''), null, { timeout: 20000 });
  assert.equal(await b.locator('.pane-preview .note:has-text("came from a link")').count(), 0);
  await a.context().close(); await b.context().close();
});

test('a broken link says so and changes nothing', { timeout: 60000 }, async () => {
  const p = await open(PHONE, { url: URL0 + '/#s=1.AAAAAAAAAAAAAAAA' });
  await p.waitForSelector('[role="dialog"][aria-label="Link not opened"]:has-text("damaged")');
  await p.click('.sh button:has-text("Close")'); assert.equal(await p.locator('.plist li').count(), 0);
  await p.context().close();
});

test('a key stays out of the link until the person includes it', { timeout: 60000 }, async () => {
  const p = await open(PHONE); await blank(p);
  await p.evaluate(() => window.PocketStudio.setFile('index.html', '<p>hi</p>\n<script>const k = "AIza' + 'aB3dE5fG7hJ9kL1mN2pQ4rS6tU8vW0xY1zA' + '"</script>'));
  await share(p);
  await p.waitForSelector('.sh-left li:has-text("Google key, line 2")'); await p.waitForSelector('.sh-long'); await fits(p, 'phone with a warning'); await scan(p, 'warning');
  await p.click('.sh-left button:has-text("Include anyway")'); await p.waitForSelector('.sh-size:has-text("1 file")');
  await p.click('.sh-left button:has-text("Leave out")'); await p.waitForSelector('.sh-long');
  await p.context().close();
});

test('phone and narrow phone: every way in, nothing cut off', { timeout: 90000 }, async () => {
  for (const viewport of [{ width: 320, height: 640 }, { width: 430, height: 932 }]) {
    const p = await open(viewport); await blank(p);
    if (viewport.width < 380) { assert.equal(await p.locator('.top .share-top').isVisible(), false); await p.click('[aria-label="More file actions"]'); await p.click('.menu button:has-text("Share project")'); }
    else await share(p);
    await p.waitForSelector('.sh-size:has-text("works everywhere")');
    await p.click('.sh button:has-text("Save to GitHub")'); await p.waitForSelector('input[name="gh-token"]'); await fits(p, viewport.width + ' with GitHub open'); await scan(p, 'GitHub form');
    await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' });
    await p.click('.nav-btn:has-text("Projects")'); await p.click('[aria-label="Actions for Blank page"]'); await p.click('.menu button:has-text("Share")');
    await p.waitForSelector('[role="dialog"][aria-label="Share project"]');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.context().close();
  }
});

test('GitHub: first save, one tap after that, a moved branch goes to a new one', { timeout: 120000 }, async () => {
  const TOKEN = 'fake_token_for_tests_only_0000', sha = (n) => n.toString(16).padStart(40, '0'), p = await open(LAPTOP), asked = [], refs = { main: sha(1) }; let n = 1;
  await p.route('https://api.github.com/**', async (route) => {
    const r = route.request(), path = new URL(r.url()).pathname, m = r.method(), body = r.postDataJSON?.() || null;
    const say = (status, v) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, x-github-api-version, accept', 'access-control-allow-methods': '*' }, body: JSON.stringify(v) });
    if (m === 'OPTIONS') return say(200, {});
    asked.push({ m, path, body, auth: r.headers().authorization, url: r.url() });
    const ref = /\/git\/refs?\/heads\/(.+)$/.exec(path);
    if (path === '/repos/kim/game') return say(200, { full_name: 'kim/game', private: false, default_branch: 'main' });
    if (m === 'GET' && ref) return refs[ref[1]] ? say(200, { object: { sha: refs[ref[1]] } }) : say(404, { message: 'Not Found' });
    if (m === 'GET' && /\/git\/commits\//.test(path)) return say(200, { tree: { sha: sha(500) } });
    if (m === 'GET' && /\/git\/trees\//.test(path)) return say(200, { truncated: false, tree: [] });
    if (path.endsWith('/git/trees')) return say(201, { sha: sha(600 + n++) });
    if (path.endsWith('/git/commits')) return say(201, { sha: sha(700 + n++) });
    if (m === 'PATCH' && ref) { refs[ref[1]] = body.sha; return say(200, {}); }
    if (path.endsWith('/git/refs')) { refs[body.ref.slice(11)] = body.sha; return say(201, {}); }
    return say(404, { message: 'Not Found' });
  });
  await blank(p); await share(p);
  await p.click('.sh button:has-text("Save to GitHub")');
  await p.fill('input[name="gh-token"]', TOKEN); await p.fill('input[name="gh-repo"]', 'https://github.com/kim/game'); await p.fill('input[name="gh-message"]', 'First save');
  await p.click('.sh button[type="submit"]');
  await p.waitForSelector('.sh .note:has-text("kim/game is public")'); assert.ok(asked.every((x) => x.m === 'GET'), 'nothing was sent before the yes');
  await p.click('button:has-text("Save to public kim/game")');
  const seen = p.locator('.sh a:has-text("See the commit")'); await seen.waitFor();
  assert.equal(await seen.getAttribute('href'), 'https://github.com/kim/game/commit/' + refs.main);
  assert.equal(asked.find((x) => x.path.endsWith('/git/commits') && x.m === 'POST').body.message, 'First save');
  assert.ok(asked.every((x) => x.auth === 'Bearer ' + TOKEN && !x.url.includes(TOKEN) && !JSON.stringify(x.body || '').includes(TOKEN)));
  assert.equal(await p.evaluate((t) => JSON.stringify({ ...localStorage }).includes(t), TOKEN), false, 'not stored unless asked');
  // Again, in one tap.
  await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' });
  assert.ok(await p.evaluate(() => window.PocketStudio.setFile('index.html', '<h1>two</h1>')));
  const before = refs.main; await share(p); await p.click('.sh button[type="submit"]:has-text("Save to GitHub")'); await seen.waitFor(); assert.notEqual(refs.main, before);
  // Someone else changes the branch.
  refs.main = sha(999); await p.click('.sh button[type="submit"]');
  await p.waitForSelector('.sh .note.bad:has-text("Nothing was overwritten")'); await fits(p, 'laptop, moved branch'); await scan(p, 'moved branch');
  await p.click('.sh button:has-text("Save to a new branch")'); await seen.waitFor();
  assert.equal(refs.main, sha(999), 'the other person\'s work is untouched'); assert.ok(Object.keys(refs).some((b) => /^pocketstudio-\d{8}-\d{4}$/.test(b)));
  assert.ok(asked.filter((x) => x.m === 'PATCH').every((x) => x.body.force === false));
  await p.context().close();
});
