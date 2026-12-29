// The rules behind the newer templates, played without a screen: dungeons that can always be finished, tower waves a
// plan can beat, lap maths, a money tracker that keeps commas and quotes, and so on. Each template keeps its rules in
// modules that never touch the page, which is what makes this possible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Loads some of a template's modules together. */
async function load(id, files) {
  const out = join(root, 'tests', '.out', 'tpl-' + id + '.mjs');
  await build({ stdin: { contents: files.map((f) => `export * from './templates/${id}/js/${f}.js';`).join('\n'), resolveDir: root, loader: 'js' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
  return import(out);
}
const NEW = ['roguelike', 'budget', 'racer', 'towers', 'synth', 'slides'];

test('each new template is complete: card, page, files that exist, no outside address', () => {
  for (const id of NEW) {
    const dir = join(root, 'templates', id), meta = JSON.parse(readFileSync(join(dir, 'template.json'), 'utf8'));
    assert.ok(meta.name && meta.blurb && meta.art && meta.tags.length === 3 && meta.order > 0, id);
    const files = readdirSync(dir, { recursive: true }).filter((f) => statSync(join(dir, f)).isFile());
    for (const f of files) {
      const text = readFileSync(join(dir, f), 'utf8');
      assert.doesNotMatch(text.replace(/http:\/\/www\.w3\.org\/\S+/g, ''), /https?:\/\/|\/\/# source/, id + '/' + f + ' names an outside address');
      for (const m of text.matchAll(/(?:from|import)\s+'(\.[^']+)'/g)) assert.ok(statSync(join(dir, dirname(f), m[1])).isFile(), f + ' imports ' + m[1]);
      if (f === 'index.html') for (const m of text.matchAll(/(?:src|href)="([^"#]+)"/g)) assert.ok(statSync(join(dir, m[1])).isFile(), m[1]);
    }
    // Every id the page's script asks for is in the page.
    const html = readFileSync(join(dir, 'index.html'), 'utf8');
    for (const f of files.filter((f) => /main\.js$/.test(f))) for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes('id="' + m[1] + '"'), id + ': no element ' + m[1]);
  }
});

/* ----- Deep Below ----- */
const R = await load('roguelike', ['config', 'random', 'map', 'game', 'sprites']);

/** Plays like a careful person: steps out of the line of fire, uses items when needed, takes what it sees, then goes down. */
function crawl(g, memo) {
  const h = g.hero, { map } = g, view = R.look(g), near = (m) => Math.abs(m.x - h.x) + Math.abs(m.y - h.y), visible = (m) => view.has(m.y * map.w + m.x);
  const go = (x, y) => { const s = R.stepTowards(g, x, y); return s && { move: s }; }, free = (q) => R.at(map, h.x + q[0], h.y + q[1]) === R.FLOOR && !R.foeAt(g, h.x + q[0], h.y + q[1]);
  if (h.hp <= 7 && h.potions) return { use: 'potion' };
  const close = g.foes.filter((m) => m.awake && near(m) <= 2);
  if (h.bombs && (close.length >= 3 || close.some((m) => m.kind === 'guard' && m.hp > 8))) return { use: 'bomb' };
  memo.dodged = memo.dodged.filter((t) => t > g.turn - 8);
  if (memo.dodged.length < 2) for (const m of g.foes) if (m.aim && near(m) > 1) {
    const dx = h.x - m.x, dy = h.y - m.y, on = m.aim[0] ? dy === 0 && Math.sign(dx) === m.aim[0] : dx === 0 && Math.sign(dy) === m.aim[1];
    const q = on && (m.aim[0] ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]]).find(free); if (q) { memo.dodged.push(g.turn); return { move: q }; }
  }
  const next = g.foes.filter((m) => near(m) === 1).sort((a, b) => a.hp - b.hp)[0]; if (next) return { move: [next.x - h.x, next.y - h.y] };
  const d = R.distances(map, h.x, h.y), far = (x, y) => d[y * map.w + x], foes = g.foes.filter((m) => m.awake && visible(m)).sort((a, b) => far(a.x, a.y) - far(b.x, b.y));
  const attack = () => g.foes.filter(visible).map((f) => go(f.x, f.y)).find(Boolean);
  if (foes.length) { const s = foes[0].kind === 'spitter' ? go(foes[0].x, foes[0].y) : ++memo.waits % 6 ? { wait: true } : attack(); if (s) return s; }
  const goals = g.items.filter((i) => g.seen[i.y * map.w + i.x]).map((i) => [i.x, i.y]);
  for (let i = 0; i < d.length; i++) if (d[i] > 0 && g.seen[i]) { const x = i % map.w, y = Math.floor(i / map.w); if (R.SIDES.some(([a, b]) => !g.seen[(y + b) * map.w + x + a])) goals.push([x, y]); }
  for (const q of goals.sort((a, b) => far(...a) - far(...b)).slice(0, 12)) { const s = go(...q); if (s) return s; }
  return go(map.stairs.x, map.stairs.y) || attack() || { wait: true };
}

test('Deep Below: 300 seeds, every floor can be finished and everything on it reached', () => {
  for (let i = 0; i < 300; i++) {
    const s = { rng: R.hash('map ' + i) }, map = R.makeMap(s), d = R.distances(map, map.start.x, map.start.y);
    assert.ok(map.rooms.length >= 5, 'rooms in ' + i); assert.ok(d[map.stairs.y * map.w + map.stairs.x] >= 15, 'the way down is far, seed ' + i);
    map.cells.forEach((c, k) => { if (c === R.FLOOR) assert.ok(d[k] >= 0, 'seed ' + i + ': unreachable ground'); });
    for (let x = 0; x < map.w; x++) assert.ok(!map.cells[x] && !map.cells[(map.h - 1) * map.w + x]);
  }
  const g = R.newGame('things'); const d = R.distances(g.map, g.hero.x, g.hero.y);
  for (const t of [...g.foes, ...g.items]) assert.ok(d[t.y * g.map.w + t.x] >= 4);
});

test('Deep Below: the same seed is the same dungeon, a saved run goes on the same, the daily name is the date', () => {
  const a = R.newGame('moss 1'), b = R.newGame('moss 1'), moves = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  for (let i = 0; i < 60; i++) R.act(a, { move: moves[i % 4] });
  let c = b; for (let i = 0; i < 60; i++) { R.act(c, { move: moves[i % 4] }); c = JSON.parse(JSON.stringify(c)); }
  assert.deepEqual(c, JSON.parse(JSON.stringify(a))); assert.notDeepEqual(R.newGame('moss 2').map.cells, R.newGame('moss 1').map.cells);
  assert.equal(R.dailySeed(new Date(2026, 0, 5)), 'daily 2026-01-05');
});

test('Deep Below: each monster has its own way', () => {
  const room = (kind, x, y, more = {}) => {              // an empty hall with one monster in it
    const g = R.newGame('hall'), { map } = g; map.cells = map.cells.map((_, i) => (i % map.w && i % map.w < map.w - 1 && i >= map.w && i < map.w * (map.h - 1) ? 1 : 0));
    Object.assign(g.hero, { x: 10, y: 10, hp: 20 }); map.stairs = { x: 1, y: 1 }; g.items = []; g.foes = [{ id: 99, kind, x, y, hp: 9, max: 9, awake: true, ...more }]; return g;
  };
  let g = room('rat', 14, 10); R.act(g, { wait: true }); assert.equal(g.foes[0].x, 13, 'the rat comes closer');
  g = room('guard', 14, 10); R.act(g, { wait: true }); R.act(g, { wait: true }); assert.equal(g.foes[0].x, 13, 'the guard needs two turns for one step');
  g = room('spitter', 15, 10); R.act(g, { wait: true }); assert.deepEqual(g.foes[0].aim, [-1, 0]); assert.equal(g.hero.hp, 20);
  const dodge = JSON.parse(JSON.stringify(g)); R.act(dodge, { move: [0, 1] }); assert.equal(dodge.hero.hp, 20, 'stepping aside works');
  const ev = R.act(g, { wait: true }); assert.ok(g.hero.hp < 20 && ev.some((e) => e.t === 'shot'), 'standing still does not');
  g = room('slime', 11, 10); R.act(g, { move: [1, 0] }); assert.equal(g.foes.length, 2, 'the slime splits');
  g = room('bat', 14, 14); const places = new Set(); for (let i = 0; i < 12; i++) { R.act(g, { wait: true }); if (g.foes[0]) places.add(g.foes[0].x + ',' + g.foes[0].y); } assert.ok(places.size > 3, 'the bat flutters about');
  g = room('rat', 11, 10); g.hero.bombs = 1; assert.ok(R.act(g, { use: 'bomb' }).some((e) => e.t === 'kill')); assert.equal(g.foes.length, 0); assert.equal(g.hero.bombs, 0);
  g = room('rat', 30, 20); assert.deepEqual(R.act(g, { use: 'bomb' }).length > 0, true); assert.deepEqual(R.act(g, { use: 'bomb' }), [], 'no second bomb, no lost turn');
});

test('Deep Below: a careful player wins some runs and loses some', { timeout: 120000 }, () => {
  let won = 0, deep = 0; const N = 40;
  for (let i = 0; i < N; i++) { const g = R.newGame('run ' + i), memo = { dodged: [], waits: 0 }; for (let n = 0; n < 2500 && !g.over; n++) R.act(g, crawl(g, memo)); if (g.over === 'won') won++; if (g.floor >= 4) deep++; }
  assert.ok(won >= N * .15 && won <= N * .75, won + ' of ' + N + ' won'); assert.ok(deep >= N * .6, deep + ' reached floor 4');
});

test('Deep Below: pictures are 8 by 8 and there is one for everything', () => {
  for (const [name, rows] of Object.entries(R.ART)) assert.ok(rows.length === 8 && rows.every((r) => r.length === 8), name);
  for (const k of [...Object.keys(R.MONSTERS), ...Object.keys(R.ITEMS)]) assert.ok(R.SPRITES.includes(k), k);
});

/* ----- Where It Goes ----- */
const B = await load('budget', ['config', 'money', 'csv', 'ledger', 'chart']);

test('Where It Goes: amounts in every common way of writing them', () => {
  const same = { '12.50': 1250, '12,50': 1250, '12,5': 1250, '1,234.56': 123456, '1.234,56': 123456, '1 234,56': 123456, '1\u00a0234,56 €': 123456, "1'234.50": 123450, '1,234': 123400, '1.234.567': 123456700, '-5': -500, '(5.00)': -500, '$ 0.07': 7, '\u22123,10': -310, '19.99': 1999, '.5': 50, '7': 700 };
  for (const [t, c] of Object.entries(same)) assert.equal(B.parseAmount(t), c, t);
  for (const t of ['', 'abc', '-', null, undefined]) assert.equal(B.parseAmount(t), null);
  assert.equal(B.plain(-705), '-7.05'); assert.equal(B.plain(123456), '1234.56');
});

test('Where It Goes: what is saved as CSV comes back the same, quotes, commas and line breaks included', () => {
  const notes = ['plain', 'a, b', 'say "hi"', '"', 'two\nlines', 'semi;colon', '=1+1', '-5 discount', "'quoted'", ' ', 'Straße, "Café" 日本', ''];
  const list = notes.map((note, i) => ({ id: 'x' + i, date: '2026-0' + (1 + (i % 9)) + '-1' + (i % 10), cents: 1 + i * 997, kind: i % 4 ? 'out' : 'in', category: i % 4 ? B.CATEGORIES[i % B.CATEGORIES.length].name : B.INCOME, note: note.trim() }));
  const csv = B.toCsv(list), r = B.readEntries('\uFEFF' + csv);
  assert.equal(r.skipped, 0); assert.equal(r.unsure, false); assert.deepEqual(r.entries, list.map(({ id, ...e }) => e));
  assert.ok(!/(^|,)=1/m.test(csv), 'no cell a spreadsheet would run');
  assert.equal(B.merge(list, r.entries).added, 0, 'opening your own file again adds nothing');
});

test('Where It Goes: bank files with their own headings, separators and dates', () => {
  const de = B.readEntries('Konto 123\n\nDatum;Verwendungszweck;Betrag\n31.01.2026;Stadt Bakery;-3,20\n01.02.2026;Lohn;2.500,00\nSaldo;;\n');
  assert.deepEqual(de.entries.map((e) => [e.date, e.cents, e.kind, e.category]), [['2026-01-31', 320, 'out', 'Groceries'], ['2026-02-01', 250000, 'in', 'Income']]); assert.equal(de.skipped, 1);
  const us = B.readEntries('Posting Date,Description,Debit,Credit\n01/31/2026,"Taxi, airport",45.00,\n02/03/2026,Refund,,12.00\n');
  assert.deepEqual(us.entries.map((e) => [e.date, e.cents, e.kind, e.category]), [['2026-01-31', 4500, 'out', 'Transport'], ['2026-02-03', 1200, 'in', 'Income']]);
  assert.equal(B.readEntries('Date,Amount\n3/4/2026,-1\n', true).entries[0].date, '2026-04-03'); assert.equal(B.readEntries('Date,Amount\n3/4/2026,-1\n').unsure, true);
  assert.equal(B.readEntries('Date,Amount\n2026-02-30,-1\n').skipped, 1, 'a day that does not exist'); assert.match(B.readEntries('hello\nworld').problem, /headings/);
});

test('Where It Goes: months, sums, search and the double coffee', () => {
  assert.equal(B.shiftMonth('2026-01', -1), '2025-12'); assert.equal(B.shiftMonth('2025-12', 1), '2026-01'); assert.equal(B.shiftMonth('2026-06', -18), '2024-12');
  const e = (date, cents, kind, category, note) => ({ id: B.newId(), date, cents, kind, category, note });
  const list = [e('2026-01-02', 1000, 'out', 'Fun', 'Cinema'), e('2026-01-03', 250, 'out', 'Eating out', 'coffee'), e('2026-01-03', 5000, 'in', 'Income', ''), e('2026-02-01', 99, 'out', 'Fun', 'song')];
  const jan = B.inMonth(list, '2026-01'); assert.equal(B.sum(jan, 'out'), 1250); assert.equal(B.sum(jan, 'in'), 5000); assert.deepEqual(B.byCategory(jan).map((c) => c.name), ['Fun', 'Eating out']);
  assert.deepEqual(B.months(list, '2026-02', 3).map((m) => [m.month, m.out]), [['2025-12', 0], ['2026-01', 1250], ['2026-02', 99]]);
  assert.equal(B.search(list, 'fun 2026-01').length, 1); assert.equal(B.search(list, '2.50')[0].note, 'coffee');
  const coffee = { date: '2026-03-01', cents: 250, kind: 'out', category: 'Eating out', note: 'coffee' };
  const m = B.merge([], [coffee, coffee]); assert.equal(m.added, 2); assert.equal(B.merge(m.list, [coffee, coffee, coffee]).added, 1); assert.ok(m.list.every(B.isEntry));
  const svg = B.barChart(B.months(list, '2026-02', 6), (c) => String(c), (x) => x, '2026-02'); assert.equal((svg.match(/<rect/g) || []).length, 12); assert.doesNotMatch(svg, /NaN|undefined/);
  for (const [c, t] of [[0, 10000], [1, 1], [240, 250], [990, 1000], [120000, 200000]]) assert.equal(B.niceTop(c), t);
});

/* ----- Night Circuit ----- */
const C = await load('racer', ['config', 'track', 'race', 'view']);
function drive(track, car, skill, ghost) { const r = C.newRace(track, car, ghost), seen = { bump: 0, lap: 0, finish: 0 }; for (let n = 0; n < 60 * 400 && !r.over; n++) for (const e of C.step(r, C.autopilot(r, skill), 1 / 60)) seen[e]++; return { r, seen }; }

test('Night Circuit: tracks close into a loop without a step in the road', () => {
  for (const id in C.TRACKS) {
    const t = C.buildTrack(C.TRACKS[id].road), p = t.pieces; assert.equal(t.length, p.length * C.SEGMENT);
    p.forEach((s, i) => { const next = p[(i + 1) % p.length]; assert.ok(Math.abs(s.y1 - next.y0) < 1e-6, id + ' height at ' + i); assert.ok(Math.abs(s.bend - next.bend) < .8, id + ' bend at ' + i); assert.ok(Math.abs(s.y1 - s.y0) < 140, id + ' is not a wall at ' + i); });
  }
  assert.equal(C.ahead(100, 50, 1000), -50); assert.equal(C.ahead(950, 50, 1000), 100); assert.equal(C.wrap(-10, 1000), 990);
});

test('Night Circuit: three laps add up, and the clock does not care how often it is asked', () => {
  const { r, seen } = drive('harbour', 'swift', 1);
  assert.deepEqual([seen.lap, seen.finish, r.laps.length], [3, 1, 3]); assert.ok(Math.abs(r.laps.reduce((a, b) => a + b) - r.time) < .02, 'laps add up to the race');
  const run = (dt) => { const q = C.newRace('harbour', 'swift'); q.traffic = []; for (let t = 0; t < 60 && !q.laps.length; t += dt) { q.x = 0; C.step(q, { steer: 0, gas: true }, dt); } return q.laps[0]; };
  assert.ok(Math.abs(run(1 / 30) - run(1 / 120)) < .15, run(1 / 30) + ' and ' + run(1 / 120));
  assert.equal(C.clock(83.456), '1:23.46'); assert.equal(C.clock(null), '-:--.--'); assert.equal(C.clock(5), '0:05.00'); assert.doesNotMatch(C.clock(59.999), /60/);
});

test('Night Circuit: every car has a track it is good at, medals are within reach, and better driving is faster', () => {
  const best = {};
  for (const t in C.TRACKS) for (const c in C.CARS) { const { r } = drive(t, c, 1); assert.ok(r.over, c + ' finishes ' + t); (best[t] ||= {})[c] = Math.min(...r.laps); }
  for (const t in best) {
    const l = Object.values(best[t]), [gold, silver, bronze] = C.TRACKS[t].medals; assert.ok(Math.max(...l) / Math.min(...l) < 1.12, t + ': the cars are close, ' + JSON.stringify(best[t]));
    assert.ok(Math.min(...l) < gold && gold < silver && silver < bronze, t + ' gold can be won'); assert.equal(C.medal(t, gold), 0); assert.equal(C.medal(t, bronze + 1), -1);
  }
  assert.ok(best.ridge.wisp < best.ridge.swift && best.ridge.swift < best.ridge.anvil, 'bends suit the Wisp');
  assert.ok(drive('ridge', 'swift', 0).r.time > drive('ridge', 'swift', 1).r.time + 5);
  const idle = C.newRace('harbour', 'swift'); for (let n = 0; n < 60 * 60; n++) C.step(idle, { steer: 0, gas: true }, 1 / 60); assert.ok(idle.laps.length < 1, 'holding the gas and nothing else ends in the grass');
});

test('Night Circuit: the ghost drives your best lap again', () => {
  const { r } = drive('harbour', 'wisp', 1), g = r.newBest; assert.equal(g.time, Math.min(...r.laps)); assert.ok(C.isGhost(JSON.parse(JSON.stringify(g)))); assert.ok(JSON.stringify(g).length < 12000, 'small enough to keep');
  let z = -1; for (let t = 0; t < g.time; t += .07) { const p = C.ghostAt(g, t); assert.ok(p.z >= z && p.z <= r.track.length, 'only forwards'); z = p.z; assert.ok(Math.abs(C.ghostTime(g, p.z) - t) < .11, 'the gap to yourself is nothing'); }
  assert.ok(z > r.track.length * .99); assert.equal(C.ghostAt(g, g.time), null); assert.equal(C.ghostAt(null, 1), null); assert.equal(C.isGhost({ time: 30, path: 'x' }), false);
  const slow = drive('harbour', 'wisp', 0, { time: 1, path: g.path }).r; assert.equal(slow.newBest, null, 'a slower lap keeps the old ghost');
});

test('Night Circuit: the light goes from day to night without a jump', () => {
  const sum = (t) => C.lightAt(t).sky[0].match(/\d+/g).reduce((a, b) => a + +b, 0); let last = sum(0); assert.ok(sum(0) > 300 && sum(1) < 60);
  for (let t = 0; t <= 1; t += .02) { assert.ok(Math.abs(sum(t) - last) < 40); last = sum(t); } assert.equal(C.lightAt(1).dark, .8); assert.equal(C.lightAt(9).dark, .8);
});

/* ----- Hold the Hill ----- */
const H = await load('towers', ['config', 'game', 'view']);
/** Follows a shopping list, "up" improves the weakest tower, and puts every tower on the free square that sees most of the path. */
function hold(plan) {
  const g = H.newGame(), sees = (x, y, r) => { let n = 0; for (let d = 0; d < H.PATH_LENGTH; d += .25) { const p = H.along(d); if ((p.x - x) ** 2 + (p.y - y) ** 2 <= r * r) n++; } return n; }; let i = 0;
  const squares = []; for (let y = 0; y < H.GRID.h; y++) for (let x = 0; x < H.GRID.w; x++) if (!H.isPath(x, y)) squares.push([x, y]);
  const best = Object.fromEntries(Object.keys(H.TOWERS).map((k) => [k, squares.map((s) => [...s, sees(...s, H.TOWERS[k].levels[0].range)]).sort((a, b) => b[2] - a[2])]));
  const shop = () => { for (; plan.length && i < 400; i++) { const want = plan[i % plan.length]; if (want === 'up') { const t = g.towers.filter((o) => H.upgradePrice(o) !== null).sort((a, b) => a.level - b.level || H.upgradePrice(a) - H.upgradePrice(b))[0]; if (t && !H.upgrade(g, t)) return; } else { const s = best[want].find(([x, y]) => H.canBuild(g, x, y)); if (!s || !H.build(g, want, s[0], s[1])) return; } } };
  while (g.phase === 'build') { shop(); H.startWave(g); for (let n = 0; g.phase === 'wave' && n < 60 * 400; n++) { H.step(g, 1 / 60); if (n % 60 === 0) shop(); } }
  return g;
}

test('Hold the Hill: a mixed plan wins all ten waves; one kind of tower, or none, does not', () => {
  const good = hold(['sling', 'sling', 'mortar', 'up', 'frost', 'up', 'lens', 'up', 'mortar', 'up', 'up', 'sling', 'up', 'lens', 'up', 'up']);
  assert.equal(good.phase, 'won'); assert.equal(good.wave, H.WAVES.length); assert.ok(good.lives >= 5, good.lives + ' lives left');
  for (const kind of Object.keys(H.TOWERS)) { const g = hold([kind]); assert.equal(g.phase, 'lost', 'only ' + kind); assert.ok(g.wave >= 5, 'only ' + kind + ' still holds a while'); }
  assert.ok(hold([]).wave <= 3);
});

test('Hold the Hill: the path in the list is a real path, and every table entry works', () => {
  H.PATH.slice(1).forEach(([x, y], i) => assert.ok(x === H.PATH[i][0] || y === H.PATH[i][1], 'corner ' + (i + 1) + ' is in line with the one before'));
  assert.deepEqual([H.along(0).x, H.along(0).y], H.PATH[0]); assert.deepEqual([H.along(999).x, H.along(999).y], H.PATH.at(-1));
  let last = H.along(0); for (let d = .1; d < H.PATH_LENGTH; d += .1) { const p = H.along(d); assert.ok(Math.hypot(p.x - last.x, p.y - last.y) < .15); last = p; }
  for (const wave of H.WAVES) for (const [kind, n, gap, wait] of wave) assert.ok(H.FOES[kind] && n > 0 && gap > 0 && wait >= 0, kind);
  for (const [k, t] of Object.entries(H.TOWERS)) { assert.equal(t.levels.length, 3); t.levels.slice(1).forEach((l, i) => assert.ok(l.damage > t.levels[i].damage && l.range > t.levels[i].range, k)); }
});

test('Hold the Hill: money, selling, and what each tower does', () => {
  const g = H.newGame(); assert.equal(H.build(g, 'sling', 3, 1), null, 'not on the path'); assert.equal(H.build(g, 'lens', 4, 4) !== null, true); assert.equal(g.gold, H.START.gold - 120); assert.equal(H.build(g, 'lens', 3, 4), null, 'too dear'); assert.equal(H.build(g, 'sling', 4, 4), null, 'taken');
  H.sell(g, g.towers[0]); assert.equal(g.gold, H.START.gold - 120 + 84); assert.equal(g.towers.length, 0);
  const against = (kind, foe, level = 0) => { const q = H.newGame(); q.gold = 9999; const t = H.build(q, kind, 3, 2); while (t.level < level) H.upgrade(q, t); q.phase = 'wave'; q.wave = 1; q.foes = [0, .3].map((d, i) => ({ id: 500 + i, kind: foe, d: 3.5 + d, hp: 1000, max: 1000, slow: 0, ...H.along(3.5 + d) })); q.queue = [{ kind: 'walker', at: 1e9 }]; for (let i = 0; i < 90; i++) H.step(q, 1 / 60); return q.foes.map((f) => ({ lost: 1000 - f.hp, d: f.d })); };
  const sling = against('sling', 'walker'), shell = against('sling', 'shell'); assert.ok(sling[1].lost > 0 && sling[0].lost === 0, 'the first one is the target'); assert.ok(shell[1].lost < sling[1].lost / 2, 'armour stops small stones');
  const mortar = against('mortar', 'walker', 0); assert.ok(mortar[0].lost > 0 && mortar[1].lost > 0, 'the mortar hits both'); assert.ok(against('frost', 'walker')[0].d < sling[0].d - .3, 'frost slows'); assert.ok(against('lens', 'shell')[1].lost > shell[1].lost * 2, 'the lens melts armour');
  assert.ok(H.strength(20) > H.strength(11) && H.strength(11) > H.strength(10)); assert.equal(H.waveList(11), H.WAVES[0]);
});

/* ----- Pocket Synth ----- */
const M = await load('synth', ['config', 'music', 'engine']);

test('Pocket Synth: notes, names and the patterns that come with it', () => {
  assert.equal(M.noteName(60), 'C4'); assert.equal(M.noteNumber('A4'), 69); assert.equal(Math.round(M.frequency(69)), 440); assert.equal(Math.round(M.frequency(57)), 220); for (let n = 12; n < 109; n++) assert.equal(M.noteNumber(M.noteName(n)), n); assert.equal(M.noteNumber('-'), null);
  for (const p of M.START) { const r = M.readPattern(p); for (const d of M.DRUMS) { assert.equal(r[d.id].length, 16); assert.ok(!p[d.id] || p[d.id].length === 16, d.id); } assert.equal(r.tune.length, 16); if (p.tune) assert.equal(p.tune.split(' ').length, 16); }
  assert.equal(M.readPattern(M.START[0]).kick.join(''), '2000200020002000');
});

test('Pocket Synth: steps, swing and the row of patterns', () => {
  assert.equal(M.stepTime(4, 120, 0), .5); assert.equal(M.barLength(120), 2); assert.ok(M.stepTime(1, 120, 50) > M.stepTime(1, 120, 0)); assert.equal(M.stepTime(2, 120, 50), M.stepTime(2, 120, 0));
  for (const swing of [0, 30, 60]) for (let i = 1; i < 16; i++) assert.ok(M.stepTime(i, 90, swing) > M.stepTime(i - 1, 90, swing)); assert.ok(M.stepTime(15, 90, 60) < M.barLength(90));
  const all = M.clean(null).patterns; assert.equal(M.nextSlot(all, 0, false), 0); assert.deepEqual([0, 1, 2].map((n) => M.nextSlot(all, n, true)), [1, 2, 0], 'the empty one is left out'); assert.equal(M.nextSlot([all[3], all[3], all[3], all[3]], 2, true), 2);
});

test('Pocket Synth: damaged saves become a working state, good ones stay', () => {
  for (const bad of [null, 5, 'x', {}, { patterns: 7 }, { patterns: [{ bpm: 'fast', kick: 'no', tune: [999, -4, 1.5] }], slot: 99, octave: -3, sound: { wave: 'laser', tone: 4000 } }]) { const s = M.clean(bad); assert.equal(s.patterns.length, 4); for (const p of s.patterns) { assert.ok(p.bpm >= 50 && p.bpm <= 200 && p.tune.length === 16); assert.ok(p.tune.every((n) => n === null || Number.isInteger(n))); } assert.ok(s.slot <= 3 && s.octave >= 1 && s.sound.tone <= 100); }
  const mine = M.clean(null); mine.patterns[3].tune[5] = 64; mine.patterns[3].hat[2] = 1; mine.sound.space = 77; mine.slot = 3; assert.deepEqual(M.clean(JSON.parse(JSON.stringify(mine))), mine);
  for (const f of Object.values(M.knob)) { let last = -1; for (let v = 0; v <= 100; v += 10) { const x = f(v); assert.ok(Number.isFinite(x) && x > last); last = x; } } assert.ok(M.knob.cutoff(100) < 20000);
});

test('Pocket Synth: the WAV file is a real one, and loud parts do not break', () => {
  const left = M.joined([Float32Array.from([0, .5]), Float32Array.from([-.5, 3])]), right = Float32Array.from([0, 0, 1, -3]), b = M.wav([left, right], 48000), v = new DataView(b.buffer), str = (o, n) => String.fromCharCode(...b.slice(o, o + n));
  assert.equal(str(0, 4) + str(8, 8) + str(36, 4), 'RIFFWAVEfmt data'); assert.equal(b.length, 44 + 16); assert.equal(v.getUint32(4, true), b.length - 8); assert.equal(v.getUint16(22, true), 2); assert.equal(v.getUint32(24, true), 48000); assert.equal(v.getUint32(28, true), 192000); assert.equal(v.getUint32(40, true), 16);
  const at = (i, c) => v.getInt16(44 + i * 4 + c * 2, true); assert.equal(at(0, 0), 0); assert.ok(Math.abs(at(1, 0) - 16384) < 2); assert.ok(Math.abs(at(2, 0) + 16384) < 2); assert.ok(at(3, 0) > 32000 && at(3, 0) <= 32767); assert.ok(at(3, 1) < -32000); assert.equal(M.clock(65.4), '1:05');
});

/* ----- Slides from text ----- */
const S = await load('slides', ['parse', 'themes', 'player', 'file', 'example']);
const one = (t) => S.parse(t)[0].columns[0];

test('Slides from text: slides, notes, columns and the lines they start on', () => {
  const s = S.parse('# Hello\nthere\nNote: smile\nnotes: twice\n---\n## Two\n\n- a\n|||\n- b\n---\n');
  assert.equal(s.length, 3); assert.deepEqual(s.map((x) => x.line), [0, 5, 11]); assert.deepEqual(s.map((x) => x.title), ['Hello', 'Two', '']);
  assert.equal(s[0].lead, true); assert.equal(s[0].notes, 'smile\ntwice'); assert.doesNotMatch(s[0].columns[0], /smile/);
  assert.equal(s[1].head, '<h2>Two</h2>'); assert.deepEqual(s[1].columns, ['<ul><li>a</li></ul>', '<ul><li>b</li></ul>']);
  assert.equal(S.parse('').length, 1); assert.equal(S.parse('---\n# A').length, 1, 'a first empty slide is left out'); assert.equal(S.parse('a\r\n---\r\nb').length, 2);
  const code = S.parse('```\nx\n---\nNote: no\n```\n---\nb'); assert.equal(code.length, 2); assert.equal(code[0].columns[0], '<pre><code>x\n---\nNote: no</code></pre>');
  assert.equal(S.parse(S.EXAMPLE).length, 6); assert.match(S.slideHtml(s[1], 1, 3, .71), /class="slide two" style="--fit:0\.71".*2 \/ 3/);
});

test('Slides from text: marks, lists, tables, quotes', () => {
  assert.equal(S.inline('**b** *i* ==m== `*c*` 2 * 3 * 4'), '<strong>b</strong> <em>i</em> <mark>m</mark> <code>*c*</code> 2 * 3 * 4');
  assert.equal(one('- a\n  - b\n    - c\n- d'), '<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>');
  assert.equal(one('1. a\n2) b'), '<ol><li>a</li><li>b</li></ol>'); assert.equal(one('+ a\n+ b'), '<ul><li data-later>a</li><li data-later>b</li></ul>');
  assert.equal(one('> a\n> b'), '<blockquote>a<br>b</blockquote>'); assert.equal(one('| a | b |\n|--|--|\n| 1 | 2 |'), '<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table>');
  assert.equal(one('line\nnext\n\nnew'), '<p>line<br>next</p><p>new</p>'); assert.match(one('```\nnever closed'), /never closed/);
  for (const t of ['*', '**', '- ', '|', '#', '```', '![', '[a](', '> ', '1.', '\u0001', '+', '|||', '|||\n|||']) assert.ok(S.parse(t).length === 1, JSON.stringify(t));
});

test('Slides from text: nothing in the text can run as code', () => {
  for (const t of ['<script>alert(1)</script>', '# <img src=x onerror=alert(1)>', '[x](javascript:alert(1))', '![a" onerror="alert(1)](https://x/y.png)', '`<b>`', '- <svg onload=1>', '| <i> | b |', '![x](javascript:1)', '[<b>](https://a.b/"onclick="x)'])
    assert.doesNotMatch(S.slideHtml(S.parse(t)[0], 0, 1).replace(/<\/?(div|section|span|h1|p|code|ul|li|a|figure|img|table|tr|th|td)( class="[\w ]+"| style="[^"]*"| href="https?:[^"]*"| src="https:[^"]*"| alt="[^"]*"| target="_blank"| rel="noopener")*>/g, ''), /<|javascript:[^)]*"/, t);
  assert.match(one('[site](https://a.b/c?d=1&e=2)'), /href="https:\/\/a\.b\/c\?d=1&amp;e=2"/); assert.match(S.parse('![A cat](picture-1)', (n) => (n === 'picture-1' ? 'data:image/png;base64,AA' : ''))[0].columns[0], /<img src="data:image\/png;base64,AA" alt="A cat">/); assert.match(one('![A](gone)'), /Picture not found: gone/);
});

test('Slides from text: the saved file stands alone and its player is complete', () => {
  const html = S.deckFile(S.parse(S.EXAMPLE), 'night', 'A <b> & "c"', [1, .85]); assert.match(html, /<title>A &#60;b&#62; &#38; &#34;c&#34;<\/title>/); assert.equal((html.match(/class="frame"/g) || []).length, 6); assert.match(html, /--fit:0\.85/); assert.doesNotMatch(html, /https?:\/\/|<link|<img|import /); assert.equal((html.match(/<\/script>/g) || []).length, 1);
  // No loops of the kind the studio's preview adds a check to: that check would be missing in the saved file.
  const js = S.player.toString() + S.fitSlide.toString(); assert.doesNotMatch(js.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''), /\b(for|while|do)\b\s*[({]/);
  // Played with stand-ins for the page: every point waits its turn, and going back shows them all.
  const el = (later) => { const cls = new Set(); return { hidden: true, later: Array.from({ length: later }, () => ({ classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) }, on: cls })), querySelectorAll() { return this.later; }, querySelector: () => null }; }, frames = [el(0), el(2), el(0)], heard = {};
  const page = { document: { addEventListener: (t, f) => { heard[t] = f; }, removeEventListener: () => { heard.gone = true; } }, window: { addEventListener() {}, removeEventListener() {} } }, seen = [];
  const run = new Function('document', 'window', 'return (' + S.player.toString() + ')')(page.document, page.window), p = run({ querySelectorAll: () => frames, addEventListener() {}, removeEventListener() {} }, { fit: () => 1, changed: (n, c) => seen.push(n + '/' + c) }), key = (k) => heard.keydown({ key: k, target: {}, preventDefault() {} });
  key('ArrowRight'); key('ArrowRight'); key(' '); assert.equal(p.page, 1, 'two points first'); key('ArrowRight'); assert.equal(p.page, 2); key('ArrowRight'); assert.equal(p.page, 2, 'stays on the last'); key('ArrowLeft'); assert.equal(p.page, 1); key('Home'); assert.deepEqual(frames.map((f) => f.hidden), [false, true, true]); key('End'); assert.deepEqual(seen, ['0/3', '1/3', '2/3', '1/3', '0/3', '2/3']); p.stop(); assert.ok(heard.gone);
});

/* ----- colours that can be read ----- */
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; }, contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); }, full = (c) => (c.length === 4 ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c);
test('text can be read: at least 4.5 to 1 on the page and on panels, in every theme', () => {
  for (const id of NEW) for (const m of readFileSync(join(root, 'templates', id, 'styles.css'), 'utf8').matchAll(/:root[^{]*\{([^}]*)\}/g)) {
    const v = Object.fromEntries([...m[1].matchAll(/--([\w-]+):\s*(#[\da-f]{3,6})\b/gi)].map((x) => [x[1], full(x[2])]));
    for (const text of ['text', 'muted', 'in', 'out', 'bad', 'gold']) for (const on of ['bg', 'panel']) if (v[text] && v[on]) assert.ok(contrast(v[text], v[on]) >= 4.5, id + ' --' + text + ' on --' + on + ': ' + contrast(v[text], v[on]).toFixed(2));
    for (const [a, b] of [['on-accent', 'accent'], ['on-hot', 'hot']]) if (v[a]) assert.ok(contrast(v[a], v[b]) >= 4.5, id + ' ' + a);
  }
  for (const [id, t] of Object.entries(S.THEMES)) for (const bg of t.bg.match(/#[\da-f]{6}/g)) { for (const k of ['text', 'strong', 'soft']) assert.ok(contrast(t[k], bg) >= 4.5, id + ' ' + k + ' on ' + bg + ': ' + contrast(t[k], bg).toFixed(2)); assert.ok(contrast(t.ink, t.strong) >= 4.5, id + ' ink'); }
});
