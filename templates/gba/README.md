# Spark Catcher (GBA homebrew)

A 4 KB Game Boy Advance game written in C for PocketStudio, compiled with clang. No SDK and no Nintendo code.

**Play:** press Run. D-pad moves, hold **A** to boost. Catch the twinkling spark.

**Mod it with AI:** ask the AI tab to "make the player pink". It edits `mods/spark-catcher.mod.json` (an example is included: set `"enabled": true`). Each edit quotes the colour it replaces, and is checked against the ROM before it applies.

**Patches:** Preview → Patch → `color-mod.ips` recolours the game. Patches and mods are applied by the Rust/WebAssembly core before the emulator starts.

**Make your own patch:** edit a copy of the ROM's palette bytes (search for `PFPAL01`), then Code → ⋯ → Make patch to create an IPS/UPS/BPS file from the original and your copy.

`main.c` is the source. Rebuilding needs clang + ld.lld (see `homebrew/gba/build.mjs` in the PocketStudio repo); it does not run in the browser.

The header leaves the boot logo empty, so the ROM runs in emulators (which skip the BIOS check) but not on real hardware.
