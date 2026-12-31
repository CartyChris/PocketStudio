// A picture of every screen at phone, tablet, laptop and desktop size, plus a list of layout faults found on the way.
// Run `npm run build` first, then: node tests/tour/tour.mjs   (GitHub does this in .github/workflows/browser.yml, job "tour")
// Writes tests/.out/tour/<size>-<screen>.jpg and tests/.out/tour/faults.json. Faults are only reported, unless TOUR_STRICT=1.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), OUT = join(root, 'tests', '.out', 'tour');
const PORT = 3270, URL0 = 'http://localhost:' + PORT, WORKERS = 4;
const TOUCH = [[320, 640], [390, 844], [844, 390], [820, 1180]];
const DESK = [[1024, 700], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1300]];
const LIGHT = ['paper', 'github'];                       // ids in lib/core/themes.ts
const PROJECTS = ['Multi-file site', 'Responsive dashboard', 'To-do app', 'Canvas arcade', 'Neon Breakout', 'Tiny Platformer', 'NES homebrew'];
const WEB = PROJECTS[0], NES = PROJECTS[6];
const HARD = ['page-wide', 'outside'];                   // what TOUR_STRICT=1 fails on

const frame = (page) => page.frameLocator('.pane-preview iframe.frame');
const nav = (page, label) => page.click(`.nav .nav-btn:has-text("${label}")`);

/* ----- getting around ----- */
/** Closes what an earlier step (or a failed one) left open, so each step starts from a plain view. */
async function clear(page) {
  for (let i = 0; i < 4 && await page.locator('.scrim, .palette').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(100); }
  for (let i = 0; i < 6 && await page.locator('.toast-x').count(); i++) await page.locator('.toast-x').first().click({ timeout: 1000 }).catch(() => {});
}
const ready = async (page) => { await page.waitForSelector('.nav'); await page.waitForSelector('.splash', { state: 'detached' }); };
async function create(page, name) {
  await nav(page, 'Projects');
  await page.click(`.tpl:has-text("${name}")`);
  await page.waitForSelector(`.brand-name:has-text("${name}")`, { state: 'attached' });   // the top bar is hidden in the preview of a phone held sideways
}
/** Opens a project in the code view, creating it if an earlier step did not. */
async function openProject(page, name) {
  await nav(page, 'Projects');
  const row = page.locator(`.prow:has-text("${name}")`).first();
  if (await row.count()) await row.click(); else { await create(page, name); await nav(page, 'Code'); }
  await page.waitForSelector(`.app[data-view="code"] .brand-name:has-text("${name}")`, { state: 'attached' });
  await page.waitForSelector('.pane-code .monaco-editor .view-lines, .pane-code .cm-content', { timeout: 25000 });
}
async function openPalette(page) {
  await page.click('.top [aria-label^="Search and commands"]');
  await page.waitForSelector('.palette .pal-item');
}
async function runWeb(page) {
  await openProject(page, WEB);
  await nav(page, 'Preview');
  const boom = frame(page).locator('#boom');
  if (!await boom.isVisible()) await page.click('.pane-preview .run');   // still running from an earlier step otherwise
  await frame(page).locator('#status:has-text("Showing")').waitFor({ timeout: 20000 });      // the button is in the page before its script is
}
/** Opens a sheet from its card on the projects screen and takes its picture once `inside` shows. */
const sheet = (card, title, inside) => async (page, snap) => {
  await nav(page, 'Projects');
  await page.click(card);
  await page.waitForSelector(`.sheet[aria-label="${title}"] ${inside}`, { timeout: 20000 });
  await snap();
};

/* ----- the screens: [name, what to do]; `snap(suffix)` takes the picture and measures ----- */
const HOME = ['home', async (page, snap) => { await nav(page, 'Projects'); await page.waitForSelector('.tpl'); await snap(); }];
const CODE = ['code', async (page, snap) => { await openProject(page, WEB); await snap(); }];
const PREVIEW = ['preview-web', async (page, snap) => { await runWeb(page); await snap(); }];
const SCREENS = [
  HOME,
  ['ai-providers', async (page, snap) => { await nav(page, 'AI'); await page.waitForSelector('.pane-ai .aprow-head'); await snap(); }],
  ['home-projects', async (page, snap) => {
    for (const name of PROJECTS) await create(page, name);
    await nav(page, 'Projects');
    await page.waitForFunction((n) => document.querySelectorAll('.prow').length >= n, PROJECTS.length);
    await page.evaluate(() => { for (const el of document.querySelectorAll('.pane-projects .scroll, .tpl-strip')) el.scrollTo(0, 0); });
    await snap();
    await page.evaluate(() => document.querySelector('.plist').scrollIntoView({ block: 'end' }));
    await snap('list');
  }],
  CODE,
  ['files', async (page, snap) => { await openProject(page, WEB); await page.click('.pane-code [aria-label="Files (Ctrl+P)"]'); await page.waitForSelector('.sheet .tree-name'); await snap(); }],
  PREVIEW,
  ['preview-console', async (page, snap) => {
    await runWeb(page);
    await frame(page).locator('#boom').click();          // a real error, so the console has a line with a file link
    const toggle = '.pane-preview .ibtn[aria-label="Console"]';
    await page.click(toggle);
    await page.waitForSelector('.console .log');
    await snap();
    await page.click(toggle);
  }],
  ['preview-nes', async (page, snap) => {
    await openProject(page, NES); await nav(page, 'Preview'); await page.click('.pane-preview .run');
    const on = () => frame(page).locator('body').evaluate(() => !!window.PocketPlayer?.running, null, { timeout: 1000 }).catch(() => false);
    const end = Date.now() + 25000;
    while (!await on()) { if (Date.now() > end) throw new Error('the NES game did not start'); await page.waitForTimeout(250); }
    await page.waitForTimeout(600);                      // a few frames of the game
    await snap();
  }],
  ['romlab', async (page, snap) => {                     // through the palette: the emulator bar is hidden on a phone held sideways
    await openProject(page, NES);
    await openPalette(page);
    await page.fill('.palette input', 'ROM Lab');
    await page.click('.pal-item:has-text("Open ROM Lab")');
    await page.waitForSelector('.sheet .romlab');
    await snap();
  }],
  ['ai-connected', async (page, snap) => {
    await page.evaluate(() => localStorage.setItem('pforge.or.key', 'sk-or-v1-' + 'a'.repeat(48)));
    await page.reload(); await ready(page);
    await openProject(page, WEB);
    await nav(page, 'AI');
    await page.waitForSelector('.pane-ai .model-btn');
    await page.fill('.composer textarea', 'Make the heading bigger');
    await page.click('.composer .send');
    await page.waitForSelector('.msg.assistant:has-text("Here is a plan.")');
    await snap();
  }],
  ['history', async (page, snap) => {
    await openProject(page, WEB);
    await page.click('.pane-code .ibtn[aria-label="More file actions"]');
    await page.click('.pane-code .menu button:has-text("History")');
    await page.click('.sheet[aria-label="History"] button:has-text("Save now")');
    await page.click('.timeline .tl-row');
    await page.waitForSelector('.timeline .tl-body');
    await page.click('.toast-x', { timeout: 3000 }).catch(() => {});
    await snap();
  }],
  ['terminal', async (page, snap) => { await nav(page, 'Terminal'); await page.waitForSelector('.pane-terminal input[aria-label="Access code"]'); await snap(); }],
  ['settings', async (page, snap) => {
    await nav(page, 'Projects');                         // the Settings button toggles, so start somewhere else
    await page.click('.top .ibtn[aria-label="Settings"]:visible, .nav .rail-only:visible');
    await page.waitForSelector('.pane-settings .theme');
    await snap();
    for (const step of [1, 2]) {
      await page.evaluate((k) => { const s = document.querySelector('.pane-settings .scroll'); s.scrollTop = (s.scrollHeight - s.clientHeight) * k / 2; }, step);
      await snap('scroll' + step);
    }
  }],
  ['palette', async (page, snap) => { await nav(page, 'Projects'); await openPalette(page); await snap(); }],
  ['soundlab', sheet('.make-card:has-text("Sound Lab")', 'Sound Lab', '.sl-canvas')],
  ['tunelab', sheet('.make-card:has-text("Tune Lab")', 'Tune Lab', '.tl-canvas')],
  ['level', async (page, snap) => {
    await sheet('.make-card:has-text("Level Studio")', 'Level Studio', '.lv-board')(page, snap);
    for (const tab of ['Layers', 'Objects', 'Level']) { await page.click(`.lv-tabs button:has-text("${tab}")`); await snap(tab.toLowerCase()); }
  }],
  ['trash', async (page, snap) => {
    await create(page, 'Blank page'); await nav(page, 'Projects');
    await page.click('.pcard [aria-label^="Actions for Blank page"]'); await page.click('.menu button:has-text("Delete")');
    await page.click('.safe-row'); await page.waitForSelector('.sheet[aria-label="Recently deleted"]'); await snap();
  }],
  ['preview-tools', async (page, snap) => {
    await runWeb(page);
    const pick = async (item) => { await page.click('[aria-label="Preview options"]'); await page.getByRole('menuitem', { name: item, exact: true }).click(); };
    await page.click('[aria-label="Preview options"]'); await page.waitForSelector('.menu [role="menuitem"]'); await snap('menu'); await page.keyboard.press('Escape');
    await pick('Show performance'); await pick('Screen size'); await page.selectOption('.sz-pick', 'desktop'); await page.locator('.perf b').first().waitFor();
    await page.click('.pane-preview .ibtn[aria-label="Console"]'); await page.locator('.console').getByRole('button', { name: /^Network/ }).click(); await snap('network');
    await page.click('.pane-preview .ibtn[aria-label="Console"]'); await page.selectOption('.sz-pick', 'full'); await pick('Hide performance');
  }],
  ['pixel', sheet('.make-card:has-text("Pixel Studio")', 'Pixel Studio', 'canvas')],
  ['engines', sheet('.make-card:has-text("Game engines")', 'Game engines', '.el')],
  ['discover', sheet('.make-card:has-text("Free games")', 'Discover', '.dc-card')],
  ['discover-game', async (page, snap) => { await sheet('.make-card:has-text("Free games")', 'Discover', '.dc-card')(page, async () => {}); await page.click('.dc-card'); await page.waitForSelector('.dc-one'); await snap(); }],
  ['ask', sheet('.make-card:has-text("Ask and find")', 'Discover', '.sc-hello')],
  ['websites', async (page, snap) => { await sheet('.make-card:has-text("Free games")', 'Discover', '.dc-card')(page, async () => {}); await page.click('.dc-tabs button:has-text("Websites")'); await page.waitForSelector('.dc-site'); await snap(); }],
  ['starters', sheet('.make-card.st-open', 'New console game', '.st-card')],
  ['game-to-html', sheet('.make-card.port-open', 'Game to one HTML file', '.port')]
];

/* ----- layout faults, measured in the page ----- */
// The asked-for size is passed in: phone emulation zooms out over a page that is too wide, and innerWidth grows with it.
function measure({ w, h, touch }) {
  const faults = [], seen = [], CONTROLS = 'button, a[href], input, select, textarea, [role="tab"], [role="switch"]';
  const say = (el) => { const c = [...el.classList].slice(0, 2).join('.'), t = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 36); return el.tagName.toLowerCase() + (c ? '.' + c : '') + (t ? ' "' + t + '"' : ''); };
  const add = (kind, el, detail) => faults.push({ kind, what: typeof el === 'string' ? el : say(el), detail });
  const doc = document.documentElement;
  if (doc.scrollWidth > w) add('page-wide', 'page', doc.scrollWidth + ' > ' + w);
  // With a sheet or the palette open, what lies behind it is out of play.
  const scope = [...document.querySelectorAll('.sheet, .palette, .dialog')].pop() || document.body;
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !el.closest('.monaco-editor, .cm-editor, .xterm'); };
  /** What a person sees of an element: its box, cut by everything around it that hides what sticks out. */
  const cut = (el) => {
    let { left, top, right, bottom } = el.getBoundingClientRect();
    for (let p = el.parentElement; p && p !== doc; p = p.parentElement) { if (getComputedStyle(p).overflowX === 'visible') continue; const r = p.getBoundingClientRect(); left = Math.max(left, r.left); top = Math.max(top, r.top); right = Math.min(right, r.right); bottom = Math.min(bottom, r.bottom); }
    return { left, top, right, bottom };
  };
  const scrolls = (el, axis) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p), o = axis === 'x' ? s.overflowX : s.overflowY, more = axis === 'x' ? p.scrollWidth > p.clientWidth : p.scrollHeight > p.clientHeight;
      if (more && (o === 'auto' || o === 'scroll')) return true;
    }
    return false;
  };
  // A view that slides sideways inside itself: the page stays narrow, yet a person sees the same fault.
  for (const el of scope.querySelectorAll('.scroll, .sheet-body')) if (shown(el) && el.scrollWidth > el.clientWidth + 1) add('pane-wide', el.closest('[aria-label]') || el, el.scrollWidth + ' > ' + el.clientWidth);
  for (const el of scope.querySelectorAll(CONTROLS + ', h1, h2, h3, h4, label')) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect(), box = [r.left, r.top, r.right, r.bottom].map(Math.round).join(',');
    if ((r.left < -1 || r.right > w + 1) && !scrolls(el, 'x') || (r.top < -1 || r.bottom > h + 1) && !scrolls(el, 'y')) add('outside', el, box);
    if (!el.matches(CONTROLS)) continue;
    // A checkbox is as big to the finger as its label; a link inside a sentence is as high as its line.
    const t = (el.matches('[type="checkbox"], [type="radio"]') && el.closest('label') || el).getBoundingClientRect(), size = Math.round(t.width) + 'x' + Math.round(t.height);
    if (getComputedStyle(el).display !== 'inline') {
      if (t.width < 24 || t.height < 24) add('tiny', el, size); else if (touch && t.height < 39.5) add('small', el, size);
    }
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    if (document.elementFromPoint(x, y) && el.contains(document.elementFromPoint(x, y))) if (!el.matches('.tl-black')) seen.push([el, cut(el)]);   // black piano keys lie on the white ones
    for (let top = document.elementFromPoint(x, y); top && !top.contains(el) && !el.contains(top); top = top.parentElement) if (getComputedStyle(top).position === 'fixed') { add('covered', el, 'by ' + say(top)); break; }
  }
  // Two controls on top of each other (one inside the other is fine: a button in a chip).
  seen.forEach(([a, p], i) => { for (const [b, q] of seen.slice(i + 1)) if (!(a.matches('.prow') && a.parentElement === b.closest('.pcard')) /* a project card is one big button; its text keeps clear of the menu in its corner */ && !a.contains(b) && !b.contains(a) && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 3 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 3) add('overlap', a, 'with ' + say(b)); });
  for (const el of scope.querySelectorAll('*')) {
    if (el.scrollWidth <= el.clientWidth + 1 || !el.clientWidth || el.matches('input, textarea, select')) continue;
    if (!el.matches('button') && ![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
    const s = getComputedStyle(el);
    if (/hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis' && shown(el)) add('text-cut', el, el.scrollWidth + ' > ' + el.clientWidth);
  }
  return faults;
}

/* ----- the tour ----- */
const faults = [], errors = []; let steps = 0;

async function tour(browser, { w, h, touch, theme, screens }) {
  const size = w + 'x' + h, label = (screen) => screen + (theme ? '-' + theme : '');
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch, reducedMotion: 'reduce' });
  try {
    await ctx.addInitScript((t) => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', JSON.stringify({ aiAgent: false, warnLeave: false, theme: t })); } catch { /* a sandboxed preview frame */ } }, theme || 'midnight');
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    // Live services, mocked as in tests/e2e/providers.test.mjs and app.test.mjs.
    await page.route('https://openrouter.ai/api/v1/models', (r) => r.fulfill({ json: { data: [{ id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5', context_length: 200000, pricing: { prompt: '0.000003', completion: '0.000015' } }] } }));
    await page.route('**/api/ai/models', (r) => r.fulfill({ status: 502, json: { error: 'offline' } }));
    await page.route('https://openrouter.ai/api/v1/chat/completions', (r) => r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Here is a plan. The heading gets a larger size in `css/main.css`, and the rest of the page stays as it is.' }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n' }));
    await page.route('**/api/access', (r) => r.fulfill({ json: { enabled: true, unlocked: false, sandbox: true } }));
    let dead = '';
    try { await page.goto(URL0); await ready(page); } catch (e) { dead = 'the app did not open: ' + e.message.split('\n')[0]; }
    for (const [screen, go] of screens) {
      steps++;
      const file = (suffix) => join(OUT, size + '-' + label(screen) + (suffix ? '-' + suffix : '') + '.jpg');
      const snap = async (suffix) => {
        await page.evaluate(() => document.fonts.ready.then(() => {}));
        await page.waitForTimeout(250);
        const found = await page.evaluate(measure, { w, h, touch });
        for (const f of found) faults.push({ size, screen: label(screen) + (suffix ? '-' + suffix : ''), ...f });
        await page.screenshot({ path: file(suffix), type: 'jpeg', quality: 70 });
      };
      try { if (dead) throw new Error(dead); await clear(page); await go(page, snap); }
      catch (e) {
        errors.push({ size, screen: label(screen), error: e.message.split('\n').slice(0, 3).join(' ') });
        if (!dead) await page.screenshot({ path: file('failed'), type: 'jpeg', quality: 70 }).catch(() => {});
      }
    }
  } finally { await ctx.close(); }
}

function report() {
  writeFileSync(join(OUT, 'faults.json'), JSON.stringify({ steps, errors, faults }, null, 1));
  const kinds = ['page-wide', 'outside', 'pane-wide', 'covered', 'overlap', 'text-cut', 'tiny', 'small'], rows = {}, same = new Map();
  for (const f of faults) {
    (rows[f.size + ' ' + f.screen] ||= Object.fromEntries(kinds.map((k) => [k, 0])))[f.kind]++;
    const key = f.kind + '  ' + f.what, at = f.size + ' ' + f.screen;
    if (!same.has(key)) same.set(key, []);
    same.get(key).push(at + ' (' + f.detail + ')');
  }
  console.table(rows);
  // The same button is often at fault on many screens: one line each, with the first few places.
  for (const k of kinds) for (const [key, at] of same) if (key.startsWith(k + '  ')) console.log(key + '  in ' + at.length + ': ' + at.slice(0, 3).join('; ') + (at.length > 3 ? '; …' : ''));
  if (errors.length) { console.log('\nSteps that failed'); console.table(errors); }
  console.log(`\n${steps} steps, ${errors.length} failed, ${faults.length} faults`);
}

mkdirSync(OUT, { recursive: true });
const server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' });
let up = false, code = 1;
for (let i = 0; i < 60 && !up; i++) { up = await fetch(URL0).then((r) => r.ok, () => false); if (!up) await new Promise((r) => setTimeout(r, 500)); }
if (!up) console.error('The server did not start. Run `npm run build` first.');
else try {
  const browser = await chromium.launch();
  const jobs = [...TOUCH.map(([w, h]) => ({ w, h, touch: true, screens: SCREENS })), ...DESK.map(([w, h]) => ({ w, h, touch: false, screens: SCREENS }))];
  for (const theme of LIGHT) for (const [w, h, touch] of [[390, 844, true], [1366, 768, false]]) jobs.push({ w, h, touch, theme, screens: [HOME, CODE, PREVIEW] });
  const t0 = Date.now();
  await Promise.all(Array.from({ length: WORKERS }, async () => { for (let j; (j = jobs.shift());) await tour(browser, j); }));
  await browser.close();
  report();
  console.log('Took ' + Math.round((Date.now() - t0) / 1000) + ' s');
  const strict = process.env.TOUR_STRICT === '1' && faults.some((f) => HARD.includes(f.kind));
  code = errors.length > steps * 0.2 || strict ? 1 : 0;
} catch (e) { console.error(e); }
server.kill();
process.exit(code);
