// Turns the art in sprites.ts (or any picture) into what each console wants: C rows, .row assembly, packed tiles, palettes.
import { PALETTE16, type Art } from './sprites';

export type Console = 'nes' | 'gb' | 'gbc' | 'sms' | 'gg' | 'gba' | 'genesis' | 'snes';
export interface Pixels { w: number; h: number; data: Uint8ClampedArray }
const hex2 = (n: number) => '$' + (n & 255).toString(16).toUpperCase().padStart(2, '0');
const h16 = (n: number, w = 4) => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(w, '0');
export const ident = (s: string): string => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^(\d)/, '_$1');
const index = (c: string) => (c === '.' ? -1 : parseInt(c, 16));
const rgb = (c: number): [number, number, number] => [c >> 16 & 255, c >> 8 & 255, c & 255];
const dist = (a: number, b: number) => { const [r, g, l] = rgb(a), [x, y, z] = rgb(b), m = (r + x) / 2; return (2 + m / 256) * (r - x) ** 2 + 4 * (g - y) ** 2 + (2 + (255 - m) / 256) * (l - z) ** 2; };

/** The 2C02's 64 colours (a common measured set); index = the byte the PPU wants. */
export const NES_COLORS: number[] = ('626262 001FB2 2404C8 5200B2 730076 800024 730B00 522800 244400 005700 005C00 005324 003C76 000000 000000 000000 ABABAB 0D57FF 4B30FF 8A13FF BC08D6 D21269 C72E00 9D5400 607B00 209800 00A300 009942 007DB4 000000 000000 000000 '
  + 'FFFFFF 53AEFF 9085FF D365FF FF57FF FF5DCF FF7757 FA9E00 BDC700 7AE700 43F611 26EF7E 2CD5F6 4E4E4E 000000 000000 FFFFFF B6E1FF CED1FF E9C3FF FFBCFF FFBDF4 FFC6C3 FFD59A E9E681 CEF481 B6FB9A A9FAC3 A9F0F4 B8B8B8 000000 000000').split(' ').map((s) => parseInt(s, 16));
const nesByte = (c: number) => { let best = 15, d = Infinity; NES_COLORS.forEach((v, i) => { if (i % 16 > 13 || (i % 16 === 13 && i < 32)) return; const e = dist(v, c); if (e < d) { d = e; best = i; } }); return d > dist(0, c) ? 0x0f : best; };
/** The nearest colour a console can show, as 0xRRGGBB. */
export function snap(c: number, depth: ColorDepth): number {
  if (depth === 'nes') { const b = nesByte(c); return b === 0x0f ? 0 : NES_COLORS[b]; }
  const n = { '15bit': 31, '12bit': 15, '9bit': 7, '6bit': 3, '24bit': 255 }[depth];
  return rgb(c).reduce((v, x) => (v << 8) | Math.round((Math.round((x / 255) * n) * 255) / n), 0);
}
export type ColorDepth = '24bit' | '15bit' | '12bit' | '9bit' | '6bit' | 'nes';
/** A colour in the console's own palette format: one byte (nes, sms) or a 16-bit word (all others). */
export function paletteEntry(c: number, sys: Console): number {
  const [r, g, b] = rgb(c), q = (v: number, n: number) => Math.round((v / 255) * n);
  if (sys === 'nes') return nesByte(c);
  if (sys === 'sms') return q(r, 3) | (q(g, 3) << 2) | (q(b, 3) << 4);
  if (sys === 'gg') return q(r, 15) | (q(g, 15) << 4) | (q(b, 15) << 8);
  if (sys === 'genesis') return (q(r, 7) << 1) | (q(g, 7) << 5) | (q(b, 7) << 9);
  return q(r, 31) | (q(g, 31) << 5) | (q(b, 31) << 10);
}

/** Mirror bits in a console's own tile-map word: [left-right, up-down]. Game Boy Color keeps them in the attribute byte (the high byte here). */
export const FLIP_BITS: Record<Console, [number, number]> = { nes: [0, 0], gb: [0, 0], gbc: [0x2000, 0x4000], sms: [0x200, 0x400], gg: [0x200, 0x400], gba: [0x400, 0x800], genesis: [0x800, 0x1000], snes: [0x4000, 0x8000] };

export function spriteToPixels(a: Art | string[], frame = 0): Pixels {
  const rows = Array.isArray(a) ? a : a.frames[frame], w = rows[0].length, h = rows.length, data = new Uint8ClampedArray(w * h * 4);
  rows.forEach((r, y) => [...r].forEach((ch, x) => { const i = index(ch); if (i >= 0) data.set([...rgb(PALETTE16[i]), 255], (y * w + x) * 4); }));
  return { w, h, data };
}
/** C rows for pk_sprite, one array per frame plus a table of frames: pk_sprite(x, y, hero[f], hero_h). */
export function spriteToPocket(a: Art): string {
  const n = ident(a.name);
  return a.frames.map((f, i) => `static const char *const ${n}_${i}[] = {\n${f.map((r) => '  "' + r + '"').join(',\n')}\n};`).join('\n') +
    `\nstatic const char *const *const ${n}[] = { ${a.frames.map((_, i) => n + '_' + i).join(', ')} };\nenum { ${n}_w = ${a.w}, ${n}_h = ${a.h}, ${n}_frames = ${a.frames.length} };\n`;
}

/** Colours used, most frequent first. */
function used(frames: string[][]): number[] {
  const n = new Map<number, number>();
  for (const f of frames) for (const r of f) for (const c of r) if (c !== '.') n.set(index(c), (n.get(index(c)) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
}
/** The k colours that lose least when every other colour moves to its nearest one. */
function best(frames: string[][], k: number): number[] {
  const cols = used(frames), count = new Map<number, number>();
  for (const f of frames) for (const r of f) for (const c of r) if (c !== '.') count.set(index(c), (count.get(index(c)) || 0) + 1);
  const keep = cols.slice();
  while (keep.length > k) {
    let drop = 0, cost = Infinity;
    keep.forEach((_, i) => { const rest = keep.filter((_c, j) => j !== i); const e = cols.reduce((s, c) => s + count.get(c)! * Math.min(...rest.map((v) => dist(PALETTE16[c], PALETTE16[v]))), 0); if (e < cost) { cost = e; drop = i; } });
    keep.splice(drop, 1);
  }
  return keep;
}
export interface TileSet { asm: string; palette: number[]; tiles: number; tilesWide: number; tilesHigh: number }
const pad8 = (rows: string[]) => { const w = Math.ceil(rows[0].length / 8) * 8, r = rows.map((s) => s.padEnd(w, '.')); while (r.length % 8) r.push('.'.repeat(w)); return r; };
/** Cuts rows into 8x8 blocks, left to right then down. */
export function cut8(rows: string[]): string[][] { const r = pad8(rows), out: string[][] = []; for (let y = 0; y < r.length; y += 8) for (let x = 0; x < r[0].length; x += 8) out.push(r.slice(y, y + 8).map((s) => s.slice(x, x + 8))); return out; }

/** The colours a console's sprite can hold, and which of them each library colour becomes (1-based; 0 is see-through). */
function reduce(a: Art, sys: 'nes' | 'gb' | 'gbc' | 'sms' | 'gg'): { keep: number[]; to: Map<number, number>; entries: number[] } {
  const keep = best(a.frames, sys === 'sms' || sys === 'gg' ? 15 : 3), lum = (i: number) => rgb(PALETTE16[i]).reduce((s, v, k) => s + v * [3, 6, 1][k], 0);
  keep.sort((x, y) => (sys === 'gb' ? lum(y) - lum(x) : 0));                    // the Game Boy's shades go light to dark
  const to = new Map(used(a.frames).map((c) => { let b = 0; keep.forEach((k, i) => { if (dist(PALETTE16[c], PALETTE16[k]) < dist(PALETTE16[c], PALETTE16[keep[b]])) b = i; }); return [c, b + 1] as const; }));
  return { keep, to, entries: sys === 'gb' ? [0xe4] : [0, ...keep.map((k) => PALETTE16[k])].map((c, i) => (sys === 'nes' && !i ? 0x0f : paletteEntry(c, sys))) };
}
/** Every frame as colour numbers for a console (0 = see-through), the colours behind numbers 1 and up, and its palette entries. */
export function spriteCells(a: Art, sys: Console): { frames: Grid[]; colors: number[]; entries: number[] } {
  const small = sys === 'nes' || sys === 'gb' || sys === 'gbc' || sys === 'sms' || sys === 'gg', r = small ? reduce(a, sys) : null, cols = r ? r.keep : used(a.frames).slice(0, 15);
  const num = (c: string) => (c === '.' ? 0 : r ? r.to.get(index(c))! : Math.max(0, cols.indexOf(index(c))) + 1);
  return { frames: a.frames.map((f) => f.map((row) => [...row].map(num))), colors: cols.map((c) => PALETTE16[c]), entries: r ? r.entries : [0, ...cols.map((c) => paletteEntry(PALETTE16[c], sys))] };
}
/** Our assembler's .row tiles. Colour 0 is see-through; the returned palette starts with the backdrop. */
export function spriteToTiles(a: Art, sys: 'nes' | 'gb' | 'gbc' | 'sms' | 'gg'): TileSet {
  const { to: map, entries: palette } = reduce(a, sys), n = ident(a.name), tw = Math.ceil(a.w / 8), th = Math.ceil(a.h / 8), word = sys === 'gbc' || sys === 'gg';
  const body = a.frames.map((f, i) => `; frame ${i}\n` + cut8(f).map((t) => t.map((r) => '  .row "' + [...r].map((c) => (c === '.' ? '.' : map.get(index(c))!.toString(16).toUpperCase())).join('') + '"').join('\n')).join('\n\n')).join('\n');
  const pal = `${n}_palette:\n  ${word ? '.word' : '.byte'} ${palette.map((p) => (word ? '$' + p.toString(16).toUpperCase().padStart(4, '0') : hex2(p))).join(', ')}\n`;
  return { asm: `; ${a.name}: ${tw}x${th} tiles a frame, ${a.frames.length} frame(s), in reading order\n${n}_tiles:\n${body}\n${n}_tiles_end:\n${pal}`, palette, tiles: tw * th * a.frames.length, tilesWide: tw, tilesHigh: th };
}

type Grid = number[][];
/** One 8x8 tile of colour numbers in a console's own bytes. */
export function packTile(t: Grid, sys: Console): number[] {
  const plane = (r: number[], p: number) => r.reduce((b, v, x) => b | (((v >> p) & 1) << (7 - x)), 0);
  if (sys === 'nes') return [0, 1].flatMap((p) => t.map((r) => plane(r, p)));
  if (sys === 'gb' || sys === 'gbc') return t.flatMap((r) => [plane(r, 0), plane(r, 1)]);
  if (sys === 'sms' || sys === 'gg') return t.flatMap((r) => [0, 1, 2, 3].map((p) => plane(r, p)));
  if (sys === 'snes') return [0, 2].flatMap((p) => t.flatMap((r) => [plane(r, p), plane(r, p + 1)]));
  return t.flatMap((r) => [0, 2, 4, 6].map((x) => (sys === 'gba' ? r[x] | (r[x + 1] << 4) : (r[x] << 4) | r[x + 1])));   // GBA: low nibble is the left pixel; Genesis: high
}
const grids = (a: Art) => { const cols = used(a.frames).slice(0, 15); return { cols, tiles: a.frames.flatMap((f) => cut8(f)).map((t) => t.map((r) => [...r].map((c) => (c === '.' ? 0 : Math.max(0, cols.indexOf(index(c))) + 1)))) }; };
export interface Packed { tiles: Uint8Array; palette: number[] }
export function spriteToBytes(a: Art, sys: Console): Packed { const { cols, tiles } = grids(a); return { tiles: Uint8Array.from(tiles.flatMap((t) => packTile(t, sys))), palette: [0, ...cols.map((c) => paletteEntry(PALETTE16[c], sys))] }; }
export const spriteToSnes = (a: Art): Packed => spriteToBytes(a, 'snes');
export const spriteToGenesis = (a: Art): Packed => spriteToBytes(a, 'genesis');
/** C arrays for hardware sprites or backgrounds on the GBA: u32 tiles (8 words each) and a u16 palette. */
export function spriteToGba4bpp(a: Art): string {
  const { tiles, palette } = spriteToBytes(a, 'gba'), n = ident(a.name), v = new DataView(tiles.buffer), words: string[] = [];
  for (let i = 0; i < tiles.length; i += 4) words.push(h16(v.getUint32(i, true), 8));
  return `/* ${a.name}: ${Math.ceil(a.w / 8)}x${Math.ceil(a.h / 8)} tiles a frame, ${a.frames.length} frame(s), 4 bits a pixel, 1D mapping */\nstatic const unsigned int ${n}_tiles[${words.length}] = {\n  ${words.join(', ').replace(/((?:\w+, ){8})/g, '$1\n  ')}\n};\nstatic const unsigned short ${n}_pal[16] = { ${Array.from({ length: 16 }, (_, i) => h16(palette[i] || 0)).join(', ')} };\n`;
}

export interface Sheet extends Pixels { frames: Record<string, { x: number; y: number; w: number; h: number; count: number; fps: number }> }
/** Packs sprites on shelves; the frames of one sprite sit side by side. */
export function sheet(list: Art[], maxW = 256): Sheet {
  const width = Math.max(maxW, ...list.map((a) => a.w * a.frames.length)), frames: Sheet['frames'] = {}; let x = 0, y = 0, row = 0;
  for (const a of [...list].sort((p, q) => q.h - p.h)) { const w = a.w * a.frames.length; if (x + w > width) { x = 0; y += row; row = 0; } frames[a.name] = { x, y, w: a.w, h: a.h, count: a.frames.length, fps: a.fps }; x += w; row = Math.max(row, a.h); }
  const h = Math.max(1, y + row), data = new Uint8ClampedArray(width * h * 4);
  for (const a of list) a.frames.forEach((_, i) => { const p = spriteToPixels(a, i), f = frames[a.name]; for (let j = 0; j < p.h; j++) data.set(p.data.subarray(j * p.w * 4, (j + 1) * p.w * 4), ((f.y + j) * width + f.x + i * a.w) * 4); });
  return { w: width, h, data, frames };
}

export interface Quantized {
  w: number; h: number;
  /** 0xRRGGBB; index 0 is reserved for see-through pixels when the picture has any. */
  palette: number[]; indices: Uint8Array; pixels: Uint8ClampedArray;
  /** Unique 8x8 tiles after removing repeats and mirrored copies, and one cell per tile of the picture. */
  tiles: Grid[]; map: { tile: number; flipX: boolean; flipY: boolean }[]; tilesWide: number; tilesHigh: number; transparent: boolean;
}
/** Median cut, then a few rounds of k-means, snapped to what the console can show; Floyd-Steinberg dithering if asked. flips: false for consoles whose background cannot mirror tiles. */
export function quantize(px: ArrayLike<number>, w: number, h: number, colors = 16, dither = false, depth: ColorDepth = '15bit', flips = true): Quantized {
  if (!(w > 0 && h > 0) || px.length < w * h * 4) throw new Error('quantize needs w*h*4 bytes of RGBA');
  let transparent = false; const hist = new Map<number, number>();
  for (let i = 0; i < w * h; i++) { if (px[i * 4 + 3] < 128) { transparent = true; continue; } const c = snap((px[i * 4] << 16) | (px[i * 4 + 1] << 8) | px[i * 4 + 2], depth); hist.set(c, (hist.get(c) || 0) + 1); }
  const k = Math.max(1, Math.min(256, colors) - (transparent ? 1 : 0)), all = [...hist].map(([c, n]) => ({ v: rgb(c), n }));
  let boxes = [all];
  while (boxes.length < k) {
    let pick = -1, axis = 0, score = 0;
    boxes.forEach((b, i) => { if (b.length < 2) return; const n = b.reduce((s, x) => s + x.n, 0); for (let a = 0; a < 3; a++) { let lo = 255, hi = 0; for (const x of b) { lo = Math.min(lo, x.v[a]); hi = Math.max(hi, x.v[a]); } const s = (hi - lo) * Math.sqrt(n) * [1, 1.3, .8][a]; if (s > score) { score = s; pick = i; axis = a; } } });
    if (pick < 0) break;
    const b = boxes[pick].sort((p, q) => p.v[axis] - q.v[axis]), half = b.reduce((s, x) => s + x.n, 0) / 2; let n = 0, i = 0;
    while (i < b.length - 1 && (n += b[i].n) < half) i++;
    boxes = [...boxes.slice(0, pick), b.slice(0, Math.max(1, i)), b.slice(Math.max(1, i)), ...boxes.slice(pick + 1)];
  }
  const mean = (b: typeof all) => { const n = b.reduce((s, x) => s + x.n, 0) || 1; return ([0, 1, 2].map((a) => Math.round(b.reduce((s, x) => s + x.v[a] * x.n, 0) / n))).reduce((v, x) => (v << 8) | x, 0); };
  let pal = boxes.filter((b) => b.length).map(mean);
  const near = (c: number, p: number[]) => { let b = 0, d = Infinity; for (let i = 0; i < p.length; i++) { const e = dist(c, p[i]); if (e < d) { d = e; b = i; } } return b; };
  for (let it = 0; it < 4 && all.length < 20000; it++) { const g: (typeof all)[] = pal.map(() => []); for (const x of all) g[near((x.v[0] << 16) | (x.v[1] << 8) | x.v[2], pal)].push(x); pal = pal.map((p, i) => (g[i].length ? mean(g[i]) : p)); }
  pal = [...new Set(pal.map((c) => snap(c, depth)))]; if (!pal.length) pal = [0];
  const palette = transparent ? [0, ...pal] : pal, off = transparent ? 1 : 0, indices = new Uint8Array(w * h), pixels = new Uint8ClampedArray(w * h * 4), err = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (px[i * 4 + 3] < 128) continue;
    const v = [0, 1, 2].map((a) => Math.max(0, Math.min(255, Math.round(px[i * 4 + a] + (dither ? err[i * 3 + a] : 0))))), b = near((v[0] << 16) | (v[1] << 8) | v[2], pal), q = rgb(pal[b]);
    indices[i] = b + off; pixels.set([...q, 255], i * 4);
    if (dither) for (const [dx, dy, f] of [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]]) if (x + dx >= 0 && x + dx < w && y + dy < h) for (let a = 0; a < 3; a++) err[((y + dy) * w + x + dx) * 3 + a] += ((v[a] - q[a]) * f) / 16;
  }
  const tilesWide = Math.ceil(w / 8), tilesHigh = Math.ceil(h / 8), tiles: Grid[] = [], map: Quantized['map'] = [], seen = new Map<string, Quantized['map'][0]>();
  for (let ty = 0; ty < tilesHigh; ty++) for (let tx = 0; tx < tilesWide; tx++) {
    const t: Grid = Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_x, x) => (tx * 8 + x < w && ty * 8 + y < h ? indices[(ty * 8 + y) * w + tx * 8 + x] : 0)));
    let hit = seen.get(t.join('|'));
    if (!hit) {
      hit = { tile: tiles.length, flipX: false, flipY: false }; tiles.push(t);
      const fx = t.map((r) => r.slice().reverse());                             // every flipped look of this tile points back to it
      for (const [g, flipX, flipYv] of [[t, false, false], [fx, true, false], [t.slice().reverse(), false, true], [fx.slice().reverse(), true, true]] as const) if ((flips || !(flipX || flipYv)) && !seen.has(g.join('|'))) seen.set(g.join('|'), { tile: hit.tile, flipX, flipY: flipYv });
    }
    map.push(hit);
  }
  return { w, h, palette, indices, pixels, tiles, map, tilesWide, tilesHigh, transparent };
}
