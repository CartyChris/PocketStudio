# Color Lab (NES homebrew)

A 24 KB NES game written in 6502 assembly for PocketStudio (`game.s`). Press **Run**: the D-pad moves the star and **A** changes the background colour.

## Mod it with AI
Open the **AI** tab and ask, for example:
- "Change the title to SUPER COLOR LAB"
- "Make the background colours red, purple and gold"

The AI writes `mods/color-lab.mod.json`. Every edit quotes the bytes it expects to replace, and PocketStudio tries it against the ROM before you apply it, so a wrong guess is refused instead of breaking the game. Toggle **Mod** in the Preview bar to compare.

`mods/color-lab.mod.json` already holds an example mod. Set `"enabled": true` to try it.

## ROM Lab
Preview → **ROM Lab** shows the header, every text string with its offset, colour palettes, tiles and a hex view. You can also make IPS/BPS patches to share your mod without sharing the game.

Rebuild from source with `node homebrew/nes/build.mjs` (a tiny built-in 6502 assembler, no toolchain needed).
