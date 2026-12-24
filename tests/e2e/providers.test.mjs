// AI providers end to end against `next start` (run `npm run build` first). The server is started with a
// built-in AI key so that path shows up; provider traffic is intercepted in the browser (no live providers here).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3219, URL0 = 'http://localhost:' + PORT;
let server, browser;

before(async () => {
  server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore', env: { ...process.env, PF_FREE_AI_KEY: 'gsk_' + 'h'.repeat(40), PF_FREE_AI_PROVIDER: 'groq', PF_FREE_AI_MODELS: 'openai/gpt-oss-120b,openai/gpt-oss-20b' } });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

const reply = (text) => ({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n' });
async function open(viewport = { width: 1100, height: 820 }) {
  const ctx0 = await browser.newContext({ viewport }); await ctx0.addInitScript(() => { try { if (!localStorage.getItem('pforge.cloud.prefs.v1')) localStorage.setItem('pforge.cloud.prefs.v1', '{"aiAgent":false}'); } catch { /* a sandboxed preview frame */ } }); const page = await ctx0.newPage();
  const relayed = [];
  await page.route('**/api/ai/chat', async (r) => { relayed.push({ headers: r.request().headers(), body: JSON.parse(r.request().postData() || '{}') }); await r.fulfill(reply('Here is a plan.')); });
  await page.route('https://openrouter.ai/api/v1/models', (r) => r.fulfill({ json: { data: [
    { id: 'cognitivecomputations/dolphin-mistral-24b-venice-edition:free', name: 'Venice: Uncensored (free)', context_length: 32768, pricing: { prompt: '0', completion: '0' } },
    { id: 'qwen/qwen3-coder:free', name: 'Qwen3 Coder (free)', context_length: 262144, pricing: { prompt: '0', completion: '0' } },
    { id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5', context_length: 200000, pricing: { prompt: '0.000003', completion: '0.000015' } }] } }));
  await page.route('**/api/ai/models', (r) => (r.request().method() === 'GET' ? r.fulfill({ status: 502, json: { error: 'offline' } }) : r.fulfill({ json: { models: [{ id: 'openai/gpt-oss-120b', name: 'openai/gpt-oss-120b', ctx: 131072, inPrice: -1, outPrice: -1, vision: false, free: true, created: 0 }] } })));
  await page.goto(URL0);
  await page.waitForSelector('.forge-label');
  return { page, relayed };
}
const ai = (page) => page.click('.nav-btn:has-text("AI")');

test('built-in AI: offered with no setup, sends through the relay with an allowed model', { timeout: 90000 }, async () => {
  const { page, relayed } = await open();
  assert.deepEqual(await page.evaluate(() => fetch('/api/ai/house').then((r) => r.json())), { enabled: true, provider: 'groq', label: 'Groq', models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'], anyFree: false, needsCode: false, limit: 30 });
  await ai(page);
  // With built-in AI on, a fresh visitor is connected straight away.
  await page.waitForSelector('.model-btn');
  assert.match(await page.locator('.model-btn').innerText(), /Built-in · openai\/gpt-oss-120b/);
  await page.fill('.composer textarea', 'A tiny clicker game');
  await page.click('.composer .send');
  await page.waitForSelector('.msg.assistant:has-text("Here is a plan.")');
  assert.equal(relayed[0].headers['x-pf-provider'], 'house');
  assert.equal(relayed[0].headers['x-pf-key'], undefined, 'no key is sent for the built-in AI');
  assert.equal(relayed[0].body.model, 'openai/gpt-oss-120b');
  // Groq's free tier caps tokens per minute, so the context sent is trimmed accordingly.
  assert.ok(JSON.stringify(relayed[0].body.messages).length < 40000);
  await page.context().close();
});

test('free-key provider: paste a Groq key, model list via relay, chat via relay with the key', { timeout: 90000 }, async () => {
  const { page, relayed } = await open({ width: 390, height: 844 });
  await ai(page);
  await page.click('.chat .bar .ibtn[aria-label="AI options"], .bar [aria-label="AI options"]');
  await page.click('.menu button:has-text("AI providers and keys")');
  await page.click('.sheet .aprow-head:has-text("Groq")');
  await page.fill('.sheet input[aria-label="Groq API key"]', 'not-a-key');
  await page.click('.sheet .aprow.open button:has-text("Save")');
  await page.waitForSelector('.toast:has-text("does not look like a Groq key")');
  await page.fill('.sheet input[aria-label="Groq API key"]', 'gsk_' + 'u'.repeat(40));
  await page.click('.sheet .aprow.open button:has-text("Save")');
  await page.waitForSelector('.toast:has-text("Groq connected")');
  assert.match(await page.locator('.model-btn').innerText(), /Groq · openai\/gpt-oss-120b/);
  await page.click('.model-btn');
  await page.waitForSelector('.sheet .model-row:has-text("GPT-OSS 120B")');
  assert.match(await page.locator('.sheet .ptabs').innerText(), /Built-in.*Groq/s);
  await page.keyboard.press('Escape');
  await page.fill('.composer textarea', 'Make the button bigger');
  await page.click('.composer .send');
  await page.waitForSelector('.msg.assistant:has-text("Here is a plan.")');
  const last = relayed.at(-1);
  assert.equal(last.headers['x-pf-provider'], 'groq'); assert.equal(last.headers['x-pf-key'], 'gsk_' + 'u'.repeat(40));
  // The key is in this browser only, under the provider's slot.
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('pforge.ai.keys')).groq), 'gsk_' + 'u'.repeat(40));
  await page.screenshot({ path: join(root, 'tests', '.out', 'providers-mobile.png') });
  await page.context().close();
});

test('uncensored model: filter on OpenRouter, pick Venice (free), ROM request goes direct with ROM facts', { timeout: 120000 }, async () => {
  const { page } = await open();
  let direct = null;
  await page.route('https://openrouter.ai/api/v1/chat/completions', async (r) => { direct = JSON.parse(r.request().postData()); await r.fulfill({ ...reply('Sure, here is a mod.'), headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' } }); });
  await page.evaluate(() => localStorage.setItem('pforge.or.key', 'sk-or-v1-' + 'v'.repeat(48)));
  await page.reload(); await page.waitForSelector('.forge-label');
  await page.click('.tpl:has-text("NES homebrew")');
  await ai(page);
  await page.click('.model-btn');
  await page.click('.sheet .ptabs button:has-text("OpenRouter")');
  await page.click('.sheet label:has-text("Fewer refusals")');
  await page.waitForSelector('.sheet .note:has-text("weaker at precise code")');
  const rows = await page.locator('.sheet .models .model-row').allInnerTexts();
  assert.equal(rows.length, 1, 'only the uncensored model is listed: ' + rows.join(' | '));
  assert.match(rows[0], /Venice.*Free.*Fewer refusals/s);
  await page.click('.sheet .model-row:has-text("Venice")');
  await page.fill('.composer textarea', 'Give me infinite lives');
  await page.click('.composer .send');
  await page.waitForSelector('.msg.assistant:has-text("Sure, here is a mod.")');
  assert.equal(direct.model, 'cognitivecomputations/dolphin-mistral-24b-venice-edition:free');
  const user = direct.messages.at(-1).content;
  assert.match(user, /# ROM: color-lab\.nes/); assert.match(user, /0x000010: "POCKETFORGE NES"/);
  // The 32k window of this model limits the context sent.
  assert.ok(JSON.stringify(direct.messages).length < 70000);
  await page.context().close();
});

test('local model: address saved, unreachable server explained, no relay used', { timeout: 60000 }, async () => {
  const { page, relayed } = await open();
  await page.route('http://localhost:11434/**', (r) => r.abort('connectionrefused'));
  await ai(page);
  await page.click('[aria-label="AI options"]');
  await page.click('.menu button:has-text("AI providers and keys")');
  await page.click('.sheet .aprow-head:has-text("Your computer")');
  await page.click('.sheet .aprow.open button:has-text("Connect")');
  await page.waitForSelector('.toast:has-text("did not answer yet")');
  assert.match(await page.locator('.model-btn').innerText(), /Your computer · dolphin3/);
  await page.fill('.composer textarea', 'hello');
  await page.click('.composer .send');
  await page.waitForSelector('.note.bad:has-text("OLLAMA_ORIGINS")');
  assert.equal(relayed.length, 0, 'local models are never relayed through the site');
  await page.context().close();
});
