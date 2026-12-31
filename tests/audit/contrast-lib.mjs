// Text-contrast audit that works on any running PocketStudio (site or artifact build).
// For every theme, visits every main view and the creative sheets and measures the contrast of every
// visible piece of text against what it actually sits on (computed colours, ancestor opacity, stacked
// translucent backgrounds). WCAG AA: 4.5:1, or 3:1 for large text (>= 24px, or >= 18.66px and bold).
// Placeholders and disabled controls are measured too (WCAG exempts disabled ones; PocketStudio does not). Backgrounds that are gradients or
// images cannot be measured exactly: they are counted in `unmeasured`, never silently passed as fine.
export const PREF_KEY = 'pforge.cloud.prefs.v1';

/** Runs in the page. Returns { checked, unmeasured, bad: [{sel, text, ratio, need, fg, bg}] }. */
export function walker() {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (css) => { // any CSS colour -> [r,g,b,a] (0..255, a 0..1)
    cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = css; cv.fillRect(0, 0, 1, 1);
    const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (top, under) => { const a = top[3] + under[3] * (1 - top[3]); if (!a) return [0, 0, 0, 0]; return [0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a).concat(a); };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const visible = (el) => {
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse' || +s.opacity === 0) return false;
      if (e.hasAttribute('inert') || e.getAttribute('aria-hidden') === 'true') return false;
      if (s.clip === 'rect(0px, 0px, 0px, 0px)' || (s.position === 'absolute' && r.width <= 1 && r.height <= 1)) return false;
    }
    return true;
  };
  const sel = (el) => { const p = []; for (let e = el; e && e.nodeType === 1 && p.length < 3; e = e.parentElement) p.unshift(e.tagName.toLowerCase() + (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : '')); return p.join(' > '); };
  const result = { checked: 0, unmeasured: [], bad: [] };
  const backdrop = (el) => { // composite ancestors' backgrounds, bottom up
    const layers = []; let blocked = null;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage && s.backgroundImage !== 'none') { blocked = sel(e); break; }
      const c = rgba(s.backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
    }
    if (blocked) return { blocked };
    let bg = [255, 255, 255, 1]; // canvas default, as the root paints
    const root = rgba(getComputedStyle(document.documentElement).backgroundColor); if (root[3] > 0) bg = over(root, bg);
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    return { bg };
  };
  const opacityOf = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; };
  const test = (el, label, fgCss, sizeEl) => {
    const cs = getComputedStyle(sizeEl || el);
    const b = backdrop(el);
    if (b.blocked) { result.unmeasured.push(label + ' on gradient/image @ ' + b.blocked); return; }
    let fg = rgba(fgCss); fg[3] *= opacityOf(el);
    const eff = over(fg, b.bg);
    const px = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700;
    const need = px >= 24 || (px >= 18.66 && bold) ? 3 : 4.5;
    const r = ratio(eff, b.bg); result.checked++;
    if (r < need - 0.005) result.bad.push({ sel: sel(el), text: label.slice(0, 40), ratio: +r.toFixed(2), need, fg: eff.slice(0, 3).map(Math.round).join(','), bg: b.bg.slice(0, 3).map(Math.round).join(',') });
  };
  for (const el of document.body.querySelectorAll('*')) {
    if (['SCRIPT', 'STYLE', 'IFRAME', 'CANVAS', 'SVG', 'NOSCRIPT', 'OPTION'].includes(el.tagName.toUpperCase()) || el.closest('svg,iframe,canvas')) continue;
    if (!visible(el)) continue;
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && !el.value && el.placeholder) { test(el, 'placeholder: ' + el.placeholder, getComputedStyle(el, '::placeholder').color, el); continue; }
    if (el.tagName === 'INPUT' && /^(checkbox|radio|range|file|color|hidden)$/.test(el.type)) continue;
    let own = ''; for (const n of el.childNodes) if (n.nodeType === 3) own += n.nodeValue;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') own = el.value || own;
    own = own.replace(/\s+/g, ' ').trim(); if (!own) continue;
    const s = getComputedStyle(el);
    if (s.webkitTextFillColor && s.webkitTextFillColor !== s.color && /transparent|rgba\(0, 0, 0, 0\)/.test(s.webkitTextFillColor)) { result.unmeasured.push(own.slice(0, 30) + ' (gradient text)'); continue; }
    test(el, own, s.color);
  }
  return result;
}

/** A synthetic Godot web export (index.html + a real .pck) so the audit can see the Engine Lab with a project and the Pack Editor open. */
export async function engineFixtureDir() {
  const { build } = await import('esbuild'), { mkdtempSync, writeFileSync, mkdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os'), { join, dirname } = await import('node:path'), { fileURLToPath } = await import('node:url');
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), outFile = join(root, 'tests', '.out', 'packs-audit.mjs');
  await build({ stdin: { contents: "export * from './lib/engines/packs'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: outFile, logLevel: 'silent' });
  const { buildPack } = await import(outFile + '?v=' + Date.now());
  const header = new Uint8Array(96); const hv = new DataView(header.buffer); [0x43504447, 2, 4, 3, 0, 0].forEach((v, i) => hv.setUint32(i * 4, v, true));
  const e = (t) => new TextEncoder().encode(t);
  const pck = buildPack({ kind: 'godot', version: 'x', entries: [{ path: 'res://levels/one.json', data: e('{"lives":3}') }, { path: 'res://icon.png', data: new Uint8Array(40).fill(7) }], meta: { format: 2, flags: 0, fileBase: 0, relative: false, header, entryFlags: [0, 0] } });
  const dir = join(mkdtempSync(join(tmpdir(), 'pf-audit-')), 'godot-build'); mkdirSync(dir);
  writeFileSync(join(dir, 'index.html'), '<!doctype html><body><script>var GODOT_THREADS_ENABLED=false;var GODOT_CONFIG={"gdextensionLibs":[],"executable":"index"};</script></body>');
  writeFileSync(join(dir, 'index.pck'), pck);
  return dir;
}

const row = (cls, label, state) => `<li class="ag-call ${cls}"><button type="button" class="ag-row"${cls === 'busy' ? ' disabled' : ''}><svg width="16" height="16"></svg><span class="ag-label">${label}</span><span class="ag-state">${state}</span></button></li>`;
const AGENT_SAMPLE = `<section class="agent running"><header class="ag-head"><strong>Working</strong><span class="ag-step">step 3 of up to 24</span><button type="button" class="link">Hide steps</button></header>
<ul class="ag-plan"><li class="done">read the code</li><li>add the jump</li></ul><button type="button" class="link ag-more">Show 4 earlier steps</button>
<ul class="ag-items">${row('ok', 'Building the game', 'done')}${row('bad', 'Playing the game', 'problem found')}${row('busy', 'Reading main.c', 'working…')}
<li class="ag-call ok"><pre class="ag-result">Build succeeded: 32768 bytes</pre></li><li class="ag-text"><p>I will start from the closest example.</p></li><li class="ag-wait">Waiting 12 s.</li>
<li class="ag-change"><button type="button" class="ag-row"><span class="ag-label">main.c</span><span class="stat"><span class="add">+12</span> <span class="del">−3</span></span></button><p class="ag-problem">A block did not match.</p></li></ul>
<p class="ag-now muted">Writing main.c…</p><div class="ag-files"><button type="button" class="btn small accent">Save game.html</button></div><p class="ag-undo"><button type="button" class="btn small">Undo from History</button></p></section><div class="composer"><button type="button" class="agent-toggle on">Agent</button><button type="button" class="agent-toggle">Chat</button></div>`;

export const VIEWS = [['Projects', 'projects'], ['Code', 'code'], ['Preview', 'preview'], ['AI', 'ai'], ['Terminal', 'terminal']];

/** Audits one theme: returns a list of { where, bad[], unmeasured[], checked }. */
export async function auditTheme(browser, base, themeId, opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(([k, id]) => {
    try { localStorage.setItem(k, JSON.stringify({ theme: id })); } catch { /* storage may be blocked */ }
    window.claude = window.claude || { use: async () => null };
  }, [PREF_KEY, themeId]);
  const page = await ctx.newPage();
  await page.goto(base); await page.waitForSelector('.forge-label', { timeout: 60000 });
  await page.waitForTimeout(300);
  const out = [];
  const run = async (where) => { await page.waitForTimeout(150); const r = await page.evaluate(walker); out.push({ where, ...r }); };
  await run('projects');
  // open the creative sheets from the home screen, then close them
  for (const [name, label] of [['Sound Lab', 'Sound Lab'], ['Tune Lab', 'Tune Lab'], ['Pixel Studio', 'Pixel Studio'], ['Level Studio', 'Level Studio']]) {
    const card = page.locator('.make-card', { hasText: name }).first();
    if (await card.count()) { await card.click(); await page.waitForTimeout(250); await run('sheet ' + label); await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
  }
  // Discover: the list, a game, an answer with a note and sources, and the websites
  const disc = page.locator('.make-card', { hasText: 'Free games' }).first();
  if (await disc.count()) {
    await page.evaluate(() => { try { localStorage.setItem('pf.scout.chat', JSON.stringify([{ role: 'user', text: 'mods?' }, { role: 'assistant', text: 'Try [this](https://a.org/) **now**.', note: 'No AI is connected, so these are plain search results.', steps: [{ kind: 'look', text: 'x', topic: 'mods', found: 1 }], hits: [{ title: 'A mod', url: 'https://a.org/', text: 'About it', from: 'GameBanana', topic: 'mods' }, { title: 'a/b', url: 'https://github.com/a/b', repo: 'a/b', text: 'Code', from: 'GitHub', topic: 'mods' }] }])); } catch { /* storage may be blocked */ } });
    await disc.click(); await page.locator('.dc-card').first().waitFor({ timeout: 20000 }); await page.waitForTimeout(250); await run('sheet discover games');
    await page.locator('.dc-card').first().click(); await run('sheet discover one game'); await page.locator('.dc-tabs button', { hasText: 'Ask' }).click(); await page.locator('.sc-hits, .sc-hello').first().waitFor(); await run('sheet discover ask');
    await page.locator('.dc-tabs button', { hasText: 'Websites' }).click(); await run('sheet discover websites'); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  }
  // the console game gallery: loading, then a console with pictures, and one without
  if (await page.locator('.st-open').count()) {
    await page.click('.st-open'); await page.locator('.st-card').first().waitFor({ timeout: 20000 }); await run('sheet console games');
    await page.locator('.st-tabs .chip').last().click(); await run('sheet console games, other console'); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  }
  // game to HTML file: empty, a wrong file, a game, and the finished note
  if (await page.locator('.port-open').count()) {
    await page.click('.port-open'); await page.waitForTimeout(250); await run('sheet port');
    await page.setInputFiles('.port input[type=file]', { name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('x') }); await page.locator('.port .note.bad').waitFor(); await run('sheet port, wrong file');
    await page.setInputFiles('.port input[type=file]', { name: 'game.gba', mimeType: '', buffer: Buffer.alloc(1024) }); await page.locator('.port-file').waitFor(); await run('sheet port, game');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  }
  // Engine Lab: empty state, then a real engine build with the engine card, the Pack Editor and an edited row
  if (opts.engineDir) {
    await page.locator('.make-card', { hasText: 'Game engines' }).first().click(); await page.waitForTimeout(250);
    await run('sheet engine (empty)');
    await page.setInputFiles('.el input[webkitdirectory]', opts.engineDir);
    await page.waitForSelector('.brand-name', { timeout: 20000 }); await page.waitForTimeout(300);
    await page.keyboard.press('Control+k'); await page.waitForTimeout(150); await page.fill('.palette input', 'game engines'); await page.keyboard.press('Enter');
    await page.waitForSelector('.el-card', { timeout: 10000 }); await page.waitForTimeout(200);
    await run('sheet engine card');
    await page.click('button:has-text("Open pack")'); await page.waitForSelector('.el-row:has-text("levels/one.json")'); await page.waitForTimeout(150);
    await run('sheet pack editor');
    await page.click('.el-row:has-text("levels/one.json") button:has-text("Edit")'); await page.waitForTimeout(150);
    await page.click('button:has-text("Apply change")'); await page.waitForTimeout(200);
    await run('sheet pack editor (changed row)');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await page.locator('.nav-btn', { hasText: 'Projects' }).first().click(); await page.waitForTimeout(300);
  }
  // make a project so Code / Preview / AI have content
  await page.locator('.tpl', { hasText: 'Blank page' }).first().click();
  await page.waitForTimeout(600);
  for (const [label, id] of VIEWS) {
    await page.locator('.nav-btn', { hasText: label }).first().click();
    await page.waitForTimeout(350);
    await run(id);
  }
  // The agent at work, in every state its rows can have (same markup as components/AgentPanel.tsx; tests/e2e/agent.test.mjs runs the real one).
  await page.locator('.nav-btn', { hasText: 'AI' }).first().click(); await page.waitForTimeout(200);
  if (await page.evaluate((html) => { const at = document.querySelector('.pane-ai .scroll') || document.querySelector('.pane-ai'); if (!at) return false; const d = document.createElement('div'); d.innerHTML = html; at.append(d); d.scrollIntoView(); return true; }, AGENT_SAMPLE)) await run('AI agent at work');
  await page.getByRole('button', { name: /Settings/ }).first().click().catch(() => {});
  await page.waitForTimeout(250); await run('settings');
  await page.keyboard.press('Control+k'); await page.waitForTimeout(250); await run('palette');
  await ctx.close();
  return out;
}

export function summarize(themeId, rows) {
  const bad = rows.flatMap((r) => r.bad.map((b) => ({ ...b, where: r.where })));
  return { theme: themeId, checked: rows.reduce((n, r) => n + r.checked, 0), unmeasured: rows.reduce((n, r) => n + r.unmeasured.length, 0), bad };
}
