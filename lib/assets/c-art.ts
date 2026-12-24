// The library's art as C for the console compilers (cc65, SDCC, tcc816, SGDK, the 3D libraries), in the layout each
// console's own loader takes, with the lines that load and draw it.
import { PALETTE16, type Art } from './sprites';
import { cut8, ident, packTile, paletteEntry, spriteCells, type Console } from './convert';

export type CConsole = Exclude<Console, 'gba'> | 'pce' | 'ps1' | 'n64';
export const C_CONSOLES: CConsole[] = ['nes', 'gb', 'gbc', 'sms', 'gg', 'snes', 'genesis', 'pce', 'ps1', 'n64'];
type Grid = number[][];
const hex = (n: number, w: number) => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(w, '0');
/** A constant array, sixteen values a line for bytes, eight for words. */
export function cArray(type: 'unsigned char' | 'unsigned short' | 'unsigned long', name: string, d: ArrayLike<number>): string {
  const w = { 'unsigned char': 2, 'unsigned short': 4, 'unsigned long': 8 }[type], per = w === 2 ? 16 : 8, rows: string[] = [];
  for (let i = 0; i < d.length; i += per) rows.push('  ' + Array.from({ length: Math.min(per, d.length - i) }, (_, j) => hex(d[i + j], w)).join(', '));
  return `static const ${type} ${name}[${d.length}] = {\n${rows.join(',\n')}\n};\n`;
}
const rgb = (c: number) => [c >> 16 & 255, c >> 8 & 255, c & 255] as const, q = (v: number, n: number) => Math.round((v / 255) * n);
/** PC Engine: 9 bits, green-red-blue. */
export const pceColor = (c: number): number => { const [r, g, b] = rgb(c); return (q(g, 7) << 6) | (q(r, 7) << 3) | q(b, 7); };
const words = (d: ArrayLike<number>) => Array.from({ length: d.length / 4 }, (_, i) => ((d[i * 4] << 24) | (d[i * 4 + 1] << 16) | (d[i * 4 + 2] << 8) | d[i * 4 + 3]) >>> 0);
/** A 16x16 PC Engine sprite cell: four planes, each sixteen 16-bit rows, leftmost pixel in the top bit. */
export const pceCell = (g: Grid): number[] => [0, 1, 2, 3].flatMap((p) => g.map((r) => r.reduce((v, c, x) => v | (((c >> p) & 1) << (15 - x)), 0)));

/** Palette entries as the console's own loader wants them: bytes for nes, sms and (low, high) gg; words elsewhere. */
export function cPalette(name: string, entries: number[], sys: CConsole): string {
  if (sys === 'gg') return cArray('unsigned char', name, entries.flatMap((v) => [v & 255, v >> 8]));
  return cArray(sys === 'nes' || sys === 'sms' ? 'unsigned char' : 'unsigned short', name, entries);
}

export function spriteToC(a: Art, sys: CConsole): string {
  const n = ident(a.name), tw = Math.ceil(a.w / 8), th = Math.ceil(a.h / 8), F = a.frames.length, head = (what: string) => `/* ${a.name}: ${a.w}x${a.h} pixels, ${F} frame${F > 1 ? 's' : ''}, CC0. ${what} */\nenum { ${n}_w = ${a.w}, ${n}_h = ${a.h}, ${n}_frames = ${F}`;
  if (sys === 'ps1' || sys === 'n64') {
    const S = 32, k = Math.max(1, Math.min(Math.floor(S / a.w), Math.floor(S / a.h))), ox = (S - a.w * k) >> 1, oy = (S - a.h * k) >> 1;
    const texel = (c: number) => { const [r, g, b] = rgb(c); return sys === 'ps1' ? 0x8000 | ((b >> 3) << 10) | ((g >> 3) << 5) | (r >> 3) : ((r >> 3) << 11) | ((g >> 3) << 6) | ((b >> 3) << 1) | 1; };
    const lib = sys === 'ps1' ? 'psx' : 'n64', tex = a.frames.map((f, i) => { const px = new Array<number>(S * S).fill(0); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const X = Math.floor((x - ox) / k), Y = Math.floor((y - oy) / k), c = f[Y]?.[X]; if (c && c !== '.') px[y * S + x] = texel(PALETTE16[parseInt(c, 16)]); } return cArray('unsigned short', `${n}_tex${F > 1 ? '_' + i : ''}`, px); }).join('');
    return head(`32x32 texture for ${lib}.h${k > 1 ? `, drawn ${k} times as large` : ''}`) + ` };\n${tex}/* Load: ${lib}_texture(SLOT, ${n}_tex${F > 1 ? '_0' : ''});   Draw: ${lib}_billboard(SLOT, x, y, z, width, height, RGB(128, 128, 128)); */\n`;
  }
  const { frames, colors, entries } = spriteCells(a, sys === 'pce' ? 'snes' : sys);
  if (sys === 'pce') {
    const cw = Math.ceil(a.w / 16), ch = Math.ceil(a.h / 16), cells = frames.flatMap((g) => { const out: number[] = []; for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) out.push(...pceCell(Array.from({ length: 16 }, (_, j) => Array.from({ length: 16 }, (_x, i) => g[y * 16 + j]?.[x * 16 + i] ?? 0)))); return out; });
    return head(`PC Engine 16x16 sprite cells, ${cw * ch} a frame`) + `, ${n}_frame_cells = ${cw * ch} };\n` + cArray('unsigned short', n + '_cells', cells) + cArray('unsigned short', n + '_pal', [0, ...colors.map(pceColor)]) +
      `/* Load: load_tiles(VRAM, ${n}_cells, ${cells.length});  colours: vce_set_color(256 + 16 * P + i, ${n}_pal[i]) for i = 1..${colors.length};  Draw: set_sprite(slot, x, y, VRAM / 64 + frame * ${n}_frame_cells, P); */\n`;
  }
  const tiles = (g: Grid) => cut8(g.map((r) => r.map((c) => (c ? c.toString(16) : '.')).join(''))).map((t) => t.map((r) => [...r].map((c) => (c === '.' ? 0 : parseInt(c, 16)))));
  if (sys === 'genesis') {
    // Hardware sprites take their tiles column by column.
    const data = words(frames.flatMap((g) => { const t = tiles(g); return Array.from({ length: tw * th }, (_, i) => t[(i % th) * tw + Math.floor(i / th)]); }).flatMap((t) => packTile(t, sys)));
    return head('Genesis tiles in sprite order, column by column') + `, ${n}_frame_tiles = ${tw * th} };\n` + cArray('unsigned long', n + '_tiles', data) + cArray('unsigned short', n + '_pal', [...entries, ...new Array<number>(16 - entries.length).fill(0)]) +
      `/* Load: VDP_loadTileData(${n}_tiles, FIRST, ${tw * th * F}, DMA); PAL_setPalette(PAL2, ${n}_pal, CPU);  Draw: VDP_setSprite(i, x, y, SPRITE_SIZE(${tw}, ${th}), TILE_ATTR_FULL(PAL2, 1, 0, 0, FIRST + frame * ${n}_frame_tiles)); */\n`;
  }
  if (sys === 'snes') {
    // Sprite memory is a sheet 16 tiles wide; frames sit side by side so one copy loads them all.
    const per = Math.max(1, Math.floor(16 / tw)), bands = Math.ceil(F / per), sheet: Grid[] = Array.from({ length: bands * th * 16 }, () => Array.from({ length: 8 }, () => new Array<number>(8).fill(0)));
    frames.forEach((g, f) => tiles(g).forEach((t, i) => { sheet[(Math.floor(f / per) * th + Math.floor(i / tw)) * 16 + (f % per) * tw + (i % tw)] = t; }));
    const d = sheet.flatMap((t) => packTile(t, sys));
    return head(`SNES 4-bit sheet, 16 tiles wide, ${per} frame${per > 1 ? 's' : ''} a band`) + ` };\n` + cArray('unsigned char', n + '_tiles', d) + cArray('unsigned short', n + '_pal', [...entries, ...new Array<number>(16 - entries.length).fill(0)]) +
      `/* Load with the screen off: dmaCopyVram((u8 *)${n}_tiles, OBJ_BASE + FIRST * 16, sizeof(${n}_tiles)); dmaCopyCGram((u8 *)${n}_pal, 128 + P * 16, 32);  Tile of a frame: FIRST + (frame % ${per}) * ${tw} + (frame / ${per}) * ${th * 16}. FIRST must be a multiple of 16. */\n`;
  }
  const flat = frames.flatMap(tiles).flatMap((t) => packTile(t, sys)), call = { nes: `Load with the screen off: chr_ram_upload(FIRST * 16, ${n}_tiles, sizeof(${n}_tiles)); colours 1 to 3 go into the sprite part of the 32-byte palette (16 + P * 4 + 1).  Draw each 8x8 tile t: oam_spr(x + (t % ${tw}) * 8, y + (t / ${tw}) * 8, FIRST + frame * ${n}_frame_tiles + t, P);`,
    gb: `Load: memcpy_vram((uint8_t *)(0x8000 + FIRST * 16), ${n}_tiles, sizeof(${n}_tiles)); OBP0 = 0xE4;  Draw each 8x8 tile t: oam_set(slot + t, y + 16 + (t / ${tw}) * 8, x + 8 + (t % ${tw}) * 8, FIRST + frame * ${n}_frame_tiles + t, 0);`,
    gbc: `Load: memcpy_vram((uint8_t *)(0x8000 + FIRST * 16), ${n}_tiles, sizeof(${n}_tiles)); write ${n}_pal to object palette P (OCPS, OCPD).  Draw each 8x8 tile t: oam_set(slot + t, y + 16 + (t / ${tw}) * 8, x + 8 + (t % ${tw}) * 8, FIRST + frame * ${n}_frame_tiles + t, P);`,
    sms: `Load: sms_load_tiles(0x2000 + FIRST * 32, ${n}_tiles, sizeof(${n}_tiles)); the palette is entries 16 to 31 of the 32-byte palette (all sprites share it).  Draw each 8x8 tile t: sms_sprite_set(slot + t, x + (t % ${tw}) * 8, y + (t / ${tw}) * 8, FIRST + frame * ${n}_frame_tiles + t);`,
    gg: `Load: gg_load_tiles(0x2000 + FIRST * 32, ${n}_tiles, sizeof(${n}_tiles)); the palette is entries 16 to 31 of the 64-byte palette (all sprites share it).  Draw each 8x8 tile t: gg_sprite_set(slot + t, x + (t % ${tw}) * 8, y + (t / ${tw}) * 8, FIRST + frame * ${n}_frame_tiles + t);` }[sys];
  return head(`${sys} tiles in reading order`) + `, ${n}_frame_tiles = ${tw * th} };\n` + cArray('unsigned char', n + '_tiles', flat) + cPalette(n + '_pal', entries, sys) + `/* ${call} */\n`;
}

/** A converted picture (assets.convert_image) as C: tiles, palette, and a map with the console's own mirror bits. */
export function pictureToC(tiles: Grid[], colors: number[], cells: number[], wide: number, sys: Console | 'pce'): string {
  const flat = tiles.flatMap((t) => packTile(t, sys === 'pce' ? 'snes' : sys)), pal = colors.map((c) => (sys === 'pce' ? pceColor(c) : paletteEntry(c, sys))), small = sys === 'nes' || sys === 'gb';
  return `enum { image_tiles_n = ${tiles.length}, image_map_w = ${wide}, image_map_h = ${cells.length / wide} };\n` + (sys === 'genesis' ? cArray('unsigned long', 'image_tiles', words(flat)) : cArray('unsigned char', 'image_tiles', flat)) +
    (sys === 'gba' ? cArray('unsigned short', 'image_pal', pal) : cPalette('image_pal', pal, sys)) + cArray(small ? 'unsigned char' : 'unsigned short', 'image_map', small ? cells.map((c) => c & 255) : cells);
}
