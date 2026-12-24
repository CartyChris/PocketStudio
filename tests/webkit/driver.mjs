// A small WebDriver client for WebKitGTK (the engine family of Safari on iPhone, iPad and Mac), so the studio and its HTML
// ports can be tested outside Chromium. Needs: apt install webkit2gtk-driver xvfb.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
const BROWSER = ['/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', '/usr/lib/aarch64-linux-gnu/webkit2gtk-4.1/MiniBrowser', '/usr/libexec/webkit2gtk-4.1/MiniBrowser'].find(existsSync);
export const available = !!BROWSER && spawnSync('sh', ['-c', 'command -v WebKitWebDriver && command -v Xvfb']).status === 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function openWebKit({ port = 4567, width = 420, height = 900, display = ':97' } = {}) {
  const x = spawn('Xvfb', [display, '-screen', '0', '1280x1000x24'], { stdio: 'ignore' }), env = { ...process.env, DISPLAY: display, WEBKIT_DISABLE_COMPOSITING_MODE: '', LIBGL_ALWAYS_SOFTWARE: '1', NO_PROXY: 'localhost,127.0.0.1' }; for (const k of ['http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY']) delete env[k];
  await sleep(500); const d = spawn('WebKitWebDriver', ['--port=' + port], { env, stdio: 'ignore' }), stop = () => { d.kill(); x.kill(); }, base = 'http://127.0.0.1:' + port;
  const call = async (method, path, body) => { const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), j = await r.json(); if (!r.ok) throw new Error((j.value?.error || r.status) + ': ' + (j.value?.message || '')); return j.value; };
  process.on('exit', stop);
  for (let i = 0; i < 40; i++) { try { await call('GET', '/status'); break; } catch { await sleep(150); } }
  const s = await call('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: BROWSER, args: ['--automation', '--geometry=' + width + 'x' + height] }, acceptInsecureCerts: true } } }), at = '/session/' + s.sessionId;
  await call('POST', at + '/timeouts', { script: 60000, pageLoad: 60000 });
  const page = {
    info: s.capabilities, goto: (url) => call('POST', at + '/url', { url }),
    /** Runs a function in the page; it may be async and take JSON arguments. */
    eval: (fn, ...args) => call('POST', at + '/execute/async', { script: `const done = arguments[arguments.length - 1], a = Array.prototype.slice.call(arguments, 0, -1); Promise.resolve().then(() => (${fn})(...a)).then((v) => done({ ok: v === undefined ? null : v }), (e) => done({ error: String(e && e.stack || e) }));`, args }).then((v) => { if (v?.error) throw new Error(v.error); return v?.ok; }),
    async until(fn, what, ms = 60000, ...args) { const t = Date.now(); let last; while (Date.now() - t < ms) { try { last = await page.eval(fn, ...args); if (last) return last; } catch (e) { last = e.message; } await sleep(250); } throw new Error('Timed out: ' + what + ' (last: ' + JSON.stringify(last)?.slice(0, 300) + ')'); },
    /** Clicks the first visible match; retries while a sheet is still sliding in. */
    async click(css, text) { const el = await page.until((c, t) => { const list = [...document.querySelectorAll(c)].filter((e) => (!t || e.innerText.includes(t)) && e.getClientRects().length); if (!list[0]) return null; list[0].setAttribute('data-wd', '1'); list[0].scrollIntoView({ block: 'center' }); return true; }, 'element ' + css + (text ? ' "' + text + '"' : ''), 30000, css, text || ''); void el; const e = await call('POST', at + '/element', { using: 'css selector', value: '[data-wd]' }); for (let i = 0; ; i++) { try { await call('POST', at + '/element/' + Object.values(e)[0] + '/click', {}); break; } catch (x) { if (i > 25 || !/intercepted|not interactable/.test(x.message)) throw x; await sleep(200); } } await page.eval(() => document.querySelectorAll('[data-wd]').forEach((n) => n.removeAttribute('data-wd'))).catch(() => {}); },
    async frame(css) { if (!css) return call('POST', at + '/frame', { id: null }); const e = await call('POST', at + '/element', { using: 'css selector', value: css }); return call('POST', at + '/frame', { id: e }); },
    async shot(file) { writeFileSync(file, Buffer.from(await call('GET', at + '/screenshot'), 'base64')); },
    async close() { await call('DELETE', at).catch(() => {}); stop(); }
  };
  return page;
}
