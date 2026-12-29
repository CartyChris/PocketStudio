---
id: level-format
title: Level files from Level Studio
kind: craft
when: a project has a .level.json file, or you make or change tile map levels for a web or console game
tags: level, map, tile, tilemap, json, editor, platformer, layers, objects, autotile
systems: all
---
Level Studio saves `levels/<name>.level.json`. You may write or edit these files as text; the person sees the change in the editor. A wrong row length or tile number is refused with a message, so count carefully.

## A whole small level
```json
{
  "format": "pocketstudio-level",
  "version": 1,
  "name": "First steps",
  "mode": "platformer",
  "width": 16,
  "height": 8,
  "tileSize": 16,
  "background": "#8fd0f5",
  "sheet": { "image": "levels/tiles-meadow.png", "builtin": "meadow", "columns": 8, "count": 48, "margin": 0, "spacing": 0, "ground": 1 },
  "kinds": {
    "solid": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
    "oneway": [21, 22, 23, 24],
    "hazard": [27, 28, 31, 32],
    "ladder": [25, 26],
    "water": [29, 30],
    "coin": [33, 34]
  },
  "layers": {
    "background": { "visible": true, "locked": false, "opacity": 1, "rows": [] },
    "main": { "visible": true, "locked": false, "opacity": 1, "rows": [
      "",
      "",
      "",
      "0*6 33 33",
      "0*6 21 23",
      "",
      "15*9 0*2 15*5",
      "16*9 0*2 16*5"
    ] },
    "foreground": { "visible": true, "locked": false, "opacity": 1, "rows": [] },
    "objects": { "visible": true, "locked": false, "opacity": 1 }
  },
  "objects": [
    { "type": "start", "x": 1, "y": 5 },
    { "type": "door", "x": 14, "y": 5 }
  ]
}
```

## Rows
- One string for each map row, top to bottom. Numbers are tiles, 0 is empty, `5*3` means tile 5 three times.
- A row may be shorter than the width (the rest is empty) but never longer. Missing rows are empty.
- Width and height go up to 256. x runs right and y runs down, both from 0.
- Change only the rows you need. Keep the other lines as they are.

## Layers and kinds
Only `main` can be touched. `background` is drawn behind the player and `foreground` in front. `kinds` says what a tile does on the main layer: `solid`, `oneway` (jump up through it, down and jump drops through), `hazard`, `ladder`, `water`, `coin`. A tile in no list does nothing.

## The built-in tiles
The sheets `meadow`, `cave` and `city` have the same 48 tiles in the same places.

| Tiles | What |
|---|---|
| 1 to 16 | ground that shows its edges, see below |
| 17 stone, 18 brick, 19 cracked stone, 20 crate | solid |
| 21 left, 22 middle, 23 right, 24 single | one-way platform |
| 25 ladder, 26 rope | ladder |
| 27 spikes, 28 ceiling spikes, 31 lava surface, 32 lava | hurts |
| 29 water surface, 30 water | water |
| 33 coin, 34 gem | coin |
| 35 door top, 36 door bottom, 37 sign, 38 lamp, 39 tuft, 40 bush | decoration for the background |
| 41 cloud left, 42 middle, 43 right, 44 window, 45 back wall, 46 fence, 47 banner, 48 star | decoration |

## Ground edges
Ground uses 16 tiles, chosen by which neighbours are ground too: tile = `ground` + 1 if above + 2 if right + 4 if below + 8 if left. Outside the map counts as ground. With `ground` 1 that gives: 15 a top edge, 16 the inside, 7 a top left corner, 13 a top right corner, 12 a one-tile-high middle, 6 a one-tile-wide middle, 1 a lone block. To keep it simple, write 15 for the top row and 16 below it: it plays the same, and the edges are drawn again when someone paints there.

## Objects
| Type | Settings in `props` |
|---|---|
| `start` | one in each level |
| `enemy` | `speed` in tiles a second, `vertical` true flies up and down |
| `coin` | none |
| `door` | finishes the level; `to` names the next level, `coins` is how many are needed |
| `sign` | `text` |
| `custom` | anything; give it a `name` your game looks for |

x and y are tiles. Put the start and the door in an empty cell right above solid ground.

## Fair distances
At 16 pixels a tile the player jumps 2 tiles up and 3 across, or 1 up and 3 across. Never ask for 3 up without a ladder or a platform between. Ladders reach from the floor to the row of the ledge they serve.

## Playing it in a web game
`levels/level-kit.js` loads, draws and plays these files (Level Studio adds it: Level, Use it elsewhere).
```js
const level = await LevelKit.load('levels/first-steps.level.json');
const game = LevelKit.play(level);
// every 1/60 of a second:
const events = LevelKit.step(game, { left, right, up, down, jump }, 1 / 60);   // jump, coin, stomp, hurt, back, door
const cam = LevelKit.camera(game, 320, 208);
LevelKit.draw(ctx, level, cam, 'back', game.taken);
// draw game.player and game.foes at x - cam.x, y - cam.y here
LevelKit.draw(ctx, level, cam, 'front', game.taken);
```
The template "Level pack platformer" is a whole game built this way; `levels/index.json` lists its levels in order. Console games use the C header or the assembly tables from the same place.
