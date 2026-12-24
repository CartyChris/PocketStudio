---
id: html5-canvas
title: HTML5 canvas games in one file
kind: system
when: you write a browser game, or a remake of a console game, as one HTML file
tags: html, canvas, javascript, web audio, requestanimationframe, single file, csp
systems: html
---
One HTML file, no external request, no eval, no build step. That runs in the preview, in an artifact and from a phone's file list.

## Skeleton that is correct on every screen
```html
<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Game</title>
<style>
html,body{margin:0;height:100%;background:#101018;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none}
canvas{display:block;margin:auto;image-rendering:pixelated}
</style>
<canvas id="c" width="240" height="160"></canvas>
<script>
const cv = document.getElementById('c'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
g.imageSmoothingEnabled = false;
function fit() { const s = Math.min(innerWidth / W, innerHeight / H), k = s >= 2 ? Math.floor(s) : s; cv.style.width = W * k + 'px'; cv.style.height = H * k + 'px'; }
addEventListener('resize', fit); fit();
const held = new Set(), hit = new Set();
addEventListener('keydown', (e) => { if (!e.repeat) { held.add(e.code); hit.add(e.code); } if (/Arrow|Space/.test(e.code)) e.preventDefault(); });
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());
let x = 100, t = 0;
function update() { t++; if (held.has('ArrowLeft')) x -= 2; if (held.has('ArrowRight')) x += 2; x = Math.max(0, Math.min(W - 8, x)); }
function draw() { g.fillStyle = '#20304c'; g.fillRect(0, 0, W, H); g.fillStyle = '#ffd040'; g.fillRect(x | 0, 140, 8, 8); }
const STEP = 1000 / 60; let last = 0, acc = 0;
requestAnimationFrame(function loop(now) {
  acc += Math.min(100, now - (last || now)); last = now;
  while (acc >= STEP - 0.01) { update(); hit.clear(); acc -= STEP; }
  draw(); requestAnimationFrame(loop);
});
</script></html>
```

## Limits
- iPhone canvas memory: keep each canvas under 4096x4096 and few of them. Set `width = 0` to free one.
- `localStorage` may throw: wrap it (kb:save-data).
- Never use `alert`, `prompt` or `confirm`: they freeze the game loop, and inside Claude they cannot wait for an answer (`confirm` says OK, `prompt` returns its default). Draw the message in the game.
- In a strict page: no inline event attributes that need unsafe rules, no `new Function`, no remote fonts or scripts. Data URLs and Blob images work.
- `getImageData` fails on images from another origin; inlined data URLs are fine.

## Sprites from text
```js
function sprite(rows, pal) {                      // '.' is see-through
  const c = document.createElement('canvas'); c.width = rows[0].length; c.height = rows.length;
  const q = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, i) => { if (ch !== '.') { q.fillStyle = pal[parseInt(ch, 16)]; q.fillRect(i, y, 1, 1); } }));
  return c;
}
```
Draw once to a small canvas, then `drawImage` each frame. Flip with `g.save(); g.translate(x + w, y); g.scale(-1, 1); g.drawImage(s, 0, 0); g.restore()`.

## Paletted framebuffer (for console remakes)
```js
const img = g.createImageData(W, H), px = new Uint32Array(img.data.buffer);
const pal = Uint32Array.from({ length: 256 }, (_, i) => 0xff000000 | (i << 16) | (i << 8) | i);   // 0xAABBGGRR
const fb = new Uint8Array(W * H);
function present() { for (let i = 0; i < fb.length; i++) px[i] = pal[fb[i]]; g.putImageData(img, 0, 0); }
```

## Sound without files
```js
let ac;
addEventListener('pointerdown', () => { ac = ac || new AudioContext(); ac.resume(); });
function beep(hz, ms = 80, type = 'square', vol = 0.15, slide = 0) {
  if (!ac) return;
  const t = ac.currentTime, o = ac.createOscillator(), v = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(hz, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, hz + slide), t + ms / 1000);
  v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
  o.connect(v).connect(ac.destination); o.start(t); o.stop(t + ms / 1000);
}
```
Hit `beep(160, 120, 'sawtooth', 0.2, -100)`, coin `beep(990, 60)` then `beep(1320, 140)` 60 ms later, jump `beep(300, 120, 'square', 0.12, 300)`.

## Budget
16.7 ms per frame at 60 Hz, aim for 6 ms on a desktop because phones are 3 to 5 times slower. Safe on phones: 300 to 1000 small `drawImage` calls. Avoid per frame: new arrays and closures, `shadowBlur`, `filter`, text with changing fonts, reading pixels back.

## Five common bugs
| On screen | Cause |
|---|---|
| Runs twice as fast on some phones | movement per refresh on a 120 Hz screen; use the fixed step above |
| Blurry pixels | canvas sized by CSS only, or drawing at fractional positions |
| No sound on phones | AudioContext made before the first touch |
| Character keeps running | keyup lost when the window lost focus; clear on blur |
| Teleport after switching tabs | no cap on the elapsed time |
