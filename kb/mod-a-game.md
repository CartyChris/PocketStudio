---
id: mod-a-game
title: Mod an existing game safely
kind: playbook
when: you are asked to change text, colours, lives, speed, levels or graphics in a ROM the person already has
tags: mod, hack, rom, patch, checksum, text, palette, cheat, ips, bps, translate
systems: gba, gb, gbc, nes, sms, gg, snes, genesis, pce, a26, n64, nds
---
Never write to the original ROM. Changes live in `mods/<rom name>.mod.json` and are applied to a copy each time the game runs.
Never offer to find or download a game. Export patches, not whole modified ROMs, when the person wants to share.

## 1 Identify
- System from the header, not only the extension: NES starts `4E 45 53 1A`; GBA has `96` at 0xB2; Game Boy logo starts at 0x104 with `CE ED 66 66`; SMS has `TMR SEGA` at 0x7FF0; Genesis has `SEGA` at 0x100.
- Note size, title, region, and any 512-byte copier header (SNES: size mod 1024 = 512). File offsets shift by that header.
- NES: file offset = 16 + PRG offset. The 16-byte header is why addresses look 0x10 out.
- Boot the unmodified game and take a screenshot. If it does not run now, a mod will not help.

## 2 Find
| Goal | Method |
|---|---|
| Text in ASCII | search the string as it appears on screen |
| Text in a private encoding | relative search: match the differences between letters (HELLO = -3 +7 +0 +3) |
| Lives, energy, money | RAM search: snapshot, lose one, keep addresses that dropped by one, repeat 3 to 4 times |
| Starting value | set a write watch on the RAM address, restart, read the instruction that stores it, change its operand |
| Colours | pause on the scene, read palette RAM, search the ROM for the same bytes |
| Graphics | view the ROM as tiles at the system's bit depth; no hit usually means compression |
| Level data | change a tile on screen in RAM, find the buffer, then follow who fills it |

GBA, GB Color, SNES and DS colours are little-endian 15-bit: `0bbbbbgg gggrrrrr`. Pure red = `1F 00`, green = `E0 03`, blue = `00 7C`.

## 3 Prove it before you keep it
1. Poke the RAM address live. Does the picture change? If not, it is a copy, not the source.
2. Change ONE byte in the ROM copy to an obvious value (lives 9, colour bright pink). Run. Look.
3. Only then write the real value.
Beware of twins: the HUD often shows a separate digit copy of the real counter.

## 4 Write the mod file
```json
{
  "rom": "game.gba", "title": "Nine lives", "enabled": true, "fixChecksum": true,
  "ops": [
    { "type": "bytes", "at": "0x1A2B4", "from": "03 20", "to": "09 20", "note": "start with 9 lives" },
    { "type": "text", "at": "0x5F010", "from": "PRESS START", "to": "TAP START", "note": "title" },
    { "type": "color", "at": "0x7C000", "index": 1, "from": "#ff0000", "to": "#00a0ff" }
  ]
}
```
- `from` is a safety lock: when the ROM holds something else the edit is refused and reported. Never delete `from` to silence it; the address is wrong.
- `bytes`: `from` and `to` have equal length. `text`: `to` must not be longer than `from`; it is padded with spaces (`"pad": "zero"` pads with 0).
- `color` and `palette` work on 15-bit colours only. NES, SMS and Genesis colours are plain `bytes`.
- `find` instead of `at` works only when the text appears exactly once.

## 5 Change the least
- Edit data before code, and an operand before an instruction. Never insert bytes: everything after them moves and every pointer breaks.
- Longer text: move the string to free space (long runs of `00` or `FF`, proven unused) and update its pointer.
- 6502 no-op is `EA`; Z80 and Game Boy `00`; Thumb `C0 46`; 68000 `4E 71`. Overwrite whole instructions only.
- Good one-byte tweaks: 6502 `A9 03` (LDA #3) to `A9 09`; SM83 or Z80 `3E 03` (LD A,3); Thumb `03 20` (MOV r0,#3), low byte first.

## 6 Checksums
| System | What | When wrong |
|---|---|---|
| GBA | 0xBD, complement of 0xA0 to 0xBC | real hardware will not boot |
| GB, GBC | 0x14D header, 0x14E global | a header mismatch stops the boot ROM; global is ignored |
| SMS export | 0x7FFA word sum | BIOS refuses it |
| Genesis | 0x18E word sum of all words from 0x200 | many games show a red screen |
| SNES | 0xFFDC complement, 0xFFDE sum (LoROM file 0x7FDC) | most run; some copy protection reacts |
| N64 | two words at 0x10 | will not boot |
The app repairs GBA, Game Boy, DS, SNES and Genesis sums by itself (`"fixChecksum": false` turns it off). SMS and N64 sums are NOT repaired: say so in the report, or write the new sum with a `bytes` op. Text that sits outside the header does not touch the GBA or Game Boy header sum.

## 7 Safety check, then hand over
- [ ] Every op applied (applied count equals op count, no errors).
- [ ] Title, gameplay and the changed scene each checked in a screenshot, next to the original.
- [ ] Two minutes of play, one death, one level change: no crash, no garbage tiles.
- [ ] The original file is unchanged. Export an IPS or BPS patch: IPS reaches 16 MB and has no source check; BPS verifies both files.
- [ ] Report: what changed, where (offset, old, new), how to turn it off, what you did not test.
