---
id: game-feel
title: Game feel with numbers
kind: craft
when: a game works but feels stiff, floaty, weak or unfair; coyote time, jump buffer, shake, hit pause, easing
tags: juice, feel, coyote, buffer, shake, easing, hit pause, particles, feedback
systems: all
---
All times in frames at 60 per second.

## Forgiveness (the player should win ties)
| Trick | Value | How |
|---|---|---|
| Coyote time | 5 to 7 | still allow a jump this long after leaving a ledge |
| Jump buffer | 5 to 8 | a press just before landing jumps on landing |
| Short hop | cut upward speed to 40 % on release | gives height control |
| Hurt box | 60 to 75 % of the sprite, centred | grazes do not kill |
| Pick-up box | sprite + 2 to 4 pixels | collecting feels generous |
| Safe time after a hit | 60 to 90, blink every 4 | no double hits |
| Corner nudge | 2 to 4 pixels sideways | the head slips past a block edge |

```c
// build: gba
#include <pocket.h>
#define FLOOR (130 << 8)
static int y = FLOOR, vy, coyote, buffer;
void jump_step(u32 held, u32 hit) {
  bool ground = y >= FLOOR && vy >= 0;
  coyote = ground ? 6 : (coyote > 0 ? coyote - 1 : 0);
  buffer = (hit & KEY_A) ? 7 : (buffer > 0 ? buffer - 1 : 0);
  if (coyote && buffer) { vy = -1024; coyote = 0; buffer = 0; pk_beep(520, 3); }
  if (vy < -400 && !(held & KEY_A)) vy = -400;          /* short hop */
  vy += vy < 0 ? 44 : 72;                               /* fall faster than you rise */
  if (vy > 1280) vy = 1280;
  y += vy;
  if (y > FLOOR) { y = FLOOR; vy = 0; }
}
```

## Impact
- Hit pause: freeze the game (not the shake or sound) 2 to 4 frames for a small hit, 6 to 8 for a kill, 12 to 20 for a boss.
- Screen shake: 2 pixels for 6 frames small, 4 pixels for 12 frames big. Shrink it each frame; never shake text. Offer a way to switch it off in html.
- Flash the target white for 2 frames. Knock back 4 to 8 pixels over 6 frames.
- Particles: 4 to 8 of 1 to 2 pixels, life 15 to 25, with gravity.
- On 8-bit consoles without room for this: one flash + one noise burst + 3 frames of pause is enough.

## Easing without tables
- Follow: `x += (target - x) >> 3` (fast start, soft stop). Stops 7 units short with integers: use 8.8 values.
- Menu slide in: 12 to 18 frames. Score count-up: add 1/8 of the rest per frame.
- Camera: a dead zone of a third of the screen, look ahead 24 to 40 pixels in the direction of travel.

## Squash and anticipation
Landing: 3 frames 1 pixel lower and wider. Take-off: stretch 2 to 4 frames. Enemy attacks announce themselves 20 to 30 frames ahead with a pose, colour or sound.

## Order for one hit
Same frame: sound, flash, score. Next 3 frames: pause. Then shake, particles, knock back. Too much at once hides the game: remove effects until you can again see where the player is.

## Common mistakes
| Symptom | Fix |
|---|---|
| "Jump does not work sometimes" | add coyote time and buffer; read pressed, not held |
| Floaty | more gravity, more take-off speed, same height |
| Slippery | reach full speed in 4 to 8 frames, stop in 3 to 6 |
| Tiring | halve the shake, shorten the flashes |
