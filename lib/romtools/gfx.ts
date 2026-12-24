// 8x8 tile graphics in each console's own format: decode, encode, contact sheets, and finding tiles in a ROM.
export type TileFormat = '1bpp' | 'nes' | 'gb' | 'snes2' | 'snes4' | 'snes8' | 'sms' | 'md' | 'gba4' | 'gba8' | 'pce';
/** For planar formats: where bit plane p of row y lives inside the tile. */
const PLANAR: Partial<Record<TileFormat, { planes: number; at: (p: number, y: number) => number }>> = {
  '1bpp': { planes: 1, at: (_p, y) => y },
  nes: { planes: 2, at: (p, y) => p * 8 + y },
  gb: { planes: 2, at: (p, y) => y * 2 + p },
  snes2: { planes: 2, at: (p, y) => y * 2 + p },
  snes4: { planes: 4, at: (p, y) => (p >> 1) * 16 + y * 2 + (p & 1) },
  snes8: { planes: 8, at: (p, y) => (p >> 1) * 16 + y * 2 + (p & 1) },
  sms: { planes: 4, at: (p, y) => y * 4 + p },
  pce: { planes: 4, at: (p, y) => (p >> 1) * 16 + y * 2 + (p & 1) }
};
export const TILE_FORMATS: TileFormat[] = ['1bpp', 'nes', 'gb', 'snes2', 'snes4', 'snes8', 'sms', 'md', 'gba4', 'gba8', 'pce'];
export const tileBytes = (f: TileFormat): number => (f === 'md' || f === 'gba4' ? 32 : f === 'gba8' ? 64 : PLANAR[f]!.planes * 8);
export const tileColors = (f: TileFormat): number => (f === 'md' || f === 'gba4' ? 16 : f === 'gba8' ? 256 : 1 << PLANAR[f]!.planes);
export const formatFor = (sys: string): TileFormat => (({ gba: 'gba4', gb: 'gb', nes: 'nes', snes: 'snes4', segaMD: 'md', segaMS: 'sms', segaGG: 'sms', atari2600: '1bpp', pce: 'pce' }) as Record<string, TileFormat>)[sys] || '1bpp';

/** 64 colour indices, row by row. */
export function decodeTile(b: Uint8Array, o: number, f: TileFormat): Uint8Array {
  const out = new Uint8Array(64), pl = PLANAR[f];
  if (pl) { for (let y = 0; y < 8; y++) for (let p = 0; p < pl.planes; p++) { const v = b[o + pl.at(p, y)] ?? 0; for (let x = 0; x < 8; x++) out[y * 8 + x] |= ((v >> (7 - x)) & 1) << p; } }
  else if (f === 'gba8') for (let i = 0; i < 64; i++) out[i] = b[o + i] ?? 0;
  else for (let i = 0; i < 64; i++) { const v = b[o + (i >> 1)] ?? 0; out[i] = (i & 1) === (f === 'md' ? 0 : 1) ? v >> 4 : v & 15; }   // Genesis: left pixel in the high half; GBA: in the low half
  return out;
}
export function encodeTile(px: ArrayLike<number>, f: TileFormat): Uint8Array {
  const out = new Uint8Array(tileBytes(f)), pl = PLANAR[f], max = tileColors(f);
  for (let i = 0; i < 64; i++) if (px[i] >= max) throw new Error('colour ' + px[i] + ' does not fit; ' + f + ' tiles use 0-' + (max - 1));
  if (pl) { for (let y = 0; y < 8; y++) for (let p = 0; p < pl.planes; p++) { let v = 0; for (let x = 0; x < 8; x++) v |= ((px[y * 8 + x] >> p) & 1) << (7 - x); out[pl.at(p, y)] = v; } }
  else if (f === 'gba8') out.set(Array.from(px).slice(0, 64));
  else for (let i = 0; i < 64; i++) out[i >> 1] |= (i & 1) === (f === 'md' ? 0 : 1) ? px[i] << 4 : px[i];
  return out;
}

export type Rgb = [number, number, number];
/** Clear, distinct colours when the real palette is not known. Index 0 is dark, like most backgrounds. */
export function defaultPalette(n: number): Rgb[] {
  if (n <= 4) return ([[24, 24, 36], [104, 112, 140], [176, 184, 200], [248, 248, 248]] as Rgb[]).slice(0, n).map((c, i) => (n === 2 && i ? [248, 248, 248] as Rgb : c));
  const base: Rgb[] = [[24, 24, 36], [248, 248, 248], [200, 60, 60], [240, 150, 60], [250, 220, 90], [110, 200, 90], [40, 130, 90], [70, 190, 210], [60, 110, 220], [110, 70, 190], [210, 110, 200], [130, 80, 50], [220, 180, 140], [160, 164, 176], [100, 104, 120], [60, 62, 78]];
  return Array.from({ length: n }, (_, i) => (i < 16 ? base[i] : [(i * 53) & 255, (i * 97) & 255, (i * 29) & 255] as Rgb));
}
export function tileSheet(b: Uint8Array, offset: number, count: number, f: TileFormat, opts: { columns?: number; palette?: Rgb[] } = {}): { w: number; h: number; data: Uint8ClampedArray; tiles: number } {
  const size = tileBytes(f), tiles = Math.max(1, Math.min(count, Math.floor((b.length - offset) / size))), cols = Math.min(opts.columns || 16, tiles), rows = Math.ceil(tiles / cols), w = cols * 8, h = rows * 8;
  const data = new Uint8ClampedArray(w * h * 4), pal = opts.palette?.length ? opts.palette : defaultPalette(tileColors(f));
  for (let t = 0; t < tiles; t++) {
    const px = decodeTile(b, offset + t * size, f), ox = (t % cols) * 8, oy = Math.floor(t / cols) * 8;
    for (let i = 0; i < 64; i++) { const c = pal[px[i] % pal.length], k = ((oy + (i >> 3)) * w + ox + (i & 7)) * 4; data[k] = c[0]; data[k + 1] = c[1]; data[k + 2] = c[2]; data[k + 3] = 255; }
  }
  return { w, h, data, tiles };
}

/** How much 64 pixels look drawn rather than random: neighbours agree, but the tile is not empty. 0…1. */
function look(px: Uint8Array): number {
  let same = 0; const seen = new Set<number>();
  for (let i = 0; i < 64; i++) { seen.add(px[i]); if ((i & 7) < 7 && px[i] === px[i + 1]) same++; if (i < 56 && px[i] === px[i + 8]) same++; }
  return seen.size < 2 ? -1 : same / 112;
}
/** Ranks stretches of the file that look like tiles. A heuristic: check the winners with a tile sheet. */
export function findGraphics(b: Uint8Array, f: TileFormat, opts: { from?: number; to?: number; max?: number } = {}): { offset: number; tiles: number; score: number }[] {
  const size = tileBytes(f), run = 32, block = size * run, out: { offset: number; tiles: number; score: number }[] = [], to = Math.min(opts.to ?? b.length, b.length);
  const chance = 1 / tileColors(f);
  for (let o = opts.from ?? 0; o + size * 8 <= to; o += block) {
    let sum = 0, drawn = 0;
    const n = Math.min(run, Math.floor((to - o) / size));
    for (let t = 0; t < n; t++) { const s = look(decodeTile(b, o + t * size, f)); if (s >= 0) { sum += s; drawn++; } }
    if (drawn < n / 4) continue;
    const score = Math.max(0, (sum / drawn - chance) / (1 - chance)), last = out[out.length - 1];
    if (score < 0.3) continue;
    if (last && last.offset + last.tiles * size === o && Math.abs(last.score - score) < 0.2) { last.score = (last.score * last.tiles + score * n) / (last.tiles + n); last.tiles += n; }
    else out.push({ offset: o, tiles: n, score });
  }
  return out.sort((a, c) => c.score * Math.min(4, Math.log2(c.tiles)) - a.score * Math.min(4, Math.log2(a.tiles))).slice(0, opts.max || 12);
}
