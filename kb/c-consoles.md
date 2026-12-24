---
id: c-consoles
kind: playbook
title: C games for SNES, Genesis, NES, Game Boy, PlayStation, N64 and more
when: Before creating or changing a console game written in C (every system except GBA, DS and Atari 2600)
tags: c, compiler, cc65, sdcc, gcc, sgdk, pvsneslib, examples, new game, rom.json
systems: nes, pce, lynx, a7800, gb, gbc, sms, gg, snes, genesis, n64, ps1
---

## Always start from an example
Start-up code, interrupts, video memory timing and sound are where console games fail, with a black screen and no message. The examples have all of it working. `examples.list` shows them; `examples.use` {"system":"snes","game":"platformer","title":"My Game"} copies one into the project. Then: `project.build`, `game.play` to see it run, and only then change things.

Pick the nearest core loop, not the nearest theme: RPG or adventure from puzzle (grid, states) or platformer (camera, collision); tower defence from shmup (spawning, projectiles); card or board game from puzzle; brawler from platformer; breakout or pinball from sports.

## Working rhythm
1. Read `game.h` if there is one, then `main.c` in parts (`files.outline`, then `files.read` with from and to). Do not read all of it at once.
2. Change one thing. Build. Play a script that reaches it. Look.
3. Keep blocks marked HARDWARE IDIOM word for word. Blocks marked GAME LOGIC are free.
4. Need a technique from another example (music, parallax, saves)? `examples.read` with `find`, then copy the marked block and its data.
5. Stuck on a black or garbled screen: `examples.read` {"system":"nes","game":"platformer","file":"docs","find":"black"} has the known causes and fixes per console. Those notes were written for romdev; where they name its tools, use project.build and game.play.

## rom.json
`{ "system": "snes", "title": "My Game" }`. Every `.c`, `.s` and `.asm` file that no other file includes is compiled and linked. Add `"sources": ["main.c", "extra.c"]` only to override that choice.

## Limits by compiler
| Systems | Compiler | C dialect and size | Keep in mind |
|---|---|---|---|
| nes, pce, lynx, a7800 | cc65 | C89: declare variables at the start of a block; no float; no struct by value | 32 KB program; `unsigned char` everywhere, globals are faster than locals, avoid * / % in loops |
| gb, gbc, sms, gg | SDCC | C99 mostly; float works but is far too slow | 32 KB, no bank switching; an `unsigned char` loop counter never reaches 256; big arrays must be `const` |
| snes | tcc816 | C89 style; `int` is 16 bits; no float | graphics and sound live in data.asm; the compiler does not optimise, so keep inner loops small |
| genesis | GCC 14 + SGDK | full C, `-O2`; no float unit | up to 4 MB; queue video memory changes with DMA in vertical blank |
| n64, ps1 | GCC 14 | full C, `-O2`; use the fixed-point `fix` type of the library | 1 MB (n64), 2 MB RAM (ps1); no standard input or files |

## Common build messages
- `Unresolved external` / `undefined reference`: a function is called but no file in the project defines it. Check spelling; copy the support file from the example.
- `overflows memory area` (cc65), `larger than 32 KB` (SDCC): remove or shrink tables first, then text, then features. `const` data still counts.
- `Lvalue required`, `Expression expected` in cc65 near a declaration: a variable is declared after a statement; move it to the top of the block.
- A warning "comparison is always true": an 8-bit counter against 256. Use a 16-bit counter.

## After it works
`port.html` packs the finished game into one HTML file. For real hardware: NES, SNES, Genesis, Master System, PC Engine and Lynx files work from flash cartridges as built; Game Boy files need their logo area filled in with `rgbfix -v` first.
