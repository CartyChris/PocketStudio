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
const NEW = ['roguelike', 'budget'];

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
