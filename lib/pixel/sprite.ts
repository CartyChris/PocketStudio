/* Pixel Studio engine: sprites as packed RGBA (0xRRGGBBAA, 0 = transparent), drawing helpers and a real PNG
   encoder (fflate's zlib). Pure and DOM-free so it can be unit-tested. */
import { zlibSync } from 'fflate';

export interface Sprite { w: number; h: number; px: Uint32Array }

export const PALETTES: Record<string, { name: string; colors: string[] }> = {
  pico8: { name: 'PICO-8', colors: ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8', '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'] },
  gameboy: { name: 'Game Boy', colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'] },
  nes: { name: 'NES', colors: ['#000000', '#fcfcfc', '#bcbcbc', '#7c7c7c', '#a80020', '#f83800', '#e45c10', '#fca044', '#f8b800', '#b8f818', '#00b800', '#00a844', '#008888', '#00e8d8', '#0078f8', '#3cbcfc', '#6844fc', '#9878f8', '#d800cc', '#f878f8', '#f85898', '#ac7c00', '#503000', '#fce0a8'] }
};

export const blank = (w: number, h: number): Sprite => ({ w, h, px: new Uint32Array(w * h) });
export const clone = (s: Sprite): Sprite => ({ w: s.w, h: s.h, px: s.px.slice() });
export const inside = (s: Sprite, x: number, y: number) => x >= 0 && y >= 0 && x < s.w && y < s.h;
export const getPx = (s: Sprite, x: number, y: number) => (inside(s, x, y) ? s.px[y * s.w + x] : 0);
export function setPx(s: Sprite, x: number, y: number, c: number): void { if (inside(s, x, y)) s.px[y * s.w + x] = c >>> 0; }

/** '#rrggbb' -> 0xRRGGBBFF; 0 stays transparent. */
export const hexToRgba = (hex: string) => ((parseInt(hex.slice(1, 7), 16) << 8) | 0xff) >>> 0;
export const rgbaToCss = (c: number) => c === 0 ? 'transparent' : 'rgba(' + (c >>> 24) + ',' + ((c >>> 16) & 255) + ',' + ((c >>> 8) & 255) + ',' + ((c & 255) / 255) + ')';
export const rgbaToHex = (c: number) => '#' + ((c >>> 8) & 0xffffff).toString(16).padStart(6, '0');

/** Every point of a Bresenham line from (x0,y0) to (x1,y1), inclusive, with no gaps. */
export function linePoints(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const pts: [number, number][] = [];
  let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
  for (;;) {
    pts.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return pts;
}

/** Paints a point, plus its mirror across the vertical centre line when mirror is on. */
export function plot(s: Sprite, x: number, y: number, c: number, mirror = false): void {
  setPx(s, x, y, c);
  if (mirror) setPx(s, s.w - 1 - x, y, c);
}

/** 4-way flood fill. Returns the number of pixels changed (0 when the colour is already there). */
export function floodFill(s: Sprite, x: number, y: number, c: number): number {
  if (!inside(s, x, y)) return 0;
  const target = s.px[y * s.w + x];
  c >>>= 0;
  if (target === c) return 0;
  const stack = [y * s.w + x];
  let n = 0;
  while (stack.length) {
    const i = stack.pop()!;
    if (s.px[i] !== target) continue;
    s.px[i] = c; n++;
    const px = i % s.w, py = (i - px) / s.w;
    if (px > 0) stack.push(i - 1);
    if (px < s.w - 1) stack.push(i + 1);
    if (py > 0) stack.push(i - s.w);
    if (py < s.h - 1) stack.push(i + s.w);
  }
  return n;
}

/** Frames side by side, left to right: frame k sits at x = k * w. */
export function sheet(frames: Sprite[]): Sprite {
  const w = frames[0].w, h = frames[0].h, out = blank(w * frames.length, h);
  frames.forEach((f, k) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.px[y * out.w + k * w + x] = f.px[y * w + x]; });
  return out;
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(bytes: Uint8Array): number { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** A real PNG (RGBA, 8-bit, filter 0 per row), optionally scaled up by an integer factor. */
export function encodePng(s: Sprite, scale = 1): Uint8Array {
  scale = Math.max(1, Math.floor(scale));
  const W = s.w * scale, H = s.h * scale;
  const raw = new Uint8Array((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    const row = y * (W * 4 + 1); raw[row] = 0;
    for (let x = 0; x < W; x++) {
      const c = s.px[Math.floor(y / scale) * s.w + Math.floor(x / scale)], o = row + 1 + x * 4;
      raw[o] = c >>> 24; raw[o + 1] = (c >>> 16) & 255; raw[o + 2] = (c >>> 8) & 255; raw[o + 3] = c & 255;
    }
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13), iv = new DataView(ihdr.buffer);
  iv.setUint32(0, W); iv.setUint32(4, H); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlibSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Undo/redo of whole frame sets, capped. */
export class History<T> {
  private past: T[] = []; private future: T[] = [];
  constructor(private cap = 60) {}
  push(state: T) { this.past.push(state); if (this.past.length > this.cap) this.past.shift(); this.future = []; }
  undo(current: T): T | null { const s = this.past.pop(); if (s === undefined) return null; this.future.push(current); return s; }
  redo(current: T): T | null { const s = this.future.pop(); if (s === undefined) return null; this.past.push(current); return s; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
}
