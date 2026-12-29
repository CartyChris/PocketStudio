// Turns the list of parts from config.js into road pieces: each has a bend and a height at its near and far end.
import { SEGMENT } from './config.js';

const ease = (t) => (1 - Math.cos(t * Math.PI)) / 2;   // slow at both ends, so hills and bends begin softly

export function buildTrack(road) {
  const pieces = []; let y = 0;
  road.forEach(([count, bend, climb], part) => {
    const from = y, to = part === road.length - 1 ? 0 : y + climb * 100, soft = Math.min(25, count / 3);
    for (let i = 0; i < count; i++) {
      const strength = Math.min(1, ease(Math.min(1, i / soft)), ease(Math.min(1, (count - i) / soft)));
      const next = from + (to - from) * ease((i + 1) / count);
      pieces.push({ index: pieces.length, bend: bend * strength, y0: y, y1: next });
      y = next;
    }
  });
  return { pieces, length: pieces.length * SEGMENT };
}
export const pieceAt = (track, z) => track.pieces[Math.floor(wrap(z, track.length) / SEGMENT) % track.pieces.length];
export const wrap = (z, length) => ((z % length) + length) % length;
/** How far b is in front of a on a closed track; negative when it is behind. */
export function ahead(a, b, length) { const d = wrap(b - a, length); return d > length / 2 ? d - length : d; }
