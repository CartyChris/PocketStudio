/* Draws a level for Level Studio: the editing view, the small map and the play test. Browser only (canvas). */
import { TILE_LAYERS, tileRect, type Kind, type Level, type ObjectType, type TileLayer } from './model';
import type { Rect } from './tools';
import { camera, type Play } from './physics';

/** x and y are the level pixel at the top left of the canvas, zoom is screen pixels a level pixel. */
export interface View { x: number; y: number; zoom: number }
export type Picture = HTMLCanvasElement;
export const MIN_ZOOM = 0.05, MAX_ZOOM = 12;

export const KIND_MARK: Record<Kind, [color: string, letter: string]> = { none: ['', ''], solid: ['#3b82f6', 'S'], oneway: ['#a855f7', '1'], hazard: ['#ef4444', 'H'], ladder: ['#f59e0b', 'L'], water: ['#06b6d4', 'W'], coin: ['#eab308', 'C'] };
export const OBJECT_MARK: Record<ObjectType, [color: string, letter: string]> = { start: ['#166534', 'P'], enemy: ['#9f1239', 'E'], coin: ['#854d0e', 'C'], door: ['#1e40af', 'D'], sign: ['#6b21a8', 'S'], custom: ['#334155', '?'] };

/** A small picture of the whole level, kept up to date cell by cell. The small map uses it, and so does the main view when tiles are tiny. */
export class Overview {
  canvas: Picture; cell = 8;
  private shown: Record<TileLayer, Uint16Array> | null = null; private key = '';
  constructor() { this.canvas = document.createElement('canvas'); }
  update(l: Level, sheet: Picture, sheetKey: string): void {
    const key = [l.width, l.height, l.tileSize, l.background, sheetKey, ...TILE_LAYERS.map((k) => l.view[k].visible + '/' + l.view[k].opacity)].join('|'), g = this.canvas.getContext('2d'); if (!g) return;
    const all = key !== this.key || !this.shown;
    if (all) { this.key = key; this.canvas.width = l.width * this.cell; this.canvas.height = l.height * this.cell; this.shown = { background: new Uint16Array(l.width * l.height), main: new Uint16Array(l.width * l.height), foreground: new Uint16Array(l.width * l.height) }; }
    const old = this.shown!, c = this.cell, T = l.tileSize; g.imageSmoothingEnabled = true;
    for (let i = 0; i < old.main.length; i++) {
      if (!all && old.main[i] === l.cells.main[i] && old.background[i] === l.cells.background[i] && old.foreground[i] === l.cells.foreground[i]) continue;
      const x = (i % l.width) * c, y = Math.floor(i / l.width) * c; g.globalAlpha = 1; g.fillStyle = l.background; g.fillRect(x, y, c, c);
      for (const k of TILE_LAYERS) { const n = l.cells[k][i]; old[k][i] = n; if (!n || !l.view[k].visible) continue; g.globalAlpha = l.view[k].opacity; const r = tileRect(l.sheet, T, n); g.drawImage(sheet, r.x, r.y, T, T, x, y, c, c); }
    }
    g.globalAlpha = 1;
  }
}

/** Draws the tiles in sight. Edges are rounded to whole screen pixels, so no seams show at any zoom. */
function tiles(g: CanvasRenderingContext2D, l: Level, sheet: Picture, v: View, w: number, h: number, layers: readonly TileLayer[], taken?: Set<number>): void {
  const T = l.tileSize, z = v.zoom, sx = (x: number) => Math.round((x * T - v.x) * z), sy = (y: number) => Math.round((y * T - v.y) * z);
  const x0 = Math.max(0, Math.floor(v.x / T)), y0 = Math.max(0, Math.floor(v.y / T)), x1 = Math.min(l.width - 1, Math.floor((v.x + w / z) / T)), y1 = Math.min(l.height - 1, Math.floor((v.y + h / z) / T));
  g.imageSmoothingEnabled = false;
  for (const k of layers) {
    if (!l.view[k].visible || !l.view[k].opacity) continue;
    const c = l.cells[k]; g.globalAlpha = l.view[k].opacity;
    for (let y = y0; y <= y1; y++) { const top = sy(y), th = sy(y + 1) - top; for (let x = x0; x <= x1; x++) { const i = y * l.width + x, n = c[i]; if (!n || (k === 'main' && taken?.has(i))) continue; const r = tileRect(l.sheet, T, n), left = sx(x); g.drawImage(sheet, r.x, r.y, T, T, left, top, sx(x + 1) - left, th); } }
  }
  g.globalAlpha = 1;
}

export interface EditorLook { grid: boolean; kinds: boolean; selection: Rect | null; cursor: { x: number; y: number } | null; picked: number; dpr: number; outside: string }
export function drawEditor(g: CanvasRenderingContext2D, l: Level, sheet: Picture, over: Overview, view: View, w: number, h: number, look: EditorLook): void {
  const d = look.dpr, v = { ...view, zoom: view.zoom * d }, T = l.tileSize, z = v.zoom, cell = T * z, sx = (x: number) => Math.round((x * T - v.x) * z), sy = (y: number) => Math.round((y * T - v.y) * z);
  const L = sx(0), t = sy(0), W = sx(l.width) - L, H = sy(l.height) - t;
  g.globalAlpha = 1; g.fillStyle = look.outside; g.fillRect(0, 0, w, h); g.fillStyle = l.background; g.fillRect(L, t, W, H);
  if (cell <= 12 * d) { g.imageSmoothingEnabled = cell < 8; g.drawImage(over.canvas, L, t, W, H); }
  else tiles(g, l, sheet, v, w, h, TILE_LAYERS);
  const x0 = Math.max(0, Math.floor(v.x / T)), y0 = Math.max(0, Math.floor(v.y / T)), x1 = Math.min(l.width - 1, Math.floor((v.x + w / z) / T)), y1 = Math.min(l.height - 1, Math.floor((v.y + h / z) / T));
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (look.kinds) {
    g.font = `700 ${Math.round(cell * 0.5)}px system-ui, sans-serif`;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const [color, letter] = KIND_MARK[l.kinds[l.cells.main[y * l.width + x]] || 'none']; if (!color) continue;
      g.globalAlpha = 0.5; g.fillStyle = color; g.fillRect(sx(x), sy(y), sx(x + 1) - sx(x), sy(y + 1) - sy(y));
      if (cell >= 18 * d) { g.globalAlpha = 1; g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2 * d; g.strokeText(letter, sx(x) + cell / 2, sy(y) + cell / 2); g.fillText(letter, sx(x) + cell / 2, sy(y) + cell / 2); }
    }
    g.globalAlpha = 1;
  }
  if (look.grid && cell >= 9 * d) {
    // Dark and light together show on any picture.
    for (const [o, c] of [[0, 'rgba(0,0,0,.28)'], [d, 'rgba(255,255,255,.14)']] as const) { g.fillStyle = c; for (let x = Math.max(1, x0); x <= x1; x++) g.fillRect(sx(x) + o, t, d, H); for (let y = Math.max(1, y0); y <= y1; y++) g.fillRect(L, sy(y) + o, W, d); }
  }
  if (l.view.objects.visible) {
    g.globalAlpha = l.view.objects.opacity;
    l.objects.forEach((o, i) => {
      if (o.x < x0 || o.x > x1 || o.y < y0 || o.y > y1) return;
      const [color, letter] = OBJECT_MARK[o.type], x = sx(o.x), y = sy(o.y), p = Math.max(0, Math.round(cell * 0.06));
      g.fillStyle = '#fff'; g.fillRect(x + p, y + p, cell - p * 2, cell - p * 2); g.fillStyle = color; g.fillRect(x + p + d, y + p + d, cell - (p + d) * 2, cell - (p + d) * 2);
      if (cell >= 12 * d) { g.fillStyle = '#fff'; g.font = `800 ${Math.round(cell * 0.58)}px system-ui, sans-serif`; g.fillText(o.type === 'custom' ? (o.name[0] || '?').toUpperCase() : letter, x + cell / 2, y + cell / 2 + d); }
      if (i === look.picked) frame(g, x, y, sx(o.x + 1) - x, sy(o.y + 1) - y, d);
    });
    g.globalAlpha = 1;
  }
  g.strokeStyle = 'rgba(127,127,127,.9)'; g.lineWidth = d; g.strokeRect(L - d / 2, t - d / 2, W + d, H + d);
  if (look.selection) { const s = look.selection; frame(g, sx(s.x), sy(s.y), sx(s.x + s.w) - sx(s.x), sy(s.y + s.h) - sy(s.y), d); }
  if (look.cursor) { const c = look.cursor; g.lineWidth = d; g.strokeStyle = '#000'; g.strokeRect(sx(c.x) - d / 2, sy(c.y) - d / 2, sx(c.x + 1) - sx(c.x) + d, sy(c.y + 1) - sy(c.y) + d); g.strokeStyle = '#fff'; g.strokeRect(sx(c.x) + d / 2, sy(c.y) + d / 2, sx(c.x + 1) - sx(c.x) - d, sy(c.y + 1) - sy(c.y) - d); }
}
/** A black and white dashed frame, which shows on every colour. */
function frame(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, d: number): void {
  g.save(); g.lineWidth = 2 * d; g.strokeStyle = '#000'; g.strokeRect(x, y, w, h); g.setLineDash([6 * d, 6 * d]); g.strokeStyle = '#fff'; g.strokeRect(x, y, w, h); g.restore();
}

/** The small map, with the part in sight marked. w and h are the size of the main view in screen pixels. */
export function drawMinimap(c: HTMLCanvasElement, l: Level, over: Overview, v: View, w: number, h: number, dpr: number): void {
  const k = Math.min(132 / l.width, 88 / l.height, 4), cw = Math.max(1, Math.round(l.width * k * dpr)), ch = Math.max(1, Math.round(l.height * k * dpr)), g = c.getContext('2d'); if (!g) return;
  if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; c.style.width = cw / dpr + 'px'; c.style.height = ch / dpr + 'px'; }
  g.imageSmoothingEnabled = true; g.drawImage(over.canvas, 0, 0, cw, ch);
  const s = cw / (l.width * l.tileSize); g.lineWidth = dpr; const x = v.x * s, y = v.y * s, rw = (w / v.zoom) * s, rh = (h / v.zoom) * s;
  g.strokeStyle = '#000'; g.strokeRect(x, y, rw, rh); g.strokeStyle = '#fff'; g.strokeRect(x + dpr, y + dpr, rw - 2 * dpr, rh - 2 * dpr);
}
export const clampView = (v: View, l: Level, w: number, h: number): View => {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom)), keep = 48 / zoom, W = l.width * l.tileSize, H = l.height * l.tileSize;
  return { zoom, x: Math.max(keep - w / zoom, Math.min(W - keep, v.x)), y: Math.max(keep - h / zoom, Math.min(H - keep, v.y)) };
};
export function fitView(l: Level, w: number, h: number): View {
  const W = l.width * l.tileSize, H = l.height * l.tileSize, pad = 24, zoom = Math.max(MIN_ZOOM, Math.min(6, (w - pad) / W, (h - pad) / H));
  return { zoom, x: (W - w / zoom) / 2, y: (H - h / zoom) / 2 };
}
/** The whole height, starting at the left: the way a level is read. */
export function startView(l: Level, w: number, h: number): View {
  const zoom = Math.max(Math.min(1.5, 24 / l.tileSize), Math.min(4, (h - 32) / (l.height * l.tileSize))), H = l.height * l.tileSize;
  return { zoom, x: Math.min(-12 / zoom, (l.width * l.tileSize - w / zoom) / 2), y: h / zoom > H ? (H - h / zoom) / 2 : -12 / zoom };
}

/* ----- the play test ----- */
function eyes(g: CanvasRenderingContext2D, x: number, y: number, w: number, s: number, face: number): void {
  const e = face > 0 ? x + w - 7 * s : x + s; g.fillStyle = '#fff'; g.fillRect(e, y + 4 * s, 2 * s, 4 * s); g.fillRect(e + 4 * s, y + 4 * s, 2 * s, 4 * s);
  g.fillStyle = '#10152a'; const o = face > 0 ? s : 0; g.fillRect(e + o, y + 5 * s, s, 2 * s); g.fillRect(e + 4 * s + o, y + 5 * s, s, 2 * s);
}
export function drawPlay(g: CanvasRenderingContext2D, p: Play, sheet: Picture, w: number, h: number): void {
  const l = p.level, T = p.size, s = T / 16, zoom = Math.max(0.1, Math.min(h / (13 * T), w / (13 * T))), cam = camera(p, w / zoom, h / zoom), v: View = { x: Math.round(cam.x * zoom) / zoom, y: Math.round(cam.y * zoom) / zoom, zoom }, t = p.time;
  g.globalAlpha = 1; g.fillStyle = l.background; g.fillRect(0, 0, w, h);
  tiles(g, l, sheet, v, w, h, ['background', 'main'], p.taken);
  g.save(); g.scale(zoom, zoom); g.translate(-v.x, -v.y);
  const bare = (x: number, y: number) => { const i = y * l.width + x; return !l.cells.main[i] && !l.cells.background[i]; };      // no tile here, so the object needs a drawing
  for (const o of p.doors) if (bare(o.object.x, o.object.y)) { g.fillStyle = '#10152a'; g.fillRect(o.x + s, o.y - T / 2, T - 2 * s, T * 1.5); g.fillStyle = '#ffd84d'; g.fillRect(o.x + 3 * s, o.y - T / 2 + 2 * s, T - 6 * s, T * 1.5 - 2 * s); }
  for (const o of p.signs) if (bare(o.object.x, o.object.y)) { g.fillStyle = '#6b4423'; g.fillRect(o.x + 7 * s, o.y + T / 2, 2 * s, T / 2); g.fillStyle = '#dca468'; g.fillRect(o.x + 2 * s, o.y + 3 * s, T - 4 * s, T / 2 - s); }
  for (const c of p.coins) if (!c.gone) { g.fillStyle = '#ffd84d'; g.strokeStyle = '#8f5a10'; g.lineWidth = s; g.beginPath(); g.ellipse(c.x + T / 2, c.y + T / 2, T * 0.3, T * 0.36, 0, 0, 7); g.fill(); g.stroke(); }
  for (const e of p.foes) if (!e.gone) { const step = Math.floor(t * 6) % 2; g.fillStyle = '#10152a'; g.fillRect(e.x - s, e.y, e.w + 2 * s, e.h); g.fillStyle = '#b84bd6'; g.fillRect(e.x, e.y + s, e.w, e.h - 3 * s); g.fillStyle = '#10152a'; g.fillRect(e.x + (step ? 1 : 3) * s, e.y + e.h - 2 * s, 2 * s, 2 * s); eyes(g, e.x, e.y - s, e.w, s, e.speed > 0 ? 1 : -1); }
  if (p.state !== 'dead') {
    const b = p.player, walking = Math.abs(b.vx) > 10 * s && (b.ground || l.mode === 'topdown'), leg = walking ? Math.floor(t * 12) % 2 : -1;
    g.fillStyle = '#10152a'; g.fillRect(b.x - s, b.y - s, b.w + 2 * s, b.h - 2 * s); g.fillStyle = '#ff9f43'; g.fillRect(b.x, b.y, b.w, b.h - 4 * s); g.fillStyle = '#2f6fde'; g.fillRect(b.x, b.y + b.h - 6 * s, b.w, 3 * s);
    g.fillStyle = '#10152a'; g.fillRect(b.x + s, b.y + b.h - 3 * s, 3 * s, leg === 0 ? 2 * s : 3 * s); g.fillRect(b.x + b.w - 4 * s, b.y + b.h - 3 * s, 3 * s, leg === 1 ? 2 * s : 3 * s); eyes(g, b.x, b.y, b.w, s, b.face);
  }
  g.restore();
  tiles(g, l, sheet, v, w, h, ['foreground']);
}
