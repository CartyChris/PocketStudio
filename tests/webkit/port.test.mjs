// Single-file HTML ports in WebKit, opened from disk: one game per console starts, keeps pace, takes keys, saves and loads.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { available, openWebKit } from './driver.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), cli = join(root, 'public', 'vendor', 'pocket', 'pocket.mjs'), out = join(root, 'tests', '.out', 'webkit'); mkdirSync(out, { recursive: true });
const skip = !available ? 'needs webkit2gtk-driver and xvfb' : !existsSync(cli) ? 'run npm run build first' : false;
let page, dir; before(async () => { if (skip) return; dir = mkdtempSync(join(tmpdir(), 'pf-wk-')); page = await openWebKit(); }); after(async () => { await page?.close(); if (dir) rmSync(dir, { recursive: true, force: true }); });

for (const sys of (process.env.KIT_SYSTEMS || 'gb,gbc,nes,sms,gg,snes,genesis,pce,lynx,a7800,ps1').split(',')) test(sys + ' port runs in WebKit', { skip, timeout: 120000 }, async () => {
  const cwd = join(dir, sys); mkdirSync(cwd); for (const a of [['start', sys, 'platformer', 'WebKit Test'], ['port', 'WebKit Test']]) { const r = spawnSync(process.execPath, [cli, ...a], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr); }
  await page.goto(pathToFileURL(join(cwd, 'exports', readdirSync(join(cwd, 'exports'))[0])).href);
  await page.until(() => { const b = document.getElementById('pp-play'); return b && !b.disabled && b.textContent === 'Play'; }, 'the start screen'); await page.shot(join(out, sys + '-start.png'));
  await page.click('#pp-play'); await page.until(() => window.PocketPlayer?.running, 'the game to run');
  const a = await page.eval(async () => { const m = PocketPlayer.machine, f = m.frames, t = performance.now(); await new Promise((r) => setTimeout(r, 4000)); return { fps: (m.frames - f) / (performance.now() - t) * 1000, want: m.fps }; });
  const see = () => page.eval(() => { const p = PocketPlayer.machine.picture(), d = new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h); let h = 0; for (const v of d) h = (h * 31 + v) | 0; return { colours: new Set(d).size, h }; });
  const one = await see(); assert.ok(one.colours > 3, one.colours + ' colours');
  // real key events: Enter is Start, X is A
  let changed = false; for (const k of ['Enter', 'KeyX', 'ArrowRight']) { await page.eval(async (code) => { const key = { Enter: 'Enter', KeyX: 'x', ArrowRight: 'ArrowRight' }[code]; dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true })); await new Promise((r) => setTimeout(r, 300)); dispatchEvent(new KeyboardEvent('keyup', { code, key, bubbles: true })); await new Promise((r) => setTimeout(r, 400)); }, k); if ((await see()).h !== one.h) changed = true; } assert.ok(changed, 'keys change the picture');
  const same = await page.eval(() => { const m = PocketPlayer.machine; PocketPlayer.pause(); const s = m.saveState(), h = () => { const p = m.picture(); let v = 0; for (const x of p.data) v = (v * 31 + x) | 0; return v; }; m.run(5); const one = h(); m.run(60); m.loadState(s); m.run(5); const two = h(); PocketPlayer.resume(); return one === two; }); assert.ok(same, 'a loaded state goes on exactly the same');
  await page.shot(join(out, sys + '.png')); console.log(`${sys}: ${a.fps.toFixed(1)} of ${a.want.toFixed(1)} frames a second, ${one.colours} colours`);
  assert.ok(a.fps > a.want * (sys === 'ps1' ? 0.5 : 0.85), 'keeps pace: ' + a.fps.toFixed(1));
});
