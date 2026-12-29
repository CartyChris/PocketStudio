// The rules, without a screen: newGame() makes a game, act() plays one turn and returns what happened.
// The game is plain data, so saving it is JSON.stringify(game).
import { FLOORS, SIGHT, HERO, MONSTERS, ITEMS, HEAL, BOMB_DAMAGE, BOMB_REACH, FOES_PER_FLOOR, EXTRA_HP, EXTRA_ATTACK, UPGRADES_PER_FLOOR } from './config.js';
import { hash, random, between, pick } from './random.js';
import { makeMap, distances, fieldOfView, clearLine, at, FLOOR, WALL, SIDES } from './map.js';
import { brains, wakeAt } from './monsters.js';

export function newGame(seed) {
  const g = { seed, rng: hash(seed), floor: 0, turn: 0, kills: 0, gold: 0, over: null, killer: '', nextId: 1, hero: { x: 0, y: 0, max: HERO.hp, ...HERO } };
  enterFloor(g);
  return g;
}

function enterFloor(g) {
  g.floor++;
  const map = g.map = makeMap(g), h = g.hero;
  h.x = map.start.x; h.y = map.start.y;
  g.seen = new Array(map.w * map.h).fill(0); g.foes = []; g.items = [];
  const taken = new Set([h.y * map.w + h.x, map.stairs.y * map.w + map.stairs.x]);
  const far = distances(map, h.x, h.y);
  const spot = (min) => {                                // free ground at least "min" steps from the start
    const free = []; for (let i = 0; i < map.cells.length; i++) if (map.cells[i] === FLOOR && far[i] >= min && !taken.has(i)) free.push(i);
    const k = pick(g, free); taken.add(k); return { x: k % map.w, y: Math.floor(k / map.w) };
  };
  const kinds = Object.keys(MONSTERS).filter((k) => MONSTERS[k].from <= g.floor), bag = kinds.flatMap((k) => new Array(MONSTERS[k].weight).fill(k));
  for (let i = FOES_PER_FLOOR(g.floor); i > 0; i--) addFoe(g, i === 1 ? kinds[kinds.length - 1] : pick(g, bag), spot(8));
  // Upgrades come in a shuffled round, so two runs never lean the same way but none is starved.
  for (let i = 0; i < UPGRADES_PER_FLOOR; i++) { g.pool = g.pool?.length ? g.pool : ['sword', 'shield', 'heart', 'sword', 'shield', 'heart']; g.items.push({ kind: g.pool.splice(between(g, 0, g.pool.length - 1), 1)[0], ...spot(6) }); }
  for (const kind of ['potion', pick(g, ['potion', 'bomb']), pick(g, ['bomb', 'blink', 'potion'])]) g.items.push({ kind, ...spot(5) });
  for (let i = between(g, 3, 5); i > 0; i--) g.items.push({ kind: 'gold', ...spot(4) });
  look(g);
}
function addFoe(g, kind, p, hp = MONSTERS[kind].hp + EXTRA_HP(g.floor)) { const m = { id: g.nextId++, kind, x: p.x, y: p.y, hp, max: hp, awake: false }; g.foes.push(m); return m; }

/** What the hero sees now. Remembers it, and wakes monsters that are in sight. */
export function look(g) {
  const h = g.hero, view = fieldOfView(g.map, h.x, h.y, SIGHT);
  for (const k of view) g.seen[k] = 1;
  for (const m of g.foes) if (!m.awake && view.has(m.y * g.map.w + m.x) && Math.abs(m.x - h.x) + Math.abs(m.y - h.y) <= (wakeAt[m.kind] || 99)) m.awake = true;
  return view;
}
export const foeAt = (g, x, y) => g.foes.find((m) => m.x === x && m.y === y);
export const score = (g) => g.gold + (g.floor - 1) * 25 + (g.over === 'won' ? 200 : 0);
export const lastFloor = (g) => g.floor >= FLOORS;

/** One turn. what: { move: [dx, dy] }, { wait: true } or { use: 'potion' | 'bomb' | 'blink' }. Returns events for sound and pictures; an empty list means nothing happened and no time passed. */
export function act(g, what) {
  const ev = [], h = g.hero;
  if (g.over) return ev;
  if (what.move) {
    const x = h.x + what.move[0], y = h.y + what.move[1], foe = foeAt(g, x, y);
    if (foe) hurt(g, foe, h.attack + between(g, 0, 2), ev);
    else if (at(g.map, x, y) === WALL) return ev;
    else {
      h.x = x; h.y = y; ev.push({ t: 'step' });
      collect(g, ev);
      if (x === g.map.stairs.x && y === g.map.stairs.y) {
        if (lastFloor(g)) { g.over = 'won'; g.turn++; ev.push({ t: 'won' }); return ev; }
        h.hp = Math.min(h.max, h.hp + 4);                // a breath on the stairs
        g.turn++; enterFloor(g); ev.push({ t: 'floor' }); return ev;
      }
    }
  } else if (what.use) {
    const bag = what.use + 's';
    if (!h[bag] || (what.use === 'potion' && h.hp >= h.max)) return ev;
    h[bag]--;
    if (what.use === 'potion') { const n = Math.min(HEAL, h.max - h.hp); h.hp += n; ev.push({ t: 'heal', x: h.x, y: h.y, n }); }
    if (what.use === 'bomb') blast(g, ev);
    if (what.use === 'blink') blink(g, ev);
  }
  g.turn++;
  look(g);
  foesAct(g, ev);
  look(g);
  return ev;
}

function collect(g, ev) {
  const h = g.hero, i = g.items.findIndex((it) => it.x === h.x && it.y === h.y);
  if (i < 0) return;
  const { kind } = g.items.splice(i, 1)[0];
  let n = 0;
  if (kind === 'gold') { n = between(g, 3, 6) + g.floor; g.gold += n; }
  else if (kind === 'sword') h.attack++;
  else if (kind === 'shield') h.armour++;
  else if (kind === 'heart') { h.max += 4; h.hp = h.max; }
  else h[kind + 's']++;
  ev.push({ t: 'item', kind, n, name: ITEMS[kind].name });
}

function hurt(g, m, n, ev) {
  m.hp -= n; m.awake = true;
  ev.push({ t: 'hit', x: m.x, y: m.y, n });
  if (m.hp <= 0) {
    g.foes.splice(g.foes.indexOf(m), 1); g.kills++; g.gold += MONSTERS[m.kind].gold;
    ev.push({ t: 'kill', x: m.x, y: m.y, kind: m.kind });
  } else if (m.kind === 'slime' && m.hp >= 2) {
    const free = SIDES.map(([dx, dy]) => ({ x: m.x + dx, y: m.y + dy })).filter((p) => at(g.map, p.x, p.y) === FLOOR && !foeAt(g, p.x, p.y) && (p.x !== g.hero.x || p.y !== g.hero.y));
    if (free.length) { const half = Math.floor(m.hp / 2), kid = addFoe(g, 'slime', pick(g, free), half); m.hp -= half; m.max = m.hp; kid.awake = true; ev.push({ t: 'split', x: kid.x, y: kid.y }); }
  }
}
function wound(g, m, ev) {
  const h = g.hero, d = Math.max(1, MONSTERS[m.kind].attack + EXTRA_ATTACK(g.floor) + (random(g) < 0.3 ? 1 : 0) - h.armour);
  h.hp -= d; ev.push({ t: 'ouch', x: h.x, y: h.y, n: d });
  if (h.hp <= 0 && !g.over) { h.hp = 0; g.over = 'dead'; g.killer = MONSTERS[m.kind].name; ev.push({ t: 'dead' }); }
}
function blast(g, ev) {
  const h = g.hero, { map } = g;
  ev.push({ t: 'boom', x: h.x, y: h.y });
  for (let y = h.y - BOMB_REACH; y <= h.y + BOMB_REACH; y++) for (let x = h.x - BOMB_REACH; x <= h.x + BOMB_REACH; x++)
    if (Math.abs(x - h.x) + Math.abs(y - h.y) <= BOMB_REACH && x > 0 && y > 0 && x < map.w - 1 && y < map.h - 1) map.cells[y * map.w + x] = FLOOR;
  for (const m of [...g.foes]) if (Math.abs(m.x - h.x) + Math.abs(m.y - h.y) <= BOMB_REACH) hurt(g, m, BOMB_DAMAGE, ev);
}
function blink(g, ev) {
  const { map, hero: h } = g, d = distances(map, h.x, h.y), far = [];
  for (let i = 0; i < d.length; i++) if (d[i] >= 10 && !foeAt(g, i % map.w, Math.floor(i / map.w)) && i !== map.stairs.y * map.w + map.stairs.x) far.push(i);
  if (far.length) { const k = pick(g, far); ev.push({ t: 'blink', x: h.x, y: h.y }); h.x = k % map.w; h.y = Math.floor(k / map.w); collect(g, ev); }
}

function foesAct(g, ev) {
  const { map, hero: h } = g; let d = distances(map, h.x, h.y);
  const dist = (x, y) => (at(map, x, y) === FLOOR ? d[y * map.w + x] : -1);
  const w = {
    distance: (m) => dist(m.x, m.y),
    step(m, x, y) { if (at(map, x, y) !== FLOOR || foeAt(g, x, y) || (x === h.x && y === h.y)) return false; m.x = x; m.y = y; return true; },
    /** One step along the shortest way, or sideways if that is blocked by another monster. */
    chase(m) { const here = dist(m.x, m.y); for (const p of w.around(m).sort((a, b) => dist(...a) - dist(...b))) if (dist(...p) <= here && w.step(m, ...p)) return; },
    flee(m) { const here = dist(m.x, m.y); for (const p of w.around(m).sort((a, b) => dist(...b) - dist(...a))) if (dist(...p) > here && w.step(m, ...p)) return; },
    around: (m) => SIDES.map(([dx, dy]) => [m.x + dx, m.y + dy]).filter((p) => dist(...p) >= 0),
    bite(m) { if (Math.abs(m.x - h.x) + Math.abs(m.y - h.y) !== 1) return false; wound(g, m, ev); return true; },
    lineToHero(m, reach) { const dx = h.x - m.x, dy = h.y - m.y; return (dx === 0 || dy === 0) && Math.abs(dx + dy) <= reach && clearLine(map, m.x, m.y, h.x, h.y) ? [Math.sign(dx), Math.sign(dy)] : null; },
    shoot(m, dx, dy) {
      let x = m.x, y = m.y, hit = false;
      for (let i = 0; i < 8; i++) { if (at(map, x + dx, y + dy) !== FLOOR) break; x += dx; y += dy; if (x === h.x && y === h.y) { hit = true; break; } if (foeAt(g, x, y)) break; }
      ev.push({ t: 'shot', x: m.x, y: m.y, tx: x, ty: y });
      if (hit) wound(g, m, ev);
    }
  };
  for (const m of [...g.foes]) if (m.awake && !g.over && g.foes.includes(m)) brains[m.kind](g, m, w);
}

/** The next step towards a place the hero has seen, or null. Goes around monsters, and never over the stairs by accident. */
export function stepTowards(g, x, y) {
  const { map, hero: h } = g, stairs = map.stairs;
  const d = distances(map, x, y, (cx, cy) => !g.seen[cy * map.w + cx] || ((cx !== h.x || cy !== h.y) && (!!foeAt(g, cx, cy) || (cx === stairs.x && cy === stairs.y && (x !== cx || y !== cy)))));
  let best = null, n = d[h.y * map.w + h.x];
  if (n <= 0) return null;
  for (const [dx, dy] of SIDES) { const k = d[(h.y + dy) * map.w + h.x + dx]; if (k >= 0 && k < n && at(map, h.x + dx, h.y + dy) === FLOOR) { n = k; best = [dx, dy]; } }
  return best;
}
