# Your own Game Boy Advance game

Edit `main.c` (or ask the AI to). PocketStudio compiles it to a real `.gba` cartridge image and runs it.
**Download** it from Preview → ROM to use it in another emulator.

`rom.json` picks the console. Change `"gba"` to `"nds"` and the same code builds a Nintendo DS game.

## pocket.h
| | |
|---|---|
| Start | `pk_init()` once, then each frame: read input, draw, `pk_flip()` |
| Draw | `pk_clear` `pk_pixel` `pk_rect` `pk_frame` `pk_text` `pk_number` `pk_sprite` `pk_sprite_scaled` |
| Colours | `BLACK NAVY PLUM FOREST BROWN SLATE SILVER WHITE RED ORANGE YELLOW GREEN BLUE VIOLET PINK SKIN`, or your own with `pk_color(i, RGB(r,g,b))` |
| Input | `pk_keys()` held, `pk_pressed()` just pressed: `KEY_A KEY_B KEY_START KEY_SELECT KEY_UP KEY_DOWN KEY_LEFT KEY_RIGHT KEY_L KEY_R` |
| Other | `pk_range(lo,hi)` `pk_overlap` `pk_beep(hz,frames)` `pk_save` `pk_load` |

## Limits (worth knowing)
- No `float` or `double`: these consoles have no floating-point unit.
- No `printf` or `malloc`: use `pk_text` / `pk_number` and fixed-size arrays.
- The compiler is TinyCC, which favours compile speed over fast code. The drawing routines in `pocket.h` are pre-optimised.
- Emulators run these ROMs as-is. **Real hardware** also checks a logo in the header, which is left empty here; run `gbafix` (GBA) on the file first.
