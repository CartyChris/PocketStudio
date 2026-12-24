---
id: touch-controls
title: Touch controls
kind: craft
when: an HTML game must be playable on a phone; virtual D-pad, buttons, swipe, tap
tags: touch, mobile, dpad, joystick, pointer, swipe, buttons, phone
systems: html
---
## Choose the simplest scheme that fits
| Game | Control |
|---|---|
| One verb (flap, stack, jump) | tap anywhere |
| Left and right | hold the left or right half of the screen |
| Grid or puzzle | swipe, 24 px threshold |
| Aim or steer | drag anywhere, relative to the first touch |
| Platformer, console port | D-pad left, 1 to 2 buttons right |

## Sizes and places
- Buttons 64 to 80 px wide, at least 48; gap 12 px; hit area 12 px larger than the drawing.
- Keep 16 px from the edges plus `env(safe-area-inset-*)`. Thumbs reach the lower third.
- Portrait: picture on top, controls below. Landscape: controls beside or over the picture at 35 percent opacity.
- D-pad: one 150 px area with a 12 px dead zone; compute the direction from the angle, so a thumb can slide.

## D-pad and buttons that handle several fingers
```html
<div id="pad" style="position:fixed;left:16px;bottom:24px;width:150px;height:150px;border-radius:50%;background:#fff3;touch-action:none"></div>
<div id="btnA" style="position:fixed;right:20px;bottom:60px;width:80px;height:80px;border-radius:50%;background:#fff5;touch-action:none"></div>
<script>
const keys = { left: false, right: false, up: false, down: false, a: false };
const pad = document.getElementById('pad'), btn = document.getElementById('btnA');
function dir(e) {
  const r = pad.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
  const far = Math.hypot(x, y) > 12, a = Math.abs(x), b = Math.abs(y);
  keys.left = far && x < 0 && a > b * 0.4; keys.right = far && x > 0 && a > b * 0.4;
  keys.up = far && y < 0 && b > a * 0.4; keys.down = far && y > 0 && b > a * 0.4;
}
const stop = () => { keys.left = keys.right = keys.up = keys.down = false; };
pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); dir(e); });
pad.addEventListener('pointermove', (e) => { if (pad.hasPointerCapture(e.pointerId)) dir(e); });
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(t, stop);
btn.addEventListener('pointerdown', (e) => { btn.setPointerCapture(e.pointerId); keys.a = true; });
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(t, () => { keys.a = false; });
</script>
```

## Stop the browser from interfering
- `touch-action: none` on the game area, `user-select: none`, and `contextmenu` with preventDefault.
- `overscroll-behavior: none` on body stops pull to refresh. Inputs with a font below 16 px make iPhones zoom.
- Vibration: `navigator.vibrate?.(10)` on hits; iPhones ignore it.

## Rules
- Show touch controls only after the first touch, or when `matchMedia('(pointer: coarse)')` matches. Keep the keyboard working.
- Never need three buttons at once. Never put a button where the thumb hides the action.
- Release everything on `blur` and `visibilitychange`, and pause.

## Checks
- [ ] Move and jump at the same time with two thumbs
- [ ] Slide off a button: it lets go
- [ ] 360x640 and 640x360: nothing is covered
- [ ] No zoom on double tap, no page scroll
