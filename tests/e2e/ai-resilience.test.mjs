// When the AI connection is not perfect, on a phone and on a laptop: waits with "Try now", another provider that carries
// on, replies in parts, an agent that goes on after a reload, messages while it works, and Claude's own API.
// Runs against `next start` (npm run build first). Every provider is answered in the browser, none is really called.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onFail } from '../onfail.mjs';
const { chromium } = await import('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), out = join(root, 'tests', '.out'), PORT = 3261, URL0 = 'http://localhost:' + PORT;
let server, browser; mkdirSync(out, { recursive: true });
before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore', env: { ...process.env, PF_FREE_AI_KEY: '' } });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });
onFail(() => browser, 'ai-resilience');

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, LAPTOP = { viewport: { width: 1366, height: 768 } };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access' };
const sse = (text, finish = 'stop', delta = {}) => ({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: text, ...delta }, finish_reason: finish }], usage: { prompt_tokens: 1200, completion_tokens: 80 } }) + '\n\ndata: [DONE]\n\n' });
const limited = (message, headers = {}) => ({ status: 429, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ error: { message } }) });
/** A visitor with keys for Groq (always relayed by this site) and Gemini (called directly). `answer` gets the request body. */
async function open(device, { agent, groq, gemini }) {
  const ctx = await browser.newContext(device), page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((on) => { try {
    if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', JSON.stringify({ aiAgent: on, warnLeave: false, aiAutoRun: false, aiProvider: 'groq', aiModel: 'openai/gpt-oss-120b' }));
    localStorage.setItem('pforge.ai.keys', JSON.stringify({ groq: 'gsk_' + 'g'.repeat(30), gemini: 'AIza' + 'x'.repeat(35) }));
  } catch { /* a sandboxed preview frame */ } }, agent);
  await page.route('**/api/ai/models', (r) => r.fulfill({ json: { models: [] } }));
  await page.route('https://generativelanguage.googleapis.com/**', async (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors }); if (!r.request().url().endsWith('/chat/completions')) return r.fulfill({ headers: cors, json: { data: [] } }); return r.fulfill(await gemini(JSON.parse(r.request().postData()))); });
  await page.route('**/api/ai/chat', async (r) => { const a = await groq(JSON.parse(r.request().postData())); await r.fulfill(a).catch(() => { /* the page went away */ }); });
  await page.goto(URL0); await page.click('.nav-btn:has-text("AI")'); await page.waitForSelector('.composer textarea');
  return { ctx, page, errors, send: async (t) => { await page.fill('.composer textarea', t); await page.click('.composer .send'); } };
}
/** Asks the page again and again: a promise is true to waitForFunction before it has an answer. */
const until = async (page, ask) => { for (let i = 0; i < 80; i++) { if (await page.evaluate(ask)) return; await page.waitForTimeout(250); } assert.fail('nothing was stored in 20 seconds'); };
const fits = async (page) => { assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.pane-ai .note, .pane-ai .ai-delay, .pane-ai .ai-queue, .pane-ai .composer')].every((e) => { const b = e.getBoundingClientRect(); return b.left >= -1 && b.right <= innerWidth + 1; })), 'nothing is cut off at the sides'); };
const told = (body) => { const c = body.messages.at(-1).content; return typeof c === 'string' ? c : c.map((x) => x.text || '').join('\n'); };

for (const [name, device] of [['phone', PHONE], ['laptop', LAPTOP]]) {
  test(name + ': a limit shows a countdown, "Try now" goes on at once, thinking is folded away and tokens are counted', { timeout: 60000 }, async () => {
    let n = 0; const { ctx, page, errors, send } = await open(device, { agent: false, groq: () => (++n === 1 ? limited('Rate limit reached for tokens per minute', { 'retry-after': '40' }) : sse('<think>secret plan</think>All good.')) });
    await send('Say hello'); await page.waitForSelector('.ai-delay:has-text("Next try in")'); await fits(page); await page.screenshot({ path: join(out, 'ai-wait-' + name + '.png') });
    assert.equal(n, 1); await page.click('.ai-delay button:has-text("Try now")'); await page.waitForSelector('.msg.assistant:has-text("All good.")'); assert.equal(n, 2); assert.equal(await page.locator('.ai-delay').count(), 0);
    const msg = page.locator('.msg.assistant').last(); assert.ok(!(await msg.locator('.rich').innerText()).includes('secret plan')); assert.equal(await msg.locator('.ai-thought').getAttribute('open'), null);
    await msg.locator('.ai-thought summary').click(); assert.match(await msg.locator('.ai-thought p').innerText(), /secret plan/); assert.match(await msg.locator('.ai-usage').innerText(), /1\.2k tokens in, 80 out/);
    await page.click('[aria-label="AI options"]'); await page.waitForSelector('.menu button:has-text("This project: 1.2k tokens in")'); assert.deepEqual(errors, []); await ctx.close();
  });

  test(name + ': one provider runs out in the middle of a file, another one finishes that file', { timeout: 60000 }, async () => {
    let n = 0, asked; const start = '<pf-file path="index.html">\n<!doctype html><title>Moth lamp</title>\n<h1>Moth ';
    const { ctx, page, errors, send } = await open(device, { agent: false, groq: () => (++n === 1 ? sse(start, 'length') : limited('Rate limit reached: requests per day')), gemini: (b) => { asked = b; return sse('lamp</h1>\n</pf-file>\nOpen the preview.'); } });
    await send('A page about a moth lamp'); await page.waitForSelector('.ai-offer button:has-text("Go on with Google Gemini")'); await fits(page); await page.screenshot({ path: join(out, 'ai-offer-' + name + '.png') });
    await page.click('.ai-offer button:has-text("Go on with Google Gemini")'); await page.waitForSelector('.review:has-text("index.html")');
    assert.equal(asked.messages.at(-2).content, start); assert.match(told(asked), /inside <pf-file path="index\.html">/); assert.equal(await page.locator('.review .warn').count(), 0, 'nothing is missing');
    await page.click('.review button:has-text("Apply")'); await page.waitForSelector('.toast:has-text("Applied 1 change")'); assert.match(await page.locator('.model-btn').innerText(), /Gemini/);
    const text = await page.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('pocketforge-cloud'); r.onerror = rej; r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => res(q.result[0].files['index.html']); }; }));
    assert.equal(text, '<!doctype html><title>Moth lamp</title>\n<h1>Moth lamp</h1>\n'); assert.deepEqual(errors, []); await ctx.close();
  });

  test(name + ': the agent goes on after a reload, and hears what you say while it works', { timeout: 90000 }, async () => {
    const asked = [], gates = []; let hold = true;
    const { ctx, page, errors, send } = await open(device, { agent: true, groq: async (b) => {
      asked.push(b); const n = asked.length;
      if (n === 1) return sse('I will write the notes.\n<pf-file path="notes.txt">\nfirst\n</pf-file>\n<pf-call tool="files.list">{}</pf-call>');
      if (hold) await new Promise((r) => gates.push(r));
      return sse(n === 3 ? '<pf-call tool="files.read">{"path":"notes.txt"}</pf-call>' : '<pf-done>The notes are written.</pf-done>');
    } });
    await send('Write some notes'); await page.waitForSelector('.ag-step:has-text("step 2")');
    await until(page, () => new Promise((res) => { const r = indexedDB.open('pocketforge-cloud'); r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => { r.result.close(); res(q.result[0]?.agentRun?.step === 1); }; }; }));
    await page.reload(); gates.splice(0).forEach((g) => g()); await page.click('.nav-btn:has-text("AI")');
    await page.waitForSelector('.ai-resume:has-text("The AI stopped at step 2 when the page closed")'); await fits(page); await page.screenshot({ path: join(out, 'ai-resume-' + name + '.png') });
    await page.click('.ai-resume button:has-text("Continue")'); await page.waitForSelector('.ag-step:has-text("step 2")'); assert.equal(await page.locator('.ai-resume').count(), 0);
    await page.fill('.composer textarea', 'Use blue'); await page.click('.composer .send'); await page.waitForSelector('.ai-queue li:has-text("Will tell the AI at its next step")');
    await page.fill('.composer textarea', 'Never mind this'); await page.click('.composer .send'); await fits(page); await page.click('.ai-queue li:has-text("Never mind this") button:has-text("Take back")'); assert.equal(await page.locator('.ai-queue li').count(), 1);
    await page.screenshot({ path: join(out, 'ai-say-' + name + '.png') });
    hold = false; gates.splice(0).forEach((g) => g()); await page.waitForSelector('.msg.assistant:has-text("The notes are written.")');
    assert.equal(asked.length, 4); assert.match(told(asked[2]), /interrupted here/); assert.match(told(asked[3]), /The person says now\nUse blue/); assert.ok(!JSON.stringify(asked[3]).includes('Never mind this'));
    assert.equal(await page.locator('.ai-queue li').count(), 0); assert.equal(await page.locator('.ai-resume').count(), 0); assert.deepEqual(errors, []); await ctx.close();
  });
}

test("Claude's own API: paste a key, the newest Sonnet of the live list is used, the key goes to Anthropic only", { timeout: 60000 }, async () => {
  const { ctx, page, errors, send } = await open(PHONE, { agent: false, groq: () => limited('no') }), key = 'sk-ant-' + 'x'.repeat(40), calls = [], ev = (o) => 'event: ' + o.type + '\ndata: ' + JSON.stringify(o) + '\n\n';
  page.on('request', (r) => { if (JSON.stringify(r.headers()).includes(key) || (r.postData() || '').includes(key)) calls.push(new URL(r.url()).host); });
  let body; await page.route('https://api.anthropic.com/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (r.request().url().includes('/v1/models')) return r.fulfill({ headers: cors, json: { data: [{ id: 'claude-opus-9', display_name: 'Claude Opus 9', created_at: '2026-12-02T00:00:00Z' }, { id: 'claude-sonnet-9', display_name: 'Claude Sonnet 9', created_at: '2026-12-01T00:00:00Z', max_input_tokens: 1000000 }] } });
    body = JSON.parse(r.request().postData());
    return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: ev({ type: 'message_start', message: { model: 'claude-sonnet-9', usage: { input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 1 } } }) + ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hello from Claude.' } }) + ev({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 12 } }) + ev({ type: 'message_stop' }) });
  });
  await page.click('[aria-label="AI options"]'); await page.click('.menu button:has-text("AI providers and keys")'); await page.click('.sheet .aprow-head:has-text("Claude (Anthropic)")');
  await page.fill('.sheet input[aria-label="Claude (Anthropic) API key"]', key); await page.click('.sheet .aprow.open button:has-text("Save")'); await page.waitForSelector('.toast:has-text("Claude (Anthropic) connected")');
  assert.match(await page.locator('.model-btn').innerText(), /Claude · claude-sonnet-9/); await send('Hi'); await page.waitForSelector('.msg.assistant:has-text("Hello from Claude.")');
  assert.equal(body.model, 'claude-sonnet-9'); assert.equal(body.messages.at(-1).role, 'user'); assert.ok(body.system[0].cache_control); assert.ok(body.max_tokens > 1000);
  assert.match(await page.locator('.msg.assistant .ai-usage').last().innerText(), /1k tokens in \(900 from cache\), 12 out/); assert.deepEqual([...new Set(calls)], ['api.anthropic.com']); assert.deepEqual(errors, []); await ctx.close();
});

test('an error can be tried again, a message edited and sent again, and code copied', { timeout: 60000 }, async () => {
  let n = 0; const { ctx, page, errors, send } = await open(PHONE, { agent: false, groq: () => (++n === 1 ? { status: 401, json: { error: { message: 'bad key' } } } : sse(n === 2 ? 'Use this:\n```js\nlet a = 1;\n```' : 'Second answer.')) });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL0 });
  await send('First question'); await page.click('.note.bad button:has-text("Try again")'); await page.waitForSelector('.rt-code:has-text("let a = 1;")'); assert.equal(await page.locator('.msg.user').count(), 1);
  await page.click('.rt-copy'); await page.waitForSelector('.rt-copy:has-text("Copied")'); assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'let a = 1;');
  await page.click('.msg.user .ai-edit'); assert.equal(await page.inputValue('.composer textarea'), 'First question'); assert.equal(await page.locator('.msg').count(), 0);
  await page.click('.toast button:has-text("Undo")'); await page.waitForSelector('.rt-code'); await page.click('.msg.user .ai-edit');
  await send('Second question'); await page.waitForSelector('.msg.assistant:has-text("Second answer.")'); assert.deepEqual(await page.locator('.msg.user .rich').allInnerTexts(), ['Second question']); assert.equal(n, 3); assert.deepEqual(errors, []); await ctx.close();
});
