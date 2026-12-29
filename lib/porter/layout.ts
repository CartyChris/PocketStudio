// Sizes and places for the exported player: the picture on the stage, and the touch buttons on their area. Pure maths.
export type Shape = 'real' | 'square' | 'fill';
export interface Fit { /** Size on the page, in CSS pixels. */ w: number; h: number; /** Size of the canvas itself, in device pixels. */ pw: number; ph: number }

/** Shape of the picture on the original screen, for cores that do not say. */
const SCREEN: Record<string, number> = { gba: 3 / 2, gb: 10 / 9, segaGG: 10 / 9, lynx: 160 / 102 };
/** "real" is the shape the console's own screen showed: a television's pixels were not square, a handheld's are. */
export const ratio = (shape: Shape, w: number, h: number, core: number, system: string, box: number): number => (shape === 'fill' ? box : shape === 'square' ? w / h : SCREEN[system] || (core > 0.2 && core < 5 ? core : w / h));

/** Largest picture that fits the box. With whole, each game line takes the same whole number of screen dots. */
export function fitPicture(o: { bw: number; bh: number; w: number; h: number; ratio: number; whole: boolean; dpr: number }): Fit {
  const { bw, bh, w, h, whole, dpr } = o; let ph = Math.min(bh, bw / o.ratio) * dpr;
  if (whole) { const k = Math.floor(ph / h + 0.001); if (k >= 1) ph = k * h; }
  const square = Math.abs(o.ratio - w / h) < 0.001; let pw = ph * o.ratio; if (whole && square && ph % h === 0) pw = (ph / h) * w;
  pw = Math.max(1, Math.floor(pw + 0.001)); ph = Math.max(1, Math.floor(ph + 0.001));
  return { w: pw / dpr, h: ph / dpr, pw, ph };
}

/* ---------- touch ---------- */
export interface Box { left: number; top: number; width: number; height: number }
/** How far a part may go when dragged by (dx, dy) from its normal place, so that all of it stays inside the area. */
export function clampMove(part: Box, area: Box, dx: number, dy: number): [number, number] {
  const keep = (v: number, p: number, size: number, a: number, room: number) => (size >= room ? 0 : Math.max(a - p, Math.min(a + room - size - p, v)));
  return [keep(dx, part.left, part.width, area.left, area.width), keep(dy, part.top, part.height, area.top, area.height)];
}
/** Moves are kept as shares of the area, one set for each way of holding the phone, so they survive another screen size. */
export type Moves = Record<string, [number, number]>;
export interface Touch { size: number; opacity: number; lefty: boolean; buzz: boolean; upright: Moves; sideways: Moves }
export const defaultTouch = (): Touch => ({ size: 100, opacity: 100, lefty: false, buzz: true, upright: {}, sideways: {} });
export function readTouch(v: unknown): Touch {
  const out = defaultTouch(); if (!v || typeof v !== 'object') return out; const o = v as Record<string, unknown>;
  const num = (x: unknown, lo: number, hi: number, or: number) => (typeof x === 'number' && isFinite(x) ? Math.max(lo, Math.min(hi, x)) : or);
  out.size = num(o.size, 70, 130, 100); out.opacity = num(o.opacity, 20, 100, 100); out.lefty = o.lefty === true; out.buzz = o.buzz !== false;
  for (const k of ['upright', 'sideways'] as const) if (o[k] && typeof o[k] === 'object') for (const [id, m] of Object.entries(o[k] as Record<string, unknown>)) if (Array.isArray(m) && m.length === 2 && /^\w{1,8}$/.test(id)) out[k][id] = [num(m[0], -1, 1, 0), num(m[1], -1, 1, 0)];
  return out;
}

const DIRS = [['right'], ['right', 'down'], ['down'], ['down', 'left'], ['left'], ['left', 'up'], ['up'], ['up', 'right']];
/** Directions under a thumb (dx, dy) from the middle of a pad of this size: eight equal slices, nothing in the very middle. */
export const dirsAt = (dx: number, dy: number, size: number): string[] => (Math.hypot(dx, dy) < size * 0.11 ? [] : DIRS[Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) & 7]);
/** Buttons under a finger, with a margin, so a thumb between two presses both. */
export const hits = (x: number, y: number, boxes: { id: string; box: Box }[], margin = 9): string[] => boxes.filter(({ box: r }) => x > r.left - margin && x < r.left + r.width + margin && y > r.top - margin && y < r.top + r.height + margin).map((b) => b.id);
