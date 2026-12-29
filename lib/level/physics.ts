/* The game Level Studio plays inside the editor. Pure and exact: the same buttons always give the same game.
   templates/leveled/levels/level-kit.js holds the same rules in plain JavaScript for finished games; tests/unit/level.test.mjs
   plays both side by side with random buttons, so change both together. */
import { KINDS, type Level, type LevelObject } from './model';

/** Speeds in pixels a second for 16-pixel tiles; other tile sizes scale. A jump clears 2 tiles up and about 3 across. */
export const FEEL = { run: 118, accel: 900, friction: 1100, air: 0.75, jump: 340, cut: 0.45, gravity: 1500, fall: 420, coyote: 0.1, buffer: 0.12, climb: 72, swim: 250, sink: 80, walk: 86, bounce: 230, enemy: 28 };
export type Feel = typeof FEEL;
export interface Buttons { left: boolean; right: boolean; up: boolean; down: boolean; jump: boolean }
export interface Box { x: number; y: number; w: number; h: number }
export interface Player extends Box { vx: number; vy: number; face: number; ground: boolean; climbing: boolean; swimming: boolean; coyote: number; buffer: number; jumping: boolean; held: boolean; drop: number }
export interface Foe extends Box { speed: number; vertical: boolean; walks: boolean; gone: boolean }
export interface Thing extends Box { object: LevelObject; gone: boolean }
export interface Play {
  level: Level; feel: Feel; size: number; w: number; h: number; /** Tile kinds of the main layer; a collected coin becomes 0. */ kind: Uint8Array; /** Cells of collected coins. */ taken: Set<number>;
  player: Player; start: { x: number; y: number }; foes: Foe[]; coins: Thing[]; doors: Thing[]; signs: Thing[];
  state: 'playing' | 'dead' | 'won'; wait: number; time: number; got: number; total: number; falls: number; sign: string; exit: string;
}

const SOLID = KINDS.indexOf('solid'), ONEWAY = KINDS.indexOf('oneway'), HAZARD = KINDS.indexOf('hazard'), LADDER = KINDS.indexOf('ladder'), WATER = KINDS.indexOf('water'), COIN = KINDS.indexOf('coin');

/** Sides are walls, the sky is open and there is nothing under the map. In a top-down level every edge is a wall. */
export function kindAt(p: Play, tx: number, ty: number): number {
  if (tx < 0 || tx >= p.w) return SOLID;
  if (ty < 0 || ty >= p.h) return p.level.mode === 'topdown' ? SOLID : 0;
  return p.kind[ty * p.w + tx];
}
const kindUnder = (p: Play, x: number, y: number): number => kindAt(p, Math.floor(x / p.size), Math.floor(y / p.size));
export function hitsSolid(p: Play, b: Box): boolean {
  const x1 = Math.floor((b.x + b.w - 0.001) / p.size), y1 = Math.floor((b.y + b.h - 0.001) / p.size);
  for (let ty = Math.floor(b.y / p.size); ty <= y1; ty++) for (let tx = Math.floor(b.x / p.size); tx <= x1; tx++) if (kindAt(p, tx, ty) === SOLID) return true;
  return false;
}
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Moves in steps shorter than a tile, so no speed can pass through a wall. Returns whether something was hit. */
export function moveX(p: Play, b: Box, d: number): boolean {
  const T = p.size, n = Math.max(1, Math.ceil(Math.abs(d) / Math.min(4, T / 2)));
  for (let i = 0; i < n; i++) {
    b.x += d / n;
    if (hitsSolid(p, b)) { b.x = d > 0 ? Math.floor((b.x + b.w - 0.001) / T) * T - b.w : (Math.floor(b.x / T) + 1) * T; return true; }
  }
  return false;
}
/** `floors` says whether one-way platforms and the tops of ladders hold the body up. */
export function moveY(p: Play, b: Box, d: number, floors: boolean): boolean {
  const T = p.size, n = Math.max(1, Math.ceil(Math.abs(d) / Math.min(4, T / 2)));
  for (let i = 0; i < n; i++) {
    const feet = b.y + b.h; b.y += d / n;
    if (hitsSolid(p, b)) { b.y = d > 0 ? Math.floor((b.y + b.h - 0.001) / T) * T - b.h : (Math.floor(b.y / T) + 1) * T; return true; }
    if (d > 0 && floors) {
      const row = Math.floor((b.y + b.h - 0.001) / T), x1 = Math.floor((b.x + b.w - 0.001) / T);
      if (feet <= row * T + 0.001) for (let tx = Math.floor(b.x / T); tx <= x1; tx++) {
        const k = kindAt(p, tx, row);
        if (k === ONEWAY || (k === LADDER && kindAt(p, tx, row - 1) !== LADDER)) { b.y = row * T - b.h; return true; }
      }
    }
  }
  return false;
}

const boxFor = (o: LevelObject, T: number): Box => ({ x: o.x * T, y: o.y * T, w: T, h: T });
/** The player start, or the first free tile with something to stand on. */
export function startTile(l: Level): { x: number; y: number } {
  const s = l.objects.find((o) => o.type === 'start'); if (s) return { x: s.x, y: s.y };
  const kind = (x: number, y: number) => l.kinds[l.cells.main[y * l.width + x]] || 'none';
  for (let x = 0; x < l.width; x++) for (let y = l.height - 1; y > 0; y--) if (kind(x, y) === 'solid' && kind(x, y - 1) === 'none') return { x, y: y - 1 };
  return { x: 0, y: 0 };
}
export function newPlay(level: Level, feel: Feel = FEEL): Play {
  const T = level.tileSize, s = T / 16, kind = new Uint8Array(level.width * level.height), st = startTile(level);
  for (let i = 0; i < kind.length; i++) kind[i] = Math.max(0, KINDS.indexOf(level.kinds[level.cells.main[i]] || 'none'));
  const things = (t: string): Thing[] => level.objects.filter((o) => o.type === t).map((o) => ({ ...boxFor(o, T), object: o, gone: false }));
  const start = { x: st.x * T + 3 * s, y: st.y * T + 2 * s }, coins = things('coin');
  const p: Play = {
    level, feel, size: T, w: level.width, h: level.height, kind, taken: new Set(), start, foes: [], coins, doors: things('door'), signs: things('sign'),
    player: { x: start.x, y: start.y, w: 10 * s, h: 14 * s, vx: 0, vy: 0, face: 1, ground: false, climbing: false, swimming: false, coyote: 0, buffer: 0, jumping: false, held: true, drop: 0 },
    state: 'playing', wait: 0, time: 0, got: 0, total: coins.length, falls: 0, sign: '', exit: ''
  };
  for (const k of kind) if (k === COIN) p.total++;
  p.foes = level.objects.filter((o) => o.type === 'enemy').map((o) => {
    const speed = typeof o.props.speed === 'number' ? Math.max(0, Math.min(20, o.props.speed)) * T : feel.enemy * s, below = kindAt(p, o.x, o.y + 1);
    return { x: o.x * T + 2 * s, y: o.y * T + 4 * s, w: 12 * s, h: 12 * s, speed: -speed, vertical: o.props.vertical === true, walks: level.mode === 'platformer' && (below === SOLID || below === ONEWAY), gone: false };
  });
  return p;
}
const approach = (v: number, to: number, by: number): number => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));

function moveSide(p: Play, k: Buttons, dt: number): void {
  const b = p.player, f = p.feel, s = p.size / 16;
  // Jump: a press just before landing counts (buffer), and so does one just after walking off an edge (coyote time).
  if (k.jump && !b.held) b.buffer = f.buffer; else b.buffer = Math.max(0, b.buffer - dt);
  b.held = k.jump; b.drop = Math.max(0, b.drop - dt);
  const cx = b.x + b.w / 2, feet = kindUnder(p, cx, b.y + b.h - 1), under = kindUnder(p, cx, b.y + b.h + 1);
  const onLadder = feet === LADDER || kindUnder(p, cx, b.y + b.h / 2) === LADDER;
  b.swimming = kindUnder(p, cx, b.y + b.h / 2) === WATER;
  if (b.climbing) { if (!onLadder && !(k.down && under === LADDER)) b.climbing = false; }
  else if ((k.up && onLadder && !b.jumping) || (k.down && (onLadder || under === LADDER))) { b.climbing = true; b.jumping = false; }
  const want = (k.right ? 1 : 0) - (k.left ? 1 : 0), top = f.run * s * (b.climbing ? 0.5 : b.swimming ? 0.7 : 1);
  if (want) b.face = want;
  b.vx = approach(b.vx, want * top, (want ? f.accel : f.friction) * s * (b.ground || b.climbing ? 1 : f.air) * dt);
  b.coyote = b.ground || b.climbing ? f.coyote : Math.max(0, b.coyote - dt);
  if (b.buffer > 0 && b.ground && k.down && under === ONEWAY) { b.drop = 0.2; b.buffer = 0; b.coyote = 0; b.ground = false; }
  else if (b.buffer > 0 && b.swimming) { b.vy = -f.swim * s; b.buffer = 0; b.jumping = false; b.climbing = false; }
  else if (b.buffer > 0 && b.coyote > 0) { b.vy = -f.jump * s; b.jumping = true; b.climbing = false; b.buffer = 0; b.coyote = 0; b.ground = false; }
  if (!k.jump && b.jumping && b.vy < 0) { b.vy *= f.cut; b.jumping = false; }      // letting go early makes a lower jump
  if (b.climbing) b.vy = ((k.down ? 1 : 0) - (k.up ? 1 : 0)) * f.climb * s;
  else if (b.swimming) b.vy = Math.min(f.sink * s, b.vy + f.gravity * s * 0.35 * dt);
  else b.vy = Math.min(f.fall * s, b.vy + f.gravity * s * dt);
  if (moveX(p, b, b.vx * dt)) b.vx = 0;
  const down = b.vy > 0, hit = moveY(p, b, b.vy * dt, !b.climbing && b.drop <= 0);
  if (hit) { b.vy = 0; if (down) { b.jumping = false; b.climbing = false; } }
  b.ground = hit && down;
}
function moveTop(p: Play, k: Buttons, dt: number): void {
  const b = p.player, f = p.feel, s = p.size / 16;
  b.swimming = kindUnder(p, b.x + b.w / 2, b.y + b.h / 2) === WATER;
  let dx = (k.right ? 1 : 0) - (k.left ? 1 : 0), dy = (k.down ? 1 : 0) - (k.up ? 1 : 0);
  if (dx) b.face = dx;
  if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }
  const top = f.walk * s * (b.swimming ? 0.5 : 1);
  b.vx = approach(b.vx, dx * top, f.friction * s * dt); b.vy = approach(b.vy, dy * top, f.friction * s * dt);
  if (moveX(p, b, b.vx * dt)) b.vx = 0;
  if (moveY(p, b, b.vy * dt, false)) b.vy = 0;
}

/** One step of the game. Returns what happened, for sounds: jump, coin, stomp, hurt, back, door. */
export function stepPlay(p: Play, k: Buttons, dt: number): string[] {
  const out: string[] = [], b = p.player, T = p.size, s = T / 16;
  if (p.state === 'won') return out;
  if (p.state === 'dead') {
    p.wait -= dt;
    if (p.wait <= 0) { Object.assign(b, { x: p.start.x, y: p.start.y, vx: 0, vy: 0, ground: false, climbing: false, swimming: false, coyote: 0, buffer: 0, jumping: false, held: true, drop: 0 }); p.state = 'playing'; out.push('back'); }
    return out;
  }
  p.time += dt;
  const flying = b.jumping, falling = b.vy;
  if (p.level.mode === 'topdown') moveTop(p, k, dt); else moveSide(p, k, dt);
  if (b.jumping && !flying) out.push('jump');
  // Tiles the body touches. Things that hurt use a smaller box, so a near miss is a miss.
  let hurt = p.level.mode === 'platformer' && b.y > p.h * T + T;
  for (let ty = Math.floor(b.y / T); ty <= Math.floor((b.y + b.h - 0.001) / T); ty++) for (let tx = Math.floor(b.x / T); tx <= Math.floor((b.x + b.w - 0.001) / T); tx++) {
    const kind = kindAt(p, tx, ty);
    if (kind === COIN) { p.kind[ty * p.w + tx] = 0; p.taken.add(ty * p.w + tx); p.got++; out.push('coin'); }
    if (kind === HAZARD && overlap({ x: b.x + 2 * s, y: b.y + 3 * s, w: b.w - 4 * s, h: b.h - 4 * s }, { x: tx * T + s, y: ty * T + 3 * s, w: T - 2 * s, h: T - 5 * s })) hurt = true;
  }
  for (const c of p.coins) if (!c.gone && overlap(b, c)) { c.gone = true; p.got++; out.push('coin'); }
  for (const e of p.foes) {
    if (e.gone) continue;
    if (e.vertical) { if (moveY(p, e, e.speed * dt, false)) e.speed = -e.speed; if (e.y < 0) { e.y = 0; e.speed = Math.abs(e.speed); } if (e.y + e.h > p.h * T) { e.y = p.h * T - e.h; e.speed = -Math.abs(e.speed); } }
    else {
      const edge = e.speed < 0 ? e.x + e.speed * dt : e.x + e.w + e.speed * dt, floor = kindUnder(p, edge, e.y + e.h + 2);
      if ((e.walks && floor !== SOLID && floor !== ONEWAY) || moveX(p, e, e.speed * dt)) e.speed = -e.speed;
    }
    if (overlap(b, e)) {
      if (p.level.mode === 'platformer' && falling > 0 && b.y + b.h - e.y < 9 * s) { e.gone = true; b.vy = -p.feel.bounce * s; b.jumping = false; b.ground = false; out.push('stomp'); }
      else hurt = true;
    }
  }
  p.sign = '';
  for (const g of p.signs) if (overlap(b, g)) p.sign = String(g.object.props.text ?? '');
  if (hurt) { p.state = 'dead'; p.wait = 0.7; p.falls++; p.sign = ''; out.push('hurt'); return out; }
  for (const d of p.doors) if (overlap(b, { x: d.x + T / 4, y: d.y, w: T / 2, h: d.h })) {
    const need = (typeof d.object.props.coins === 'number' ? d.object.props.coins : 0) - p.got;
    if (need > 0) p.sign = need + (need === 1 ? ' more coin opens this door' : ' more coins open this door');
    else { p.state = 'won'; p.exit = String(d.object.props.to ?? ''); out.push('door'); return out; }
  }
  return out;
}
/** Where the view starts so the player is in the middle, kept inside the map. A map smaller than the view is centred. */
export function camera(p: Play, vw: number, vh: number): { x: number; y: number } {
  const W = p.w * p.size, H = p.h * p.size, b = p.player, at = (c: number, v: number, m: number) => (m <= v ? (m - v) / 2 : Math.max(0, Math.min(m - v, c - v / 2)));
  return { x: at(b.x + b.w / 2, vw, W), y: at(b.y + b.h / 2, vh, H) };
}
