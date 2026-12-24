// Builds the NES homebrew "Color Lab" (templates/nes): assembles game.s with asm6502.mjs,
// draws a 5x7 font into CHR at ASCII codes, and writes an iNES file plus an example mod.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemble } from './asm6502.mjs';
const here = dirname(fileURLToPath(import.meta.url)), out = join(here, '..', '..', 'templates', 'nes');
mkdirSync(join(out, 'mods'), { recursive: true });

const prg = assemble(readFileSync(join(here, 'game.s'), 'utf8'));
if (prg.length !== 16384) throw new Error('PRG must be 16 KB, got ' + prg.length);
const FONT = {
  ' ': '.....|.....|.....|.....|.....|.....|.....', '!': '..#..|..#..|..#..|..#..|..#..|.....|..#..', '-': '.....|.....|.....|#####|.....|.....|.....',
  '.': '.....|.....|.....|.....|.....|.....|..#..', ':': '.....|..#..|.....|.....|.....|..#..|.....', '?': '.###.|#...#|....#|..##.|..#..|.....|..#..',
  '0': '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.', '1': '..#..|.##..|..#..|..#..|..#..|..#..|.###.', '2': '.###.|#...#|....#|...#.|..#..|.#...|#####',
  '3': '####.|....#|....#|.###.|....#|....#|####.', '4': '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.', '5': '#####|#....|####.|....#|....#|#...#|.###.',
  '6': '.###.|#....|#....|####.|#...#|#...#|.###.', '7': '#####|....#|...#.|..#..|.#...|.#...|.#...', '8': '.###.|#...#|#...#|.###.|#...#|#...#|.###.',
  '9': '.###.|#...#|#...#|.####|....#|....#|.###.',
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#', B: '####.|#...#|#...#|####.|#...#|#...#|####.', C: '.###.|#...#|#....|#....|#....|#...#|.###.',
  D: '####.|#...#|#...#|#...#|#...#|#...#|####.', E: '#####|#....|#....|####.|#....|#....|#####', F: '#####|#....|#....|####.|#....|#....|#....',
  G: '.###.|#...#|#....|#.###|#...#|#...#|.####', H: '#...#|#...#|#...#|#####|#...#|#...#|#...#', I: '.###.|..#..|..#..|..#..|..#..|..#..|.###.',
  J: '..###|...#.|...#.|...#.|...#.|#..#.|.##..', K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#', L: '#....|#....|#....|#....|#....|#....|#####',
  M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#', N: '#...#|##..#|#.#.#|#..##|#...#|#...#|#...#', O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.',
  P: '####.|#...#|#...#|####.|#....|#....|#....', Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#', R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  S: '.####|#....|#....|.###.|....#|....#|####.', T: '#####|..#..|..#..|..#..|..#..|..#..|..#..', U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.',
  V: '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..', W: '#...#|#...#|#...#|#.#.#|#.#.#|##.##|#...#', X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..', Z: '#####|....#|...#.|..#..|.#...|#....|#####'
};
const chr = new Uint8Array(8192);
const put = (tile, rows, plane1 = false) => rows.forEach((r, y) => { chr[tile * 16 + y] = r; if (plane1) chr[tile * 16 + 8 + y] = r; });
for (const [ch, art] of Object.entries(FONT)) put(ch.charCodeAt(0), art.split('|').map((row) => parseInt(row.replace(/#/g, '1').replace(/\./g, '0'), 2) << 2));
put(0x02, [0x10, 0x38, 0xfe, 0x7c, 0x38, 0x6c, 0x44, 0x00]);                  // the star sprite (colour 1)
const header = Uint8Array.from([0x4e, 0x45, 0x53, 0x1a, 1, 1, 0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const rom = new Uint8Array(16 + 16384 + 8192); rom.set(header, 0); rom.set(prg, 16); rom.set(chr, 16 + 16384);
writeFileSync(join(out, 'color-lab.nes'), rom);
copyFileSync(join(here, 'game.s'), join(out, 'game.s'));
// The example mod quotes the exact bytes it changes, so it shows how verified edits look.
const bg = Buffer.from(rom).indexOf(Buffer.from('BGCOLORS:')) + 9;
const mod = {
  rom: 'color-lab.nes', enabled: false, fixChecksum: true,
  title: 'Example mod: new title and brighter backgrounds',
  ops: [
    { type: 'text', find: 'POCKETFORGE NES', to: 'MY FIRST MOD!', note: 'title text (shorter text is padded with spaces)' },
    { type: 'bytes', at: '0x' + bg.toString(16), from: Array.from(rom.subarray(bg, bg + 4), (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase(), to: '0F122A16', note: 'the four background colours that A cycles through (NES colour numbers)' }
  ],
  cheats: []
};
writeFileSync(join(out, 'mods', 'color-lab.mod.json'), JSON.stringify(mod, null, 2) + '\n');
console.log('[nes] color-lab.nes ' + rom.length + ' bytes; BGCOLORS at 0x' + bg.toString(16));
