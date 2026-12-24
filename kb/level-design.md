---
id: level-design
title: Level design
kind: craft
when: you create levels, rooms, waves or puzzles, or levels feel empty, unfair or repetitive
tags: level, map, room, pacing, wave, puzzle, tutorial, secret
systems: all
---
## Start from what the player can do
Measure first, in tiles: jump height, jump distance at full speed, screen size. Then use fractions of it:

| Gap or ledge | Share of the maximum |
|---|---|
| Teaching | 50 % |
| Normal | 65 to 75 % |
| Hard | 85 % |
| Never | above 92 % |

## Teach, test, twist
1. Show the new thing where it cannot hurt (a spike below a safe bridge).
2. Let the player use it once with a mild punishment.
3. Combine it with one known thing.
4. Turn it around once, then drop it for a while.
One new idea per level. 5 to 8 encounters per level, 45 to 90 seconds for the first level.

## Rhythm
Alternate: 8 to 12 seconds of tension, 3 to 5 of rest. Put pick-ups on the ideal path to lead the eye; put bonus items on a risky side path. Checkpoint before a hard part, never in the middle of one.

## Levels as text
```c
// build: gba
#include <pocket.h>
/* # wall, . empty, o coin, ^ spike, P start, E exit. Every row has the same length. */
static const char *const level1[] = {
  "####################",
  "#..............o...#",
  "#.....oo......###..#",
  "#....####........E.#",
  "#.P.........^^..####",
  "####################",
};
int start_x, start_y, coins;
bool level_load(const char *const *rows, int h) {       /* false when a level has no start or no exit */
  int x, y; bool start = false, end = false;
  coins = 0;
  for (y = 0; y < h; y++) for (x = 0; rows[y][x]; x++) {
    char c = rows[y][x];
    if (c == 'P') { start_x = x * 8; start_y = y * 8; start = true; }
    if (c == 'E') end = true;
    if (c == 'o') coins++;
  }
  return start && end;
}
bool load_first(void) { return level_load(level1, 6); }
```

## Prove it can be finished
- Platformer: walk the ledges as a graph, link two when the gap is within the jump, check that start reaches exit and every coin.
- Puzzle: solve by breadth-first search; show the shortest solution length as par. Reject puzzles below 4 moves.
- Arcade waves: at each moment one safe lane at least 1.5 players wide.

## Generated levels
Join hand-made pieces of one screen each; every piece starts and ends at a known height. Pick pieces by difficulty 1 to 5 and never the same one twice in a row.

## Checks
- [ ] The first 5 seconds show the goal and the direction
- [ ] No blind jumps: the landing is on screen before take-off
- [ ] No dead end without a restart or a way back
- [ ] Each screen has one clear focus
