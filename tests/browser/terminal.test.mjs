// End-to-end terminal test: real pfterm.py + real browser client + xterm.js.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
let pass = 0, fail = 0; const fails = [];
const check = (n, ok, d) => { ok ? pass++ : (fail++, fails.push(n)); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d !== undefined ? '  -> ' + String(d).replace(/\s+/g, ' ').slice(0, 220) : '')); };
async function safe(n, fn) { try { await fn(); } catch (e) { fail++; fails.push(n); console.log('FAIL ' + n + ' (threw) -> ' + String(e.message).split('\n')[0]); } }

await build({ entryPoints: [join(here, 'terminal-entry.ts')], bundle: true, format: 'esm', outfile: join(out, 'terminal.js'), logLevel: 'warning' });
writeFileSync(join(out, 'terminal.html'), '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/xterm.css"></head><body><div id="t" style="width:800px;height:480px"></div><script type="module" src="/terminal.js"></script></body></html>');
const TOKEN = 'test-token-' + Math.random().toString(36).slice(2, 12);
const work = mkdtempSync(join(tmpdir(), 'pfterm-'));
const port = 47000 + Math.floor(Math.random() * 1000);
const proc = spawn('python3', [join(root, 'server', 'pfterm.py'), '--port', String(port), '--host', '127.0.0.1', '--root', work, '--token', TOKEN], { stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((r) => { proc.stdout.on('data', (d) => { if (/listening/.test(String(d))) r(); }); setTimeout(r, 3000); });
const srv = await serve([['/xterm.css', join(root, 'node_modules', '@xterm', 'xterm', 'css', 'xterm.css')], ['/', out + '/']]);
const web = 'http://127.0.0.1:' + srv.address().port, base = 'http://127.0.0.1:' + port, wsUrl = 'ws://127.0.0.1:' + port + '/pty';
const browser = await chromium.launch();
const page = await browser.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(web + '/terminal.html');
await page.waitForFunction(() => window.T_READY);
const plain = (t) => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');
const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await page.waitForTimeout(80); } return null; };

await safe('health and auth', async () => {
  check('/health answers without a token', (await (await fetch(base + '/health')).text()) === 'ok');
  check('requests without the token are refused', (await fetch(base + '/fs/list')).status === 401);
  check('a wrong token is refused', (await fetch(base + '/fs/list?token=nope-nope-nope-nope')).status === 401);
  const bad = await page.evaluate(([u]) => window.T.ws(u, 'wrong-token-xxxxxxxx').then(() => 'connected', (e) => 'refused: ' + e.message), [wsUrl]);
  check('WebSocket with a wrong token is refused', /^refused/.test(bad), bad);
});

await safe('WebSocket PTY', async () => {
  check('connects over WebSocket', (await page.evaluate(([u, t]) => window.T.ws(u, t), [wsUrl, TOKEN])) === 'ws');
  await page.evaluate(() => window.T.type('echo $((6*7)) $TERM\r'));
  check('shell runs commands and sees TERM=xterm-256color', !!(await until(async () => /42 xterm-256color/.test(await page.evaluate(() => window.T.out())))));
  await page.evaluate(() => window.T.resize(100, 30));
  await page.waitForTimeout(150);
  await page.evaluate(() => window.T.type('stty size\r'));
  check('resize reaches the PTY (stty size = 30 100)', !!(await until(async () => /30 100/.test(await page.evaluate(() => window.T.out())))));
  await page.evaluate(() => window.T.type("python3 -c \"print(input('name? ')[::-1])\"\r"));
  await until(async () => /name\? /.test(await page.evaluate(() => window.T.out())));
  await page.evaluate(() => window.T.type('abc\r'));
  // The reply may follow the prompt on the same line when the typed input is echoed before Python starts.
  const okIn = await until(async () => /(\n|name\? )cba\r?\n/.test(plain(await page.evaluate(() => window.T.out()))));
  check('interactive programs read keyboard input', !!okIn, JSON.stringify((await page.evaluate(() => window.T.out())).slice(-160)));
  await page.evaluate(() => window.T.type("printf '\\033[31mRED\\033[0m done\\n'\r"));
  check('xterm.js renders ANSI output', !!(await until(async () => /RED done/.test(await page.evaluate(() => window.T.screen())))));
  await page.evaluate(() => window.T.type('exit 3\r'));
  check('exit code is reported', (await until(async () => (await page.evaluate(() => window.T.exit())) === 3)) === true || (await page.evaluate(() => window.T.exit())) === 3, await page.evaluate(() => window.T.exit()));
});

await safe('SSE fallback', async () => {
  check('connects over SSE + POST', (await page.evaluate(([b, t]) => window.T.sse(b, t), [base, TOKEN])) === 'sse');
  await page.evaluate(() => window.T.type('echo sse-$((2+3))\r'));
  check('SSE transport carries output', !!(await until(async () => /sse-5/.test(await page.evaluate(() => window.T.out())))));
  for (const ch of 'echo fast-typing-ok') await page.evaluate((c) => window.T.type(c), ch);
  await page.evaluate(() => window.T.type('\r'));
  const okOrder = await until(async () => /\nfast-typing-ok/.test(plain(await page.evaluate(() => window.T.out()))));
  check('keystrokes stay in order over HTTP', !!okOrder, JSON.stringify((await page.evaluate(() => window.T.out())).slice(-200)));
  await page.evaluate(() => window.T.type('exit 4\r'));
  check('SSE reports the exit code', !!(await until(async () => (await page.evaluate(() => window.T.exit())) === 4)));
  const t = await page.evaluate(([b, tok]) => window.T.any([{ kind: 'ws', url: 'ws://127.0.0.1:1/pty', token: tok }, { kind: 'sse', base: b, token: tok }]), [base, TOKEN]);
  check('connectAny falls back from a failed WebSocket to SSE', t === 'sse', t);
  await page.evaluate(() => window.T.close());
});

await safe('file bridge', async () => {
  const r = await page.evaluate(([b, t]) => window.T.files(b, t), [base, TOKEN]);
  check('files are written and listed', JSON.stringify(r.listed) === JSON.stringify(['a.txt:5', 'sub/b.bin:256']), JSON.stringify(r.listed));
  check('text and binary read back byte-exact', r.a === 'hello' && r.binOk);
  check('paths outside the root are refused', /400|outside root/.test(r.traversal), r.traversal);
  check('deletes work', JSON.stringify(r.afterDelete) === JSON.stringify(['sub/b.bin']));
  check('nothing escaped the root', !existsSync(join(work, '..', 'escape.txt')));
});

check('terminal page has no errors', errs.length === 0, errs.join(' | '));
await browser.close(); srv.close(); proc.kill();
console.log('\nTerminal: ' + pass + ' passed, ' + fail + ' failed' + (fails.length ? '\n  failing: ' + fails.join(' | ') : ''));
process.exit(fail ? 1 : 0);
