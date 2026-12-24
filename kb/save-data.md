---
id: save-data
title: Saving progress and best scores
kind: craft
when: a game must remember a best score, settings or progress
tags: save, sram, eeprom, localstorage, battery, high score, checksum
systems: gba, gb, nes, html
---
Save on game over and on level end, not each frame. Always check what you load: first start means garbage or 0xFF.

## GBA with pocket.h (32 KB)
```c
// build: gba
#include <pocket.h>
typedef struct { u32 magic; u16 version, best; u8 level, sound; u16 sum; } Save;
static Save save;
static u16 sum_of(const Save *s) {
  const u8 *b = (const u8 *)s; u16 t = 0x1234; unsigned i;
  for (i = 0; i < offsetof(Save, sum); i++) t = (u16)(t * 31 + b[i]);
  return t;
}
void save_load(void) {
  pk_load(&save, sizeof save);
  if (save.magic != 0x504B5331 || save.sum != sum_of(&save)) {
    memset(&save, 0, sizeof save);
    save.magic = 0x504B5331; save.version = 1; save.sound = 1;
  }
}
void save_store(void) { save.sum = sum_of(&save); pk_save(&save, sizeof save); }
```
On DS these calls do nothing in our build, so the defaults are used each time.

## Browser
```js
const KEY = 'my-game.v1';
const defaults = { best: 0, sound: true };
let data = { ...defaults };
try { data = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* storage refused: play without it */ }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* same */ } };
```
Private windows, sandboxed frames and some artifacts refuse storage: the game must still run. Offer a short text code to copy when progress matters.

## 8-bit consoles in our toolchain
Cartridges built here have no battery RAM: the header says plain ROM (NES mapper 0, Game Boy type 0, 32 KB Sega). Keep the best score in RAM for the session, or offer a password: 4 to 6 letters that pack level and lives plus a check letter.

## Finding a save in a commercial game
- Save file sizes: GBA 512 B or 8 KB (EEPROM), 32 KB (SRAM), 64 or 128 KB (Flash). SNES 2 to 32 KB. Game Boy 8 or 32 KB.
- Save twice with one change in between and compare: the value and the checksum both differ. A checksum is commonly a 16-bit sum near the start or end of the slot. Many games keep a second copy.

## Rules
- Magic number + version + sum. Unknown version: keep the best score, reset the rest.
- Write the whole block, then test: save, reset, load, compare.
- Never lose a best score because of an update: add fields at the end.
