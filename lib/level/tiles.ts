/* The built-in tile sets, original art drawn in code (CC0): three moods with the same 48 tiles in the same places, so a level
   can change mood without being redrawn. 8 tiles across, 16x16 pixels each. */
import type { Sprite } from '../pixel/sprite';
import type { Kind, Mood, SheetSpec } from './model';
import { DOWN, LEFT, RIGHT, UP } from './autotile';

export const MOOD_LABEL: Record<Mood, string> = { meadow: 'Meadow', cave: 'Cave', city: 'Night city' };
export const MOOD_SKY: Record<Mood, string> = { meadow: '#8fd0f5', cave: '#1b1730', city: '#141832' };
export const COLUMNS = 8, SIZE = 16;

/** Tile numbers 17 to 48; 1 to 16 are the ground tiles (autotile.ts). */
export const TILES: [name: string, kind: Kind][] = [
  ['stone', 'solid'], ['brick', 'solid'], ['cracked stone', 'solid'], ['crate', 'solid'], ['platform left', 'oneway'], ['platform middle', 'oneway'], ['platform right', 'oneway'], ['small platform', 'oneway'],
  ['ladder', 'ladder'], ['rope', 'ladder'], ['spikes', 'hazard'], ['ceiling spikes', 'hazard'], ['water surface', 'water'], ['water', 'water'], ['lava surface', 'hazard'], ['lava', 'hazard'],
  ['coin', 'coin'], ['gem', 'coin'], ['door top', 'none'], ['door bottom', 'none'], ['sign', 'none'], ['lamp', 'none'], ['tuft', 'none'], ['bush', 'none'],
  ['cloud left', 'none'], ['cloud middle', 'none'], ['cloud right', 'none'], ['window', 'none'], ['back wall', 'none'], ['fence', 'none'], ['banner', 'none'], ['star', 'none']
];
export const TILE_COUNT = 16 + TILES.length;
export const tileNo = (name: string): number => { const i = TILES.findIndex((t) => t[0] === name); if (i < 0) throw new Error('No tile called ' + name); return 17 + i; };
export const tileName = (n: number): string => (n >= 1 && n <= 16 ? 'ground' : TILES[n - 17]?.[0] || '');
export const builtinPath = (m: Mood): string => 'levels/tiles-' + m + '.png';
export const builtinSheet = (m: Mood): SheetSpec => ({ image: builtinPath(m), builtin: m, columns: COLUMNS, count: TILE_COUNT, margin: 0, spacing: 0, ground: 1 });
export function builtinKinds(): Record<number, Kind> {
  const k: Record<number, Kind> = {};
  for (let i = 1; i <= 16; i++) k[i] = 'solid';
  TILES.forEach(([, kind], i) => { if (kind !== 'none') k[17 + i] = kind; });
  return k;
}

interface Colors { body: number; dark: number; light: number; line: number; top: number; topLight: number; topDark: number; stone: number; stoneDark: number; stoneLight: number; brick: number; brickDark: number; wood: number; woodDark: number; woodLight: number; cloud: number; cloudDark: number; wall: number; wallDark: number; plant: number; plantDark: number; glow: number }
const C: Record<Mood, Colors> = {
  meadow: { body: 0xa9703f, dark: 0x8a5630, light: 0xc48b55, line: 0x5f3819, top: 0x58b947, topLight: 0x9be36a, topDark: 0x2f7f35, stone: 0x9aa3b2, stoneDark: 0x6d7687, stoneLight: 0xc6cedb, brick: 0xc8604a, brickDark: 0x8f3d31, wood: 0xb77b45, woodDark: 0x7a4b25, woodLight: 0xdca468, cloud: 0xffffff, cloudDark: 0xcfe4f5, wall: 0x7fa9bf, wallDark: 0x6690a8, plant: 0x4aa843, plantDark: 0x2c7435, glow: 0xffd84d },
  cave: { body: 0x5b5278, dark: 0x463f61, light: 0x756b96, line: 0x2a2440, top: 0x8f86b3, topLight: 0xc3bbe0, topDark: 0x6a6190, stone: 0x6f7f8f, stoneDark: 0x4b5968, stoneLight: 0x9db0bf, brick: 0x7d5a72, brickDark: 0x55394f, wood: 0x8e6a4c, woodDark: 0x573d2b, woodLight: 0xb98f68, cloud: 0x3b3458, cloudDark: 0x2c2745, wall: 0x2f2949, wallDark: 0x251f3c, plant: 0x3fb8a4, plantDark: 0x26796f, glow: 0x7df0ff },
  city: { body: 0x3a4468, dark: 0x2c3453, light: 0x4d5a85, line: 0x171c33, top: 0xf45d9c, topLight: 0xffa3c8, topDark: 0x9c3468, stone: 0x5b6788, stoneDark: 0x3f4965, stoneLight: 0x8793b8, brick: 0x6d4a78, brickDark: 0x472e52, wood: 0x4f8fa8, woodDark: 0x2c566a, woodLight: 0x7fd0e6, cloud: 0x39406a, cloudDark: 0x2a3055, wall: 0x232a4a, wallDark: 0x1b213c, plant: 0x37a389, plantDark: 0x20655a, glow: 0xffe066 }
};

const noise = (x: number, y: number, s: number): number => { let n = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(s + 1, 974711); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };

class Pen {
  s: Sprite; ox: number; oy: number;
  constructor(s: Sprite, n: number) { this.s = s; this.ox = ((n - 1) % COLUMNS) * SIZE; this.oy = Math.floor((n - 1) / COLUMNS) * SIZE; }
  px(x: number, y: number, c: number, a = 255): void { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) this.s.px[(this.oy + y) * this.s.w + this.ox + x] = c < 0 ? 0 : ((c << 8) | a) >>> 0; }
  box(x: number, y: number, w: number, h: number, c: number, a = 255): void { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c, a); }
  disc(cx: number, cy: number, rx: number, ry: number, c: number, a = 255): void { for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) this.px(x, y, c, a); }
}

function ground(p: Pen, k: Colors, mask: number): void {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const n = noise(x >> 1, y >> 1, 7); p.px(x, y, n > 0.86 ? k.light : n < 0.2 ? k.dark : k.body); }
  if (!(mask & DOWN)) { p.box(0, 14, 16, 1, k.dark); p.box(0, 15, 16, 1, k.line); }
  if (!(mask & LEFT)) { p.box(0, 0, 1, 16, k.line); p.box(1, 0, 1, 16, k.dark); }
  if (!(mask & RIGHT)) { p.box(15, 0, 1, 16, k.line); p.box(14, 0, 1, 16, k.dark); }
  if (!(mask & UP)) {
    p.box(0, 0, 16, 1, k.topLight); p.box(0, 1, 16, 3, k.top);
    for (let x = 0; x < 16; x++) { const d = [1, 2, 2, 1, 0, 1, 2, 3, 2, 1, 1, 0, 1, 2, 2, 1][x]; p.box(x, 4, 1, d, k.top); p.px(x, 4 + d, k.topDark); }
  }
  for (const [side, x, y] of [[UP | LEFT, 0, 0], [UP | RIGHT, 15, 0], [DOWN | LEFT, 0, 15], [DOWN | RIGHT, 15, 15]]) if (!(mask & side)) p.px(x, y, -1);
}
const block = (p: Pen, c: number, dark: number, light: number, line: number): void => { p.box(0, 0, 16, 16, line); p.box(1, 1, 14, 14, c); p.box(1, 1, 14, 1, light); p.box(1, 1, 1, 14, light); p.box(1, 14, 14, 1, dark); p.box(14, 1, 1, 14, dark); };
function plank(p: Pen, k: Colors, x0: number, x1: number): void {
  p.box(x0, 0, x1 - x0, 1, k.woodLight); p.box(x0, 1, x1 - x0, 3, k.wood); p.box(x0, 4, x1 - x0, 1, k.woodDark);
  for (const x of [5, 10]) if (x > x0 && x < x1) p.box(x, 1, 1, 3, k.woodDark);
}
const spikes = (p: Pen, k: Colors, down: boolean): void => { for (let i = 0; i < 4; i++) for (let y = 0; y < 10; y++) { const w = y / 2.6, at = (x: number, c: number) => p.px(x, down ? 9 - y : 6 + y, c); for (let x = -Math.floor(w / 2) - (y > 5 ? 1 : 0); x <= Math.floor(w / 2); x++) at(i * 4 + 2 + x, x < 0 ? k.stoneLight : x === 0 ? 0xeef2f8 : k.stoneDark); } };
const liquid = (p: Pen, surface: boolean, deep: number, mid: number, foam: number, a: number): void => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const top = surface ? 3 + Math.round(Math.sin((x / 16) * Math.PI * 2) * 1.2) : -1;
    if (y < top) continue;
    p.px(x, y, surface && y === top ? foam : noise(x >> 2, y >> 1, 3) > 0.8 ? mid : deep, a);
  }
};

const paint: ((p: Pen, k: Colors) => void)[] = [
  (p, k) => { block(p, k.stone, k.stoneDark, k.stoneLight, k.line); for (let i = 0; i < 9; i++) p.px(3 + noise(i, 1, 2) * 10, 3 + noise(i, 2, 2) * 10, i % 2 ? k.stoneDark : k.stoneLight); },
  (p, k) => { p.box(0, 0, 16, 16, k.brickDark); for (let r = 0; r < 4; r++) for (let x = 0; x < 16; x++) if ((x + (r % 2) * 4) % 8 !== 7) { p.box(x, r * 4, 1, 3, k.brick); if ((x + r) % 5 === 0) p.px(x, r * 4 + 1, k.brickDark); } },
  (p, k) => { block(p, k.stone, k.stoneDark, k.stoneLight, k.line); let x = 5; for (let y = 2; y < 14; y++) { p.px(x, y, k.line); if (y % 3 === 0) p.px(x + 1, y, k.stoneDark); x += y % 4 === 1 ? 2 : y % 3 === 0 ? -1 : 0; } },
  (p, k) => { block(p, k.wood, k.woodDark, k.woodLight, k.woodDark); p.box(3, 3, 10, 10, k.woodDark); p.box(4, 4, 8, 8, k.wood); for (let i = 0; i < 8; i++) { p.px(4 + i, 4 + i, k.woodLight); p.px(11 - i, 4 + i, k.woodLight); } },
  (p, k) => { plank(p, k, 1, 16); p.box(3, 5, 2, 3, k.woodDark); },
  (p, k) => plank(p, k, 0, 16),
  (p, k) => { plank(p, k, 0, 15); p.box(11, 5, 2, 3, k.woodDark); },
  (p, k) => { plank(p, k, 1, 15); p.box(4, 5, 2, 2, k.woodDark); p.box(10, 5, 2, 2, k.woodDark); },
  (p, k) => { for (const x of [2, 12]) { p.box(x, 0, 2, 16, k.wood); p.box(x + 1, 0, 1, 16, k.woodDark); } for (const y of [2, 7, 12]) { p.box(4, y, 8, 1, k.woodLight); p.box(4, y + 1, 8, 1, k.woodDark); } },
  (p, k) => { for (let y = 0; y < 16; y++) { p.px(7, y, y % 4 < 2 ? k.woodLight : k.wood); p.px(8, y, y % 4 < 2 ? k.wood : k.woodDark); } p.box(6, 7, 4, 2, k.woodDark); },
  (p, k) => spikes(p, k, false),
  (p, k) => spikes(p, k, true),
  (p, k) => liquid(p, true, k === C.city ? 0x2b6fb0 : 0x3f94dd, 0x6fb7f0, 0xe3f6ff, 205),
  (p, k) => liquid(p, false, k === C.city ? 0x2b6fb0 : 0x3f94dd, 0x6fb7f0, 0xe3f6ff, 205),
  (p) => liquid(p, true, 0xe2502b, 0xffa23a, 0xffe27a, 255),
  (p) => liquid(p, false, 0xe2502b, 0xffa23a, 0xffe27a, 255),
  (p) => { p.disc(7.5, 7.5, 5, 6, 0x8f5a10); p.disc(7.5, 7.5, 4, 5, 0xf7bf2c); p.disc(6.5, 6.5, 2.2, 3.2, 0xffe57c); p.box(7, 5, 2, 5, 0xc98516); },
  (p) => { for (let y = 0; y < 11; y++) { const w = y < 4 ? 3 + y : 6.5 - (y - 4) * 0.95; for (let x = Math.ceil(7.5 - w); x <= Math.floor(7.5 + w); x++) p.px(x, y + 3, x < 6 ? 0x9ff5ff : x < 10 ? 0x39c9ea : 0x1b86b4); } },
  (p, k) => { p.disc(7.5, 8, 7, 8, k.woodDark); p.box(1, 8, 14, 8, k.woodDark); p.disc(7.5, 8.5, 5.5, 6.5, k.wood); p.box(2, 9, 12, 7, k.wood); p.box(7, 2, 1, 14, k.woodDark); p.box(4, 6, 2, 3, k.glow); p.box(10, 6, 2, 3, k.glow); },
  (p, k) => { p.box(1, 0, 14, 16, k.woodDark); p.box(2, 0, 12, 16, k.wood); p.box(7, 0, 1, 16, k.woodDark); p.box(2, 11, 12, 1, k.woodDark); p.box(11, 3, 2, 2, k.glow); },
  (p, k) => { p.box(7, 9, 2, 7, k.woodDark); p.box(1, 2, 14, 8, k.woodDark); p.box(2, 3, 12, 6, k.woodLight); p.box(4, 4, 8, 1, k.woodDark); p.box(4, 6, 6, 1, k.woodDark); },
  (p, k) => { p.box(7, 6, 2, 10, k.stoneDark); p.box(5, 14, 6, 2, k.stoneDark); p.disc(7.5, 4, 4, 4, k.glow, 90); p.disc(7.5, 4, 2.4, 2.6, k.glow); p.px(7, 3, 0xffffff); },
  (p, k) => { for (const [x, h] of [[2, 4], [4, 7], [6, 5], [8, 8], [10, 5], [12, 6], [14, 3]]) for (let y = 0; y < h; y++) p.px(x + (y > 4 ? 1 : 0), 15 - y, y > h - 3 ? k.plant : k.plantDark); p.px(9, 7, k.glow); },
  (p, k) => { p.disc(4.5, 11, 4.4, 4.6, k.plantDark); p.disc(11, 11, 4.4, 4.6, k.plantDark); p.disc(7.5, 9, 5, 5, k.plant); p.disc(4, 10.5, 3, 3, k.plant); for (const [x, y] of [[6, 7], [10, 9], [4, 11]]) p.px(x, y, k.glow); p.box(1, 15, 14, 1, k.plantDark); },
  (p, k) => { p.disc(11, 8, 7, 6, k.cloudDark); p.box(8, 8, 8, 6, k.cloudDark); p.disc(12, 7, 7, 6, k.cloud); p.box(8, 7, 8, 5, k.cloud); },
  (p, k) => { p.box(0, 4, 16, 10, k.cloudDark); p.disc(7.5, 6, 9.5, 6, k.cloud); p.box(0, 6, 16, 6, k.cloud); },
  (p, k) => { p.disc(4, 8, 7, 6, k.cloudDark); p.box(0, 8, 8, 6, k.cloudDark); p.disc(3, 7, 7, 6, k.cloud); p.box(0, 7, 8, 5, k.cloud); },
  (p, k) => { p.box(0, 0, 16, 16, k.wall); p.box(2, 2, 12, 12, k.wallDark); p.box(3, 3, 10, 10, k.glow); p.box(7, 3, 2, 10, k.wallDark); p.box(3, 7, 10, 2, k.wallDark); },
  (p, k) => { p.box(0, 0, 16, 16, k.wall); for (let r = 0; r < 4; r++) for (let x = 0; x < 16; x++) if ((x + (r % 2) * 4) % 8 === 7) p.box(x, r * 4, 1, 4, k.wallDark); else p.px(x, r * 4 + 3, k.wallDark); },
  (p, k) => { p.box(0, 6, 16, 2, k.wood); p.box(0, 11, 16, 2, k.wood); for (const x of [1, 6, 11]) { p.box(x, 3, 3, 13, k.woodLight); p.box(x + 2, 3, 1, 13, k.woodDark); p.px(x + 1, 2, k.woodLight); } },
  (p, k) => { p.box(2, 1, 12, 1, k.stoneDark); p.box(3, 2, 10, 9, k.top); p.box(3, 2, 10, 1, k.topLight); for (let x = 0; x < 10; x++) p.box(3 + x, 11, 1, 3 - Math.abs(x < 5 ? x - 2 : x - 7), k.top); p.disc(7.5, 6, 2, 2, k.glow); },
  (p, k) => { for (let i = -3; i <= 3; i++) { p.px(8 + i, 8, i ? k.glow : 0xffffff); p.px(8, 8 + i, i ? k.glow : 0xffffff); } for (const d of [-1, 1]) { p.px(8 + d, 8 + d, k.glow); p.px(8 + d, 8 - d, k.glow); } }
];

export function drawSheet(m: Mood): Sprite {
  const s: Sprite = { w: COLUMNS * SIZE, h: (TILE_COUNT / COLUMNS) * SIZE, px: new Uint32Array(COLUMNS * SIZE * (TILE_COUNT / COLUMNS) * SIZE) };
  for (let i = 0; i < 16; i++) ground(new Pen(s, 1 + i), C[m], i);
  paint.forEach((f, i) => f(new Pen(s, 17 + i), C[m]));
  return s;
}

/** 0xRRGGBBAA pixels as the bytes a canvas wants, and back. */
export function toBytes(s: Sprite): Uint8ClampedArray<ArrayBuffer> { const d = new Uint8ClampedArray(s.w * s.h * 4); for (let i = 0; i < s.px.length; i++) { const c = s.px[i]; d[i * 4] = c >>> 24; d[i * 4 + 1] = (c >>> 16) & 255; d[i * 4 + 2] = (c >>> 8) & 255; d[i * 4 + 3] = c & 255; } return d; }
export function fromBytes(w: number, h: number, d: ArrayLike<number>): Sprite { const px = new Uint32Array(w * h); for (let i = 0; i < px.length; i++) px[i] = d[i * 4 + 3] ? ((d[i * 4] << 24) | (d[i * 4 + 1] << 16) | (d[i * 4 + 2] << 8) | d[i * 4 + 3]) >>> 0 : 0; return { w, h, px }; }

/** A new sheet, eight across with no gaps, holding every tile of the old one in the same order and then a drawing cut into tiles.
    Drawings are made for 16x16 tiles and are scaled to the tile size of the level. */
export function appendTiles(sheet: Sprite, spec: SheetSpec, size: number, art: Sprite): { sheet: Sprite; spec: SheetSpec; added: number } {
  const k = size / 16, cols = Math.max(1, Math.ceil(art.w / 16)), rows = Math.max(1, Math.ceil(art.h / 16)), added = cols * rows, count = spec.count + added;
  const out: Sprite = { w: COLUMNS * size, h: Math.ceil(count / COLUMNS) * size, px: new Uint32Array(COLUMNS * size * Math.ceil(count / COLUMNS) * size) };
  const put = (n: number, get: (x: number, y: number) => number) => { const ox = (n % COLUMNS) * size, oy = Math.floor(n / COLUMNS) * size; for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out.px[(oy + y) * out.w + ox + x] = get(x, y); };
  const at = (s: Sprite, x: number, y: number) => (x < s.w && y < s.h ? s.px[y * s.w + x] : 0);
  for (let i = 0; i < spec.count; i++) { const sx = spec.margin + (i % spec.columns) * (size + spec.spacing), sy = spec.margin + Math.floor(i / spec.columns) * (size + spec.spacing); put(i, (x, y) => at(sheet, sx + x, sy + y)); }
  for (let i = 0; i < added; i++) put(spec.count + i, (x, y) => at(art, (i % cols) * 16 + Math.floor(x / k), Math.floor(i / cols) * 16 + Math.floor(y / k)));
  return { sheet: out, spec: { ...spec, columns: COLUMNS, count, margin: 0, spacing: 0, builtin: null }, added };
}
/** Where a tile set with added drawings goes: its own file when the tiles already in it keep their places, else a name nothing uses. */
export function tilesPath(spec: SheetSpec, base: string, taken: (path: string) => boolean): string {
  if (!spec.builtin && /-tiles(-\d+)?\.png$/.test(spec.image) && spec.columns === COLUMNS && !spec.margin && !spec.spacing) return spec.image;
  for (let n = 1; ; n++) { const p = 'levels/' + base + '-tiles' + (n > 1 ? '-' + n : '') + '.png'; if (!taken(p)) return p; }
}
