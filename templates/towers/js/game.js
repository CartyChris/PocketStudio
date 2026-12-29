// The rules without a picture. Positions are in squares; a monster is only a distance along the path.
import { GRID, PATH, START, SELL, TOWERS, FOES, WAVES, GROWTH, BONUS } from './config.js';

/* ----- the path ----- */
const legs = PATH.slice(1).map(([x, y], i) => { const [fx, fy] = PATH[i]; return { x: fx, y: fy, dx: Math.sign(x - fx), dy: Math.sign(y - fy), long: Math.abs(x - fx) + Math.abs(y - fy) }; });
export const PATH_LENGTH = legs.reduce((n, l) => n + l.long, 0);
/** The place this far along the path, in squares. */
export function along(d) { d = Math.max(0, d); for (const l of legs) { if (d <= l.long) return { x: l.x + l.dx * d, y: l.y + l.dy * d, dx: l.dx, dy: l.dy }; d -= l.long; } const [x, y] = PATH[PATH.length - 1]; return { x, y, dx: 0, dy: 1 }; }
const onPath = new Set(); for (let d = 0; d <= PATH_LENGTH; d++) { const p = along(d); onPath.add(p.x + ',' + p.y); }
export const isPath = (x, y) => onPath.has(x + ',' + y);

/* ----- the game ----- */
export const newGame = () => ({ gold: START.gold, lives: START.lives, wave: 0, phase: 'build', towers: [], foes: [], shots: [], queue: [], time: 0, kills: 0, nextId: 1, endless: false });
export const towerAt = (g, x, y) => g.towers.find((t) => t.x === x && t.y === y);
export const stats = (t) => TOWERS[t.kind].levels[t.level];
export const canBuild = (g, x, y) => x >= 0 && y >= 0 && x < GRID.w && y < GRID.h && !isPath(x, y) && !towerAt(g, x, y);
export function build(g, kind, x, y) { const price = TOWERS[kind].levels[0].price; if (!canBuild(g, x, y) || g.gold < price || g.phase === 'lost' || g.phase === 'won') return null; g.gold -= price; const t = { id: g.nextId++, kind, x, y, level: 0, wait: 0, spent: price, target: 0, held: 0 }; g.towers.push(t); return t; }
export const upgradePrice = (t) => TOWERS[t.kind].levels[t.level + 1]?.price ?? null;
export function upgrade(g, t) { const p = upgradePrice(t); if (p === null || g.gold < p) return false; g.gold -= p; t.spent += p; t.level++; return true; }
export const sellPrice = (t) => Math.floor(t.spent * SELL);
export function sell(g, t) { g.gold += sellPrice(t); g.towers.splice(g.towers.indexOf(t), 1); }
/** The groups of a wave. After the last one they come round again, stronger each time. */
export const waveList = (n) => WAVES[(n - 1) % WAVES.length];
export const strength = (n) => GROWTH(n) * (n > WAVES.length ? 1.12 ** (n - WAVES.length) : 1);

export function startWave(g) {
  if (g.phase !== 'build') return false;
  g.wave++; g.phase = 'wave'; let at = g.time + .3; g.queue = [];
  for (const [kind, count, gap, wait] of waveList(g.wave)) { at += wait; for (let i = 0; i < count; i++) { g.queue.push({ kind, at }); at += gap; } }
  return true;
}
/** Everything moves on by dt seconds. Returns what happened: { t: 'shoot' | 'boom' | 'kill' | 'leak' | 'clear' | 'won' | 'lost', x, y }. */
export function step(g, dt) {
  const ev = []; if (g.phase !== 'wave') return ev;
  g.time += dt;
  while (g.queue.length && g.queue[0].at <= g.time) { const { kind } = g.queue.shift(), hp = Math.round(FOES[kind].hp * strength(g.wave)); g.foes.push({ id: g.nextId++, kind, d: 0, hp, max: hp, slow: 0, x: PATH[0][0], y: PATH[0][1] }); }
  // Monsters walk, menders heal the others around them.
  for (const f of g.foes) { const k = FOES[f.kind]; f.d += k.speed * (1 - f.slow) * dt; f.slow = 0; Object.assign(f, along(f.d)); if (k.heals) for (const o of g.foes) if (o !== f && near(o, f, 1.3)) o.hp = Math.min(o.max, o.hp + k.heals * dt); }
  for (const f of g.foes) if (f.d >= PATH_LENGTH) { g.lives -= FOES[f.kind].cost || 1; f.hp = 0; f.gone = true; ev.push({ t: 'leak', x: f.x, y: f.y }); }
  g.foes = g.foes.filter((f) => !f.gone);
  if (g.lives <= 0) { g.lives = 0; g.phase = 'lost'; ev.push({ t: 'lost' }); return ev; }
  const hit = (f, n, soft) => { f.hp -= Math.max(1, n - (soft ? 0 : FOES[f.kind].armour || 0)); };
  // Towers aim at the monster that has come furthest.
  for (const t of g.towers) {
    const s = stats(t), seen = g.foes.filter((f) => f.hp > 0 && near(f, t, s.range)); t.wait = Math.max(0, t.wait - dt);
    if (t.kind === 'frost') {
      for (const f of seen) f.slow = Math.max(f.slow, s.slow * (f.kind === 'giant' ? .6 : 1));
      if (seen.length && !t.wait) { t.wait = s.every; for (const f of seen) hit(f, s.damage, true); ev.push({ t: 'chill', x: t.x, y: t.y }); }
      continue;
    }
    const f = t.kind === 'lens' && seen.find((o) => o.id === t.target) || seen.reduce((a, b) => (!a || b.d > a.d ? b : a), null);
    if (!f) { t.target = 0; t.held = 0; continue; }
    if (t.target !== f.id) { t.target = f.id; t.held = 0; } t.held += dt; t.look = Math.atan2(f.y - t.y, f.x - t.x);
    if (t.kind === 'lens') { f.hp -= s.damage * Math.min(s.heat, .6 + t.held * 1.2) * dt; continue; }   // the beam ignores armour
    if (t.wait) continue; t.wait = s.every;
    if (t.kind === 'sling') { g.shots.push({ kind: 'stone', x: t.x, y: t.y, to: f.id, damage: s.damage, tx: f.x, ty: f.y }); ev.push({ t: 'shoot', x: t.x, y: t.y }); }
    // The shell needs .7 seconds, so it is sent to where the monster will be by then.
    else { const p = along(f.d + FOES[f.kind].speed * (1 - f.slow) * .7); g.shots.push({ kind: 'shell', x: t.x, y: t.y, fx: t.x, fy: t.y, tx: p.x, ty: p.y, left: .7, damage: s.damage, blast: s.blast }); ev.push({ t: 'lob', x: t.x, y: t.y }); }
  }
  for (const s of g.shots) {
    if (s.kind === 'shell') { s.left -= dt; const k = 1 - Math.max(0, s.left) / .7; s.x = s.fx + (s.tx - s.fx) * k; s.y = s.fy + (s.ty - s.fy) * k; if (s.left <= 0) { s.done = true; ev.push({ t: 'boom', x: s.tx, y: s.ty, r: s.blast }); for (const f of g.foes) if (near(f, s, s.blast)) hit(f, s.damage); } continue; }
    const f = g.foes.find((o) => o.id === s.to && o.hp > 0); if (f) { s.tx = f.x; s.ty = f.y; }
    const dx = s.tx - s.x, dy = s.ty - s.y, far = Math.hypot(dx, dy), go = 11 * dt;
    if (far <= go) { s.done = true; if (f) hit(f, s.damage); } else { s.x += (dx / far) * go; s.y += (dy / far) * go; }
  }
  g.shots = g.shots.filter((s) => !s.done);
  g.foes = g.foes.filter((f) => { if (f.hp > 0) return true; g.gold += FOES[f.kind].gold; g.kills++; ev.push({ t: 'kill', x: f.x, y: f.y, kind: f.kind }); return false; });
  if (!g.queue.length && !g.foes.length) { g.shots = []; g.gold += BONUS(g.wave); if (g.wave === WAVES.length && !g.endless) { g.phase = 'won'; ev.push({ t: 'won' }); } else { g.phase = 'build'; ev.push({ t: 'clear' }); } }
  return ev;
}
const near = (a, b, r) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= r * r;
