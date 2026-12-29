// Builds one floor: rooms, corridors between them, and a check that everything can be reached.
import { MAP } from './config.js';
import { between, random } from './random.js';

export const WALL = 0, FLOOR = 1;
export const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]];
export const at = (map, x, y) => (x < 0 || y < 0 || x >= map.w || y >= map.h ? WALL : map.cells[y * map.w + x]);

export function makeMap(s) {
  const { w, h } = MAP, map = { w, h, cells: new Array(w * h).fill(WALL), rooms: [] };
  const dig = (x, y) => { if (x > 0 && y > 0 && x < w - 1 && y < h - 1) map.cells[y * w + x] = FLOOR; };
  // 1. Rooms that do not touch each other.
  for (let tries = 0; tries < 200 && map.rooms.length < MAP.rooms; tries++) {
    const rw = between(s, MAP.roomMin, MAP.roomMax), rh = between(s, MAP.roomMin, MAP.roomMax - 2);
    const r = { x: between(s, 1, w - rw - 1), y: between(s, 1, h - rh - 1), w: rw, h: rh };
    if (map.rooms.some((o) => r.x <= o.x + o.w && o.x <= r.x + r.w && r.y <= o.y + o.h && o.y <= r.y + r.h)) continue;
    map.rooms.push(r);
    for (let y = r.y; y < r.y + rh; y++) for (let x = r.x; x < r.x + rw; x++) dig(x, y);
    // A pillar or two gives you something to hide behind.
    if (rw >= 6 && rh >= 5) map.cells[(r.y + 2) * w + r.x + between(s, 2, rw - 3)] = WALL;
  }
  // 2. Every room gets a corridor to the nearest room that is already connected, and a few more for loops.
  const mid = (r) => [r.x + (r.w >> 1), r.y + (r.h >> 1)];
  const gap = (a, b) => Math.abs(mid(a)[0] - mid(b)[0]) + Math.abs(mid(a)[1] - mid(b)[1]);
  const corridor = (a, b) => {
    let [x, y] = mid(a); const [tx, ty] = mid(b), across = random(s) < 0.5;
    dig(x, y);
    for (const horizontal of [across, !across]) {
      while (horizontal ? x !== tx : y !== ty) { if (horizontal) x += Math.sign(tx - x); else y += Math.sign(ty - y); dig(x, y); }
    }
  };
  const rooms = map.rooms;
  for (let i = 1; i < rooms.length; i++) corridor(rooms[i], rooms.slice(0, i).sort((a, b) => gap(a, rooms[i]) - gap(b, rooms[i]))[0]);
  for (let i = 0; i < 3; i++) { const a = rooms[between(s, 0, rooms.length - 1)], b = rooms[between(s, 0, rooms.length - 1)]; if (a !== b) corridor(a, b); }
  // 3. You start in the first room; the way down is as far away as possible.
  const [sx, sy] = mid(rooms[0]);
  map.start = { x: sx, y: sy };
  const far = distances(map, sx, sy);
  let best = 0;
  // Ground that no path reaches is filled in again, so nothing can ever be placed out of reach.
  for (let i = 0; i < far.length; i++) { if (map.cells[i] === FLOOR && far[i] < 0) map.cells[i] = WALL; if (far[i] > far[best]) best = i; }
  map.stairs = { x: best % w, y: Math.floor(best / w) };
  return map;
}

/** Steps from one place to every other (-1: no way there). The heart of "chase the player" and "walk to where I tapped". */
export function distances(map, x, y, blocked = () => false) {
  const d = new Array(map.w * map.h).fill(-1), queue = [[x, y]];
  d[y * map.w + x] = 0;
  for (let i = 0; i < queue.length; i++) {
    const [cx, cy] = queue[i], n = d[cy * map.w + cx] + 1;
    for (const [dx, dy] of SIDES) {
      const nx = cx + dx, ny = cy + dy, k = ny * map.w + nx;
      if (at(map, nx, ny) === FLOOR && d[k] < 0 && !blocked(nx, ny)) { d[k] = n; queue.push([nx, ny]); }
    }
  }
  return d;
}

/** Whether a straight line between two places is free of walls. */
export function clearLine(map, x0, y0, x1, y1) {
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = Math.sign(x1 - x0), sy = Math.sign(y1 - y0);
  let err = dx - dy, x = x0, y = y0;
  while (x !== x1 || y !== y1) {
    if ((x !== x0 || y !== y0) && at(map, x, y) === WALL) return false;
    const e = 2 * err;
    if (e > -dy) { err -= dy; x += sx; }
    if (e < dx) { err += dx; y += sy; }
  }
  return true;
}

/** The set of cells (as y * w + x) that can be seen from a place. Walls beside visible ground are seen too. */
export function fieldOfView(map, x, y, reach) {
  const seen = new Set();
  for (let cy = y - reach; cy <= y + reach; cy++) for (let cx = x - reach; cx <= x + reach; cx++) {
    if ((cx - x) ** 2 + (cy - y) ** 2 > reach * reach + 1 || at(map, cx, cy) === WALL) continue;
    // Checked from both ends, so if you can see it, it can see you.
    if (clearLine(map, x, y, cx, cy) || clearLine(map, cx, cy, x, y)) seen.add(cy * map.w + cx);
  }
  for (const k of [...seen]) {
    const cx = k % map.w, cy = Math.floor(k / map.w);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (at(map, cx + dx, cy + dy) === WALL && cx + dx >= 0 && cy + dy >= 0 && cx + dx < map.w && cy + dy < map.h) seen.add((cy + dy) * map.w + cx + dx);
  }
  return seen;
}
