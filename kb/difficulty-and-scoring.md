---
id: difficulty-and-scoring
title: Difficulty and scoring
kind: craft
when: you set speeds, spawn rates, lives, levels or points, or a game is too hard, too easy or boring
tags: difficulty, score, balance, ramp, combo, lives, high score
systems: all
---
## Targets
- First loss of a new player: after 20 to 60 seconds. First success: within 10 seconds.
- A round lasts 1 to 3 minutes in an arcade game. Restart in under 2 seconds with one button.
- Reaction time on a phone is about 18 to 25 frames. Warn at least 30 frames before danger arrives; 45 in the first minute.

## Ramp
Change one value at a time, in steps, with a rest after each peak. Use a table instead of a formula, so it is easy to tune:
```c
// build: gba
#include <pocket.h>
typedef struct { u16 seconds; u8 gap, speed, count; } Step;   /* gap in frames between spawns */
static const Step ramp[] = { {0, 70, 1, 2}, {15, 60, 1, 3}, {30, 60, 2, 3}, {50, 50, 2, 4}, {75, 40, 2, 5}, {110, 40, 3, 5} };
const Step *current(u32 frames) {
  int i = (int)(sizeof ramp / sizeof ramp[0]) - 1;
  while (i > 0 && frames < ramp[i].seconds * 60u) i--;
  return &ramp[i];
}
```
- Raise spawn count before speed. Speed above 4 pixels per frame reads as unfair on a 240 pixel screen.
- Cap everything. After the cap, only the score grows.
- Never raise speed and density in the same step.

## Fair randomness
- Draw from a shuffled bag (each kind once per bag) rather than free random: no droughts.
- Reject a spawn closer than 40 pixels to the player, or one that closes the last gap. Leave a way out of at least 1.5 times the player's width.
- Seed from the frame count when START is pressed.

## Scoring
- One basic action = 10 points (or 1 on 8-bit consoles with two or three digits). Risky action = 3 to 5 times that.
- Combo: +1 step per action within 90 frames, limit x4 or x8, show the time left.
- Show the gain where it happened for 30 frames. Keep the best score and show it on the title and game over screens.
- 8-bit: keep the score as decimal digits, one per byte. Printing is then a copy, not a division.

## Lives and mercy
3 lives, or one life with instant restart. After three quick losses at the same place slow that part by 10 to 20 percent, silently. Checkpoints every 20 to 30 seconds of play.

## How to tune
1. Play three times and write down the time and cause of each loss.
2. One cause dominates: fix that, not the global speed.
3. Losses spread evenly: the ramp is right, move all steps earlier or later.
4. The bot test in kb:playtest-checklist gives a number you can compare between builds.
