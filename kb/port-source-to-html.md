---
id: port-source-to-html
title: Port a game's source code to HTML
kind: playbook
when: you have source code (C, Pygame, LÖVE, Unity, Godot) and need it to run in a browser as one HTML file
tags: port, html, source, c, sdl, pygame, love2d, lua, unity, godot, javascript, wasm, export
systems: html
---
## Pick the route
| Source | Small game (under about 3000 lines) | Large game |
|---|---|---|
| C or C++ with SDL | rewrite the platform layer in JavaScript, translate the logic | compile to WASM outside this app, embed as base64 |
| Pygame | translate to JavaScript | same; there is no small Python runtime for one file |
| LÖVE (Lua) | translate to JavaScript | a web build of LÖVE made outside, then embedded |
| Unity, Godot | rebuild the core loop natively | use the engine's own web export, made by the person |
| Our gba or nds C | build the ROM, then kb:port-rom-to-html route A | same |

Translate when you can read all of it. A 500-line game takes one pass and gives a small file that anyone can edit.

## Step 0 Map the source
List: entry point, main loop and its rate, every global that changes, input calls, draw calls, sound calls, files loaded, random numbers, time calls. Port in that order. Anything not in the list will surprise you later.

## The loop is the hard part
Desktop code blocks: `while running: ... clock.tick(60)`. A browser page must return after each frame. Move the body of the loop into a function and call it at a fixed rate:
```js
let last = 0, acc = 0;
const STEP = 1000 / 60;
function frame(now) {
  acc += Math.min(100, now - last); last = now;      // never catch up more than 100 ms
  while (acc >= STEP) { update(); acc -= STEP; }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame((t) => { last = t; frame(t); });
```
Nested loops (a menu that has its own while loop) become states: `state = 'menu'`.

## From Pygame
| Pygame | Browser |
|---|---|
| `Rect(x,y,w,h)`, `colliderect` | `a.x < b.x+b.w && b.x < a.x+a.w && a.y < b.y+b.h && b.y < a.y+a.h` |
| `screen.blit(img,(x,y))` | `ctx.drawImage(img, x, y)` |
| `draw.rect(s, c, r)` | `ctx.fillStyle=c; ctx.fillRect(...)` |
| `key.get_pressed()[K_LEFT]` | a Set filled by keydown and keyup, using `e.code` |
| `KEYDOWN` event | an "hit" Set cleared after each update |
| `font.render` | `ctx.fillText` (y is the baseline: add the font height) |
| `time.get_ticks()` | count frames, or `performance.now()` |
| `mixer.Sound` | Web Audio buffer or oscillator |

Python traps: `//` and `%` round down for negatives, so use `Math.floor(a/b)` and `((a%b)+b)%b`; `random.randint(a,b)` includes b; removing from a list while looping over it; integers never overflow.

## From LÖVE
- `love.load` runs once, `love.update(dt)` and `love.draw()` become update and draw. Speeds are per second: keep `dt = 1/60`.
- Lua tables count from 1. Convert to 0 and re-check every loop bound and `#t`.
- Colours are 0 to 1. `love.graphics.push/translate/pop` are `ctx.save/translate/restore`. Only nil and false are false: 0 and "" are true.

## From C and SDL
- `int` arithmetic wraps and truncates: `(a / b) | 0`, `Math.imul(a, b)`, `x & 255` for u8, `(x << 24) >> 24` for s8, `x >>> 0` for u32.
- Structs become objects; arrays of structs that are hot become typed arrays. Struct copies in C are real copies: use `{ ...a }`.
- `rand()` differs per platform. Carry your own generator so replays match:
```js
let seed = 1;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; };
```
- A paletted framebuffer: keep a `Uint8Array` of indices and a `Uint32Array(256)` of colours (bytes in memory are R,G,B,A, so write `0xAABBGGRR`), then `putImageData` once per frame.

## Unity and Godot web exports
- They need the engine to export; it cannot be done here. Ask for the exported folder.
- Turn off compression (or decompress first), turn off threads (threads need special server headers), embed .wasm and .data as base64, and hand the loader a Blob or byte array in place of its fetch.
- Expect 10 to 40 MB. For a small 2D game a native rebuild from the scripts is lighter and works better on phones.
- Script values such as speed and gravity are in units per second. Unity: 9.81 x gravityScale, usually 100 pixels per unit. Godot: y points down, already in pixels.

## Assets
Inline everything as data URLs. Use sprite sheets below 2048 px. Replace system fonts with a small pixel font. Draw missing art as shapes and list it in the report rather than leaving blank boxes.

## Done when
- [ ] One HTML file, no external request, no eval, runs with the network off
- [ ] Same rules at the same speed on 60 and 120 Hz screens
- [ ] Touch controls exist (kb:touch-controls); sound starts after a tap
- [ ] The first minute was compared with the original, or the report says it was not possible
