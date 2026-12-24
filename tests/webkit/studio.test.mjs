// The studio in WebKit (Safari's engine), phone-sized window: it opens, compiles C for three consoles in its worker, plays the
// result, runs a web template, and exports. Uses `next start` on the last build, or WK_URL.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { available, openWebKit } from './driver.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), out = join(root, 'tests', '.out', 'webkit'), PORT = 3229, URL0 = process.env.WK_URL || 'http://localhost:' + PORT; mkdirSync(out, { recursive: true });
const skip = !available ? 'needs webkit2gtk-driver and xvfb' : !process.env.WK_URL && !existsSync(join(root, '.next', 'BUILD_ID')) ? 'run npm run build first' : false;
let page, server;
before(async () => {
  if (skip) return;
  if (!process.env.WK_URL) { server = spawn(join(root, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], { cwd: root, stdio: 'ignore' }); for (let i = 0; i < 60; i++) { try { if ((await fetch(URL0)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); } }
  page = await openWebKit({ port: 4568, display: ':98' });
});
after(async () => { await page?.close(); server?.kill(); });
const console_ = () => page.eval(() => [...document.querySelectorAll('.log')].map((x) => x.innerText).join('\n'));

test('opens and lists templates', { skip, timeout: 90000 }, async () => {
  await page.goto(URL0); await page.until(() => document.querySelectorAll('.tpl').length > 10, 'the templates'); await page.shot(join(out, 'studio.png'));
});
for (const [chip, name] of [['SNES', 'Crag Caper'], ['Genesis', 'Cinder Sprint'], ['PlayStation', 'Starfall']]) test(chip + ' example compiles and plays', { skip, timeout: 120000 }, async () => {
  await page.frame(null); await page.click('.nav-btn', 'Projects'); await page.click('.st-open'); await page.click('.st-tabs .chip', chip); await page.click('.st-card', name);
  await page.until((t) => document.querySelector('.brand-name')?.textContent.includes(t), 'the project to open', 30000, name);
  await page.until(() => document.querySelector('.pane-preview iframe'), 'the preview');
  let ok = false; for (let i = 0; i < 90 && !ok; i++) { try { await page.frame(null); await page.frame('.pane-preview iframe'); ok = await page.eval((t) => { const P = window.PocketPlayer; if (!P?.running || document.title.indexOf(t) < 0 && !document.getElementById('pp-meta')?.textContent.includes(t)) return false; const p = P.machine.picture(); return new Set(new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h)).size > 4; }, name); } catch { /* loading */ } if (!ok) await new Promise((r) => setTimeout(r, 700)); }
  const fps = ok ? await page.eval(async () => { const m = PocketPlayer.machine, f = m.frames, t = performance.now(); await new Promise((r) => setTimeout(r, 3000)); return (m.frames - f) / (performance.now() - t) * 1000; }) : 0;
  await page.frame(null); await page.shot(join(out, 'studio-' + chip + '.png')); assert.ok(ok, 'plays: ' + (await console_())); console.log(chip, fps.toFixed(1) + ' frames a second'); assert.ok(fps > 45, 'speed ' + fps);
});
// The EmulatorJS systems: Safari refuses controllers and sound inside a frame until it is told otherwise; the games must start and run all the same.
for (const [name, title, open] of [['Nintendo DS', 'New Nintendo DS game', async () => { await page.click('.tpl', 'New Nintendo DS game'); }], ['Nintendo 64', 'Coral Hop', async () => { await page.click('.st-open'); await page.click('.st-tabs .chip', 'N64'); await page.click('.st-card', 'Coral Hop'); }]]) test(name + ' starts in EmulatorJS and runs before the first tap', { skip, timeout: 150000 }, async () => {
  await page.frame(null); await page.click('.nav-btn', 'Projects'); await open();
  await page.until((t) => document.querySelector('.brand-name')?.textContent.includes(t), 'the project to open', 30000, title); await page.until(() => !document.querySelector('.stage-wait'), 'the build', 90000);
  let first = 0; for (let i = 0; i < 120 && !first; i++) { try { await page.frame(null); await page.frame('.pane-preview iframe'); first = await page.eval(() => (window.EJS_emulator?.started && EJS_emulator.gameManager?.getFrameNum()) || 0); } catch { /* not there yet */ } if (!first) await new Promise((r) => setTimeout(r, 600)); }
  await new Promise((r) => setTimeout(r, 4000)); const later = first ? await page.eval(() => EJS_emulator.gameManager.getFrameNum()) : 0, pads = await page.eval(() => navigator.getGamepads().length >= 0);
  await page.frame(null); await page.shot(join(out, 'studio-' + name.replace(' ', '-') + '.png'));
  assert.ok(first, 'starts: ' + (await page.eval(() => window.PocketStudio.logs().join('\n')))); assert.ok(later - first > 30, `runs: frame ${first} to ${later}`); assert.ok(pads); console.log(name, ((later - first) / 4).toFixed(1) + ' frames a second');
  assert.doesNotMatch(await page.eval(() => window.PocketStudio.logs().join('\n')), /^error/m);
});
