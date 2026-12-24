---
id: chiptune-basics
title: Chiptune and sound effects
kind: craft
when: a game needs music or sound effects on any console or in the browser
tags: music, sound, sfx, chiptune, notes, psg, pulse, noise, melody
systems: all
---
## Notes in Hz
| | C | D | E | F | G | A | B |
|---|---|---|---|---|---|---|---|
| 3 | 131 | 147 | 165 | 175 | 196 | 220 | 247 |
| 4 | 262 | 294 | 330 | 349 | 392 | 440 | 494 |
| 5 | 523 | 587 | 659 | 698 | 784 | 880 | 988 |
| 6 | 1047 | 1175 | 1319 | 1397 | 1568 | 1760 | 1976 |

One semitone = x1.0595. One octave = x2.

## Register value from Hz
| System | Square | Range |
|---|---|---|
| NES | 1789773 / (16 f) - 1 | 55 Hz up; triangle: / (32 f) |
| Game Boy, GBA | 2048 - 131072 / f | 64 Hz up |
| SMS, Game Gear | 3579545 / (32 f) | 110 Hz up |
| Atari 2600 | 31440 / (n + 1) / f, coarse | effects only |

## Effects recipe book (frames at 60 per second)
| Event | Recipe |
|---|---|
| Coin | 988 Hz for 4, then 1319 Hz for 10 |
| Jump | 300 rising to 600 Hz over 8 |
| Hit | noise for 4 + 160 falling to 60 Hz over 10 |
| Lose | 392, 330, 262, 196 Hz, 8 each |
| Win | 523, 659, 784, 1047 Hz, 5 each, last 20 |
| Menu | 660 Hz for 2 |

Effects are short: 3 to 15 frames. Important ones may cut the music on their channel; the music goes on silently.

## A sound effect player
```c
// build: gba
#include <pocket.h>
typedef struct { u16 hz; u8 len; } Note;
static const Note coin[] = { {988, 4}, {1319, 10}, {0, 0} };
static const Note lose[] = { {392, 8}, {330, 8}, {262, 8}, {196, 16}, {0, 0} };
static const Note *playing; static int left;
void sfx(const Note *n) { playing = n; left = 0; }
void sfx_coin(void) { sfx(coin); }
void sfx_lose(void) { sfx(lose); }
void sfx_frame(void) {                                  /* once per frame */
  if (!playing) return;
  if (left > 0) { left--; return; }
  if (!playing->len) { playing = NULL; return; }
  if (playing->hz) pk_beep(playing->hz, playing->len);
  left = playing->len - 1; playing++;
}
```

## Simple music that does not annoy
- Tempo: 8 frames per eighth note = 225 per minute, 10 = 180, 12 = 150.
- Scale: C D E G A (major pentatonic) never sounds wrong; A C D E G for danger.
- Form: 4 bars A, 4 bars A with another ending, 4 bars B, 4 bars A. Loop of at least 20 seconds.
- Bass: root and fifth, two octaves below. Chords by arpeggio: 3 notes, 2 frames each.
- Channels: square 1 melody, square 2 echo (same notes 3 frames later at a third of the volume), triangle or wave bass, noise drums (kick on 1 and 3, snare on 2 and 4).
- Shape every note: loud for 1 to 2 frames, then down to 60 percent, silent for the last frame.

## Checks
- [ ] Silence when the game starts and when it is paused
- [ ] No effect more often than every 4 frames
- [ ] In browsers sound starts after the first tap, and there is a mute button
