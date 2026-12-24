---
id: make-a-game
title: Make a new game, start to finish
kind: playbook
when: you are asked to create a new game for any console or for the browser
tags: create, new, scope, plan, definition of done, workflow, build
systems: gba, nds, gbc, gb, nes, sms, gg, a26, snes, genesis, pce, lynx, a7800, n64, ps1, html
---
Rule: something playable exists after the first build. Every later step keeps it playable.

## Which console language
GBA and DS: C with `pocket.h`, start from a small main.c (guide `gba`). Atari 2600: assembly (guide `a2600`). Every other console: C, always started from an example (guide `c-consoles`, tools `examples.list` and `examples.use`).

## 1 Scope in five lines
Write these down before any code, and cut until each fits one sentence:
- Verb: what the player does every second (jump, shoot, match, steer).
- Goal: what ends a round well. Threat: what ends it badly.
- Screen: single screen first. Scrolling doubles the work; add it only when the verb needs it.
- Growth: the one thing that gets harder (speed, count, gap size).
- System: use the person's choice. No choice given: `gba` for C and colour, `html` for the widest reach.

## 2 Pick the path
| Target | Language here | Start from | Read |
|---|---|---|---|
| gba, nds | C with pocket.h | make-gba, make-nds | kb:gba, kb:nds |
| snes, genesis, nes, gb, gbc, sms, gg, pce, lynx, a7800 | C | examples.use, nearest core loop | kb:c-consoles, then the console's guide |
| ps1, n64 | C, simple 3D | examples.use | kb:c-consoles, kb:ps1, kb:n64 |
| gb, gbc, nes, sms, gg, small demos | assembly | make-gbc, make-nes, make-sms | kb:gb, kb:nes, kb:sms-gg |
| a26 | 6502 assembly | make-a26 | kb:a2600 |
| browser | HTML and JavaScript | one html file | kb:html5-canvas |

Not buildable here: Saturn, Dreamcast, PSP and newer, arcade boards. Say so, and offer the nearest system that can.
A console project needs `rom.json`: `{ "system": "gba", "title": "My Game" }`. `title` ends up in the cartridge header.

## 3 Smallest playable (first build)
1. Copy the closest starter and change it; do not start from an empty file.
2. Player shape, movement, screen limits. Build. Look at a screenshot.
3. One threat or target, one collision, one score. Build. Play 10 seconds with real button input.
4. Lose, then restart without reloading. This loop is the game; the rest is decoration.

## 4 The state machine every game needs
```c
// build: gba
#include <pocket.h>
enum { TITLE, PLAY, OVER };
static int state = TITLE, timer, score, best, x;
static void start(void) { state = PLAY; score = 0; timer = 0; x = SCREEN_W / 2; }
int main(void) {
  pk_init();
  for (;;) {
    u32 held = pk_keys(), hit = pk_pressed();
    timer++;
    if (state == TITLE) { if (hit & (KEY_START | KEY_A)) { pk_seed(pk_frames()); start(); } }
    else if (state == PLAY) {
      if (held & KEY_LEFT) x -= 2;
      if (held & KEY_RIGHT) x += 2;
      if (x < 0 || x > SCREEN_W - 8) { state = OVER; timer = 0; if (score > best) best = score; }
      if (timer % 60 == 0) score++;
    } else if (timer > 30 && (hit & (KEY_START | KEY_A))) start();   /* 30 frames: no accidental restart */
    pk_clear(NAVY);
    if (state == TITLE) pk_text(70, 70, "PRESS START", WHITE);
    if (state != TITLE) { pk_rect(x, 140, 8, 8, YELLOW); pk_number(4, 4, score, WHITE); }
    if (state == OVER) pk_text(90, 70, "GAME OVER", RED);
    pk_flip();
  }
}
```

## 5 Build, look, play, repeat
- After each change: build, read every message, fix the first error first (later ones are often echoes).
- Take a screenshot at frame 5 (title), after START, and after 10 seconds of play. Describe what you see before judging it.
- Blank screen: display never enabled, palette all one colour, or a crash before the loop. See the bug table of the system.
- Change one thing per build. Two unknowns at once cost more than two builds.

## 6 Polish in this order
1. Sound for each event: hit, collect, lose (kb:chiptune-basics).
2. Feedback you can see: flash, shake, particles (kb:game-feel).
3. Difficulty ramp and a saved best score (kb:difficulty-and-scoring, kb:save-data).
4. Title screen that shows the controls. 5. Better art (kb:pixel-art-limits). 6. Pause.

## Definition of done
- [ ] Builds with no errors; every warning was read.
- [ ] Title, play, lose and restart all work without a reload.
- [ ] Controls are shown on screen or in the README.
- [ ] Nothing can leave the screen or get stuck; tested by holding each direction for 5 seconds.
- [ ] Holds full speed at the busiest moment (kb:performance-8bit).
- [ ] A new player understands the goal in 10 seconds and loses fairly.
- [ ] kb:playtest-checklist was run, and the last screenshot was looked at.
- [ ] The report says what was made, how to play it, and what is not done.
