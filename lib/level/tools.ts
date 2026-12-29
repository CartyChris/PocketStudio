/* Level Studio drawing tools. A brush is a tile number, 0 to erase, or GROUND for ground that draws its own edges. */
import { MAX_OBJECTS, TILE_LAYERS, inMap, newCells, type Level, type LevelObject, type ObjectType, type TileLayer } from './model';
import { fixGround, isGround } from './autotile';

export const GROUND = -1;
export interface Rect { x: number; y: number; w: number; h: number }
export interface Clip { w: number; h: number; cells: Uint16Array }

export const rectOf = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0) + 1, h: Math.abs(y1 - y0) + 1 });
export const inRect = (r: Rect, x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
/** The part of a rectangle inside the map; w or h is 0 when nothing is. */
export function clipRect(l: Level, r: Rect): Rect {
  const x = Math.max(0, r.x), y = Math.max(0, r.y);
  return { x, y, w: Math.max(0, Math.min(l.width, r.x + r.w) - x), h: Math.max(0, Math.min(l.height, r.y + r.h) - y) };
}

function put(l: Level, layer: TileLayer, x: number, y: number, brush: number): void {
  if (!inMap(l, x, y)) return;
  // The mask is worked out by fixGround afterwards; any ground tile marks the spot.
  if (brush === GROUND && !l.sheet.ground) return;
  l.cells[layer][y * l.width + x] = brush === GROUND ? l.sheet.ground : brush;
}

/** A line with no gaps; a single point when both ends are the same. */
export function drawLine(l: Level, layer: TileLayer, x0: number, y0: number, x1: number, y1: number, brush: number): void {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy, x = x0, y = y0;
  for (;;) {
    put(l, layer, x, y, brush);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
  fixGround(l, layer, Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1));
}
export function fillRect(l: Level, layer: TileLayer, r: Rect, brush: number): void {
  const c = clipRect(l, r);
  for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) put(l, layer, x, y, brush);
  fixGround(l, layer, c.x, c.y, c.x + c.w - 1, c.y + c.h - 1);
}
/** Four-way fill of the area with the same tile (all ground tiles count as the same). Returns how many cells it covered. */
export function floodFill(l: Level, layer: TileLayer, x: number, y: number, brush: number): number {
  if (!inMap(l, x, y) || (brush === GROUND && !l.sheet.ground)) return 0;
  const c = l.cells[layer], w = l.width, from = c[y * w + x], ground = isGround(l, from);
  if (brush === GROUND ? ground : from === brush) return 0;
  const seen = new Uint8Array(c.length), stack = [y * w + x];
  const same = (i: number) => !seen[i] && (ground ? isGround(l, c[i]) : c[i] === from);
  let n = 0;
  while (stack.length) {
    const i = stack.pop()!; if (!same(i)) continue;
    seen[i] = 1; n++;
    const cx = i % w;
    if (cx > 0) stack.push(i - 1); if (cx < w - 1) stack.push(i + 1);
    if (i >= w) stack.push(i - w); if (i + w < c.length) stack.push(i + w);
  }
  const v = brush === GROUND ? l.sheet.ground : brush;
  for (let i = 0; i < seen.length; i++) if (seen[i]) c[i] = v;
  fixGround(l, layer);
  return n;
}

export function copyRect(l: Level, layer: TileLayer, r: Rect): Clip {
  const c = clipRect(l, r), out = new Uint16Array(c.w * c.h);
  for (let y = 0; y < c.h; y++) out.set(l.cells[layer].subarray((c.y + y) * l.width + c.x, (c.y + y) * l.width + c.x + c.w), y * c.w);
  return { w: c.w, h: c.h, cells: out };
}
/** Puts a copy down exactly as it was, empty cells included. What falls outside the map is dropped. */
export function pasteClip(l: Level, layer: TileLayer, clip: Clip, x: number, y: number): Rect {
  for (let j = 0; j < clip.h; j++) for (let i = 0; i < clip.w; i++) if (inMap(l, x + i, y + j)) l.cells[layer][(y + j) * l.width + x + i] = Math.min(clip.cells[j * clip.w + i], l.sheet.count);
  fixGround(l, layer, x, y, x + clip.w - 1, y + clip.h - 1);
  return clipRect(l, { x, y, w: clip.w, h: clip.h });
}
export function moveRect(l: Level, layer: TileLayer, r: Rect, dx: number, dy: number): Rect {
  const c = clipRect(l, r), clip = copyRect(l, layer, c);
  fillRect(l, layer, c, 0);
  return pasteClip(l, layer, clip, c.x + dx, c.y + dy);
}

/** Changes the size of the map. ax and ay say which part stays put: 0 left or top, 0.5 middle, 1 right or bottom. Returns how many tiles and objects no longer fit. */
export function resizeLevel(l: Level, w: number, h: number, ax: number, ay: number): number {
  const dx = Math.round((w - l.width) * ax), dy = Math.round((h - l.height) * ay), cells = newCells(w, h);
  let lost = 0;
  for (const k of TILE_LAYERS) for (let y = 0; y < l.height; y++) for (let x = 0; x < l.width; x++) {
    const v = l.cells[k][y * l.width + x]; if (!v) continue;
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < w && ny < h) cells[k][ny * w + nx] = v; else lost++;
  }
  l.width = w; l.height = h; l.cells = cells;
  const moved = l.objects.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy }));
  l.objects = moved.filter((o) => inMap(l, o.x, o.y));
  for (const k of TILE_LAYERS) fixGround(l, k);
  return lost + moved.length - l.objects.length;
}

/* ----- objects ----- */
/** The last one placed wins, as it is drawn on top. */
export function objectAt(l: Level, x: number, y: number): number { for (let i = l.objects.length - 1; i >= 0; i--) if (l.objects[i].x === x && l.objects[i].y === y) return i; return -1; }
/** Adds an object and returns its index, or -1 when it cannot. There is one player start, so placing it again moves it. */
export function addObject(l: Level, type: ObjectType, x: number, y: number): number {
  if (!inMap(l, x, y)) return -1;
  if (type === 'start') { const i = l.objects.findIndex((o) => o.type === 'start'); if (i >= 0) { l.objects[i] = { ...l.objects[i], x, y }; return i; } }
  if (l.objects.length >= MAX_OBJECTS) return -1;
  const o: LevelObject = { type, name: type === 'custom' ? 'thing' : '', x, y, props: type === 'sign' ? { text: 'Hello' } : {} };
  l.objects.push(o); return l.objects.length - 1;
}
