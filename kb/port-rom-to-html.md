---
id: port-rom-to-html
title: Port a ROM to one HTML file
kind: playbook
when: you are asked to turn a console game (ROM) into an HTML file, exactly as it is or as a native remake
tags: port, html, single file, emulator, remake, canvas, convert, export, standalone
systems: html, gba, gb, gbc, nes, snes, genesis, sms, gg, a2600, pce
---
Two different jobs. Ask which one only if the request leaves it open; the default is A, because it is exact and fast.

| | A: exact port | B: native remake |
|---|---|---|
| What | the ROM plus an emulator core in one file | new HTML5 code that plays the same |
| Accuracy | same game, bit for bit | as good as your measurements |
| Size | core (1 to 3 MB) + ROM, x1.33 as base64 | often under 200 KB |
| Can be changed freely | only by modding the ROM | yes |
| Effort | minutes | hours; do it one screen at a time |

Port only games the person made or has the rights to. A single file that contains a commercial ROM must not be shared; say this once, plainly.

## The one-call port
`port.html` does part A completely: it builds the project or takes the game file, applies the mod, and writes `exports/<name>.html` with the exact game, emulator, touch controls, saves, rewind and picture filters. PocketCore systems (GBA, GB, GBC, NES, SNES, Genesis, Master System, Game Gear, Atari 2600 and 7800, Lynx, PC Engine, PlayStation programs) give 0.3 to 1.5 MB; DS, N64 and discs carry a bigger emulator. Do that first; go on to part B only when the person wants editable HTML5 code instead of the original game.

## A Exact single-file port
1. Apply the mod file first if there is one, so the port contains the modded game.
2. Put into one HTML file: core JavaScript, core WASM as base64, ROM as base64, a canvas, touch controls, a start button.
3. Decode without the network: `Uint8Array.from(atob(b64), c => c.charCodeAt(0))`, then `WebAssembly.instantiate(bytes, imports)`. No fetch, no CDN, no eval.
4. Start audio inside the first tap: create or resume the AudioContext in the pointer handler, or phones stay silent.
5. Run by time, not by refresh: consoles run near 59.7 to 60.1 frames per second and a phone may refresh at 120. Keep an accumulator (kb:html5-canvas).
6. Draw at native size, scale the canvas with CSS `image-rendering: pixelated`.
7. Save battery RAM and one save state to localStorage inside try/catch; artifacts and private windows may refuse storage.

Check: opens from a file with the network off; sound works after one tap; a save survives a reload; buttons fit a 360 px wide screen; no console errors.

## B1 Measure the original (before any code)
- Record 6 to 10 reference screenshots: title, start, first hit, power-up, death, game over. Keep the frame number and the inputs that lead there, so you can replay them.
- Find in RAM and write down: player x and y (with sub-pixels), velocity, state, timers, score, object table (stride and fields).
- Measure by playing with fixed inputs and logging those addresses each frame:

| Measure | How |
|---|---|
| Walk speed | difference in x per frame at full speed |
| Acceleration | frames from standing to full speed |
| Jump | list of y per frame from button press to landing; gives take-off speed and gravity |
| Short hop | same with a 2 frame press |
| Enemy speed, spawn gap | object table over 600 frames |
| Input delay | frames from press to first change of x |

- Gravity is the constant second difference of y. Speed usually lives in 8.8 or 4.4 fixed point: look for a fraction byte beside the pixel byte.

## B2 Extract the assets
- Tiles: decode video RAM while the scene is on screen, so compression no longer matters. Bit depth: NES and GB 2, SMS, Genesis, SNES and GBA 4 (GBA, SNES also 8).
- Palettes: read palette RAM at the same moment. 15-bit to 24-bit: `v = (c << 3) | (c >> 2)` per channel.
- Maps: read the tile map from video RAM, scroll, and stitch the screens together.
- Text: from the ROM or the tile map. Sounds: note frequencies and lengths from the sound registers, rebuilt with oscillators.
- Store as small arrays or one PNG data URL. Keep the console's own grid (8x8).

## B3 Rebuild the rules
Order: fixed 60 Hz loop, input, player movement, map collision, one enemy, scoring, death, the rest. Keep integer or fixed-point math with the original constants; floats drift.
```js
const FP = 256;                                     // 8.8, like the original
const p = { x: 40 * FP, y: 100 * FP, vx: 0, vy: 0, ground: false };
const K = { walk: 0x180, accel: 0x18, jump: -0x480, gravity: 0x28, fall: 0x400 };   // your measured values
function step(pad, solid) {
  const want = ((pad.right ? 1 : 0) - (pad.left ? 1 : 0)) * K.walk;
  p.vx += Math.sign(want - p.vx) * Math.min(K.accel, Math.abs(want - p.vx));
  if (pad.jumpHit && p.ground) { p.vy = K.jump; p.ground = false; }
  p.vy = Math.min(K.fall, p.vy + K.gravity);
  p.x += p.vx; p.y += p.vy;
  p.ground = false;
  const px = p.x >> 8, foot = (p.y >> 8) + 16;
  if (p.vy >= 0 && (solid(px + 2, foot) || solid(px + 13, foot))) { p.y = ((foot & ~7) - 16) * FP; p.vy = 0; p.ground = true; }
}
```

## B4 Compare side by side
1. Replay the same input list in the original and the remake.
2. Compare x and y at frames 30, 60, 120, 300. Allowed: 1 pixel. More means a wrong constant or a wrong order of update steps.
3. Put both screenshots next to each other at the same frame and list differences: position, colour, missing object, text.
4. Fix the largest difference, repeat. Order-of-update errors show up as a constant 1 frame offset.

## Checklist
- [ ] One file, no network request, no console errors
- [ ] Reference frames match (list the ones checked and the differences left)
- [ ] Walk, jump arc and enemy speed within 1 pixel over 120 frames
- [ ] Title, play, death, game over, restart
- [ ] Keyboard and touch; portrait and landscape; sound after the first tap
- [ ] The report names what is exact, what is approximated and what is missing
