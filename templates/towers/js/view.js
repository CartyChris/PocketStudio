// Draws the map, the towers and the monsters with plain shapes. cell is the size of a square in pixels.
import { GRID, PATH, TOWERS, FOES } from './config.js';
import { isPath, stats, canBuild, towerAt } from './game.js';

const noise = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5; return n - Math.floor(n); };
export function layout(W, H) { const cell = Math.max(12, Math.floor(Math.min(W / GRID.w, H / GRID.h))); return { cell, ox: Math.round((W - cell * GRID.w) / 2), oy: Math.round((H - cell * GRID.h) / 2) }; }

export function draw(g, W, H, s, ui) {
  const { cell, ox, oy } = layout(W, H), X = (x) => ox + (x + .5) * cell, Y = (y) => oy + (y + .5) * cell;
  const disc = (x, y, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(X(x), Y(y), r * cell, 0, 7); g.fill(); };
  g.fillStyle = '#1c2415'; g.fillRect(0, 0, W, H); g.save(); g.beginPath(); g.rect(ox, oy, cell * GRID.w, cell * GRID.h); g.clip();
  for (let y = 0; y < GRID.h; y++) for (let x = 0; x < GRID.w; x++) {
    g.fillStyle = (x + y) % 2 ? '#5f8a35' : '#66923a'; g.fillRect(ox + x * cell, oy + y * cell, cell, cell); if (isPath(x, y)) continue;
    const n = noise(x, y); g.strokeStyle = 'rgba(30,60,15,.35)'; g.lineWidth = 1.5;
    if (n > .55 && !towerAt(s, x, y)) for (let i = 0; i < 3; i++) { const gx = ox + (x + .2 + noise(x + i, y) * .6) * cell, gy = oy + (y + .3 + noise(x, y + i) * .5) * cell; g.beginPath(); g.moveTo(gx, gy); g.lineTo(gx - 2, gy - cell * .1); g.moveTo(gx, gy); g.lineTo(gx + 2, gy - cell * .12); g.stroke(); }
  }
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (const [w, c] of [[.86, '#8a6a3c'], [.74, '#cfa86a']]) { g.strokeStyle = c; g.lineWidth = w * cell; g.beginPath(); PATH.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.stroke(); }
  // The hill you hold, at the end of the path.
  const [hx, hy] = PATH[PATH.length - 1]; disc(hx, hy, .48, '#3f6212'); disc(hx, hy - .06, .4, '#84cc16');
  g.strokeStyle = '#3b2a14'; g.lineWidth = Math.max(2, cell * .06); g.beginPath(); g.moveTo(X(hx), Y(hy)); g.lineTo(X(hx), Y(hy - .62)); g.stroke(); g.fillStyle = s.lives > 5 ? '#fcd34d' : '#ef4444'; g.beginPath(); g.moveTo(X(hx), Y(hy - .62)); g.lineTo(X(hx + .38), Y(hy - .48)); g.lineTo(X(hx), Y(hy - .34)); g.fill();
  const at = ui.cursor, own = at && towerAt(s, at.x, at.y);
  const ring = (x, y, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(X(x), Y(y), r * cell, 0, 7); g.fill(); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1.5; g.stroke(); };
  if (own) ring(at.x, at.y, stats(own).range, 'rgba(255,255,255,.14)');
  else if (at && ui.preview && canBuild(s, at.x, at.y)) ring(at.x, at.y, TOWERS[ui.preview].levels[0].range, 'rgba(255,255,255,.14)');
  for (const t of s.towers) drawTower(g, X(t.x), Y(t.y), cell, t);
  if (at) { g.strokeStyle = canBuild(s, at.x, at.y) || own ? '#fff' : '#fca5a5'; g.lineWidth = 3; g.strokeRect(ox + at.x * cell + 2, oy + at.y * cell + 2, cell - 4, cell - 4); }
  for (const f of [...s.foes].sort((a, b) => a.y - b.y)) drawFoe(g, X(f.x), Y(f.y), cell, f, ui.calm ? 0 : s.time);
  for (const t of s.towers) if (t.kind === 'lens' && t.target) { const f = s.foes.find((o) => o.id === t.target); if (f) { const hot = Math.min(1, t.held / 2); g.strokeStyle = 'rgba(253,224,71,.45)'; g.lineWidth = cell * (.08 + hot * .14); g.beginPath(); g.moveTo(X(t.x), Y(t.y) - cell * .3); g.lineTo(X(f.x), Y(f.y)); g.stroke(); g.strokeStyle = '#fffbeb'; g.lineWidth = Math.max(1.5, cell * .05); g.stroke(); } }
  for (const p of s.shots) { if (p.kind === 'stone') disc(p.x, p.y, .08, '#1c1917'); else { const up = Math.sin(Math.PI * (1 - Math.max(0, p.left) / .7)); disc(p.x, p.y, .08, 'rgba(0,0,0,.3)'); disc(p.x, p.y - up * .9, .12, '#0f172a'); } }
  for (const e of ui.sparks) {
    const k = e.age / e.long; g.globalAlpha = 1 - k;
    if (e.t === 'boom') disc(e.x, e.y, e.r * (ui.calm ? .9 : .4 + k * .6), 'rgba(251,146,60,.65)');
    if (e.t === 'chill') { g.strokeStyle = '#e0f2fe'; g.lineWidth = 2; g.beginPath(); g.arc(X(e.x), Y(e.y), cell * (ui.calm ? 1.2 : .4 + k * 1.3), 0, 7); g.stroke(); }
    if (e.t === 'kill') { g.fillStyle = '#fcd34d'; g.font = '800 ' + Math.round(cell * .32) + 'px system-ui'; g.textAlign = 'center'; g.strokeStyle = '#1c1917'; g.lineWidth = 3; const ty = Y(e.y - (ui.calm ? .3 : k * .7)); g.strokeText('+' + FOES[e.kind].gold, X(e.x), ty); g.fillText('+' + FOES[e.kind].gold, X(e.x), ty); }
    if (e.t === 'leak') disc(hx, hy, .7, 'rgba(239,68,68,.6)');
    g.globalAlpha = 1;
  }
  g.restore();
}
function drawTower(g, x, y, c, t) {
  const color = TOWERS[t.kind].color, box = (a, b, w, h, f) => { g.fillStyle = f; g.fillRect(x + a * c, y + b * c, w * c, h * c); }, ball = (a, b, r, f) => { g.fillStyle = f; g.beginPath(); g.arc(x + a * c, y + b * c, r * c, 0, 7); g.fill(); };
  ball(0, .08, .42, 'rgba(0,0,0,.25)'); ball(0, .02, .38, '#a8a29e'); ball(0, -.02, .33, '#d6d3d1');
  if (t.kind === 'frost') { ball(0, -.02, .26, '#0369a1'); ball(-.05, -.08, .17, '#7dd3fc'); ball(-.09, -.12, .06, '#f0f9ff'); }
  else if (t.kind === 'lens') { box(-.05, -.35, .1, .38, '#78716c'); ball(0, -.32, .2, '#a16207'); ball(0, -.32, .15, '#fde047'); ball(-.05, -.37, .05, '#fffbeb'); }
  else { g.save(); g.translate(x, y - c * .04); g.rotate(t.look || 0); if (t.kind === 'mortar') { g.fillStyle = '#1e293b'; g.fillRect(-c * .12, -c * .15, c * .46, c * .3); g.fillStyle = color; g.beginPath(); g.arc(-c * .04, 0, c * .2, 0, 7); g.fill(); } else { g.strokeStyle = color; g.lineWidth = c * .09; g.beginPath(); g.moveTo(-c * .22, 0); g.lineTo(c * .06, 0); g.lineTo(c * .28, -c * .17); g.moveTo(c * .06, 0); g.lineTo(c * .28, c * .17); g.stroke(); g.strokeStyle = '#1c1917'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(c * .28, -c * .17); g.lineTo(c * .04, 0); g.lineTo(c * .28, c * .17); g.stroke(); } g.restore(); }
  for (let i = 0; i <= t.level; i++) ball((i - t.level / 2) * .17, .34, .065, '#fcd34d');
}
function drawFoe(g, x, y, c, f, time) {
  const k = FOES[f.kind], r = k.size * c, bob = Math.sin(time * 9 * k.speed + f.id) * c * .04; y += bob;
  const ball = (a, b, q, col) => { g.fillStyle = col; g.beginPath(); g.arc(x + a, y + b, q, 0, 7); g.fill(); };
  g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(x, y + r * .9 - bob, r * .9, r * .35, 0, 0, 7); g.fill();
  ball(0, 0, r, k.color); if (f.kind === 'shell') { g.strokeStyle = '#d6d3d1'; g.lineWidth = r * .22; g.beginPath(); g.arc(x, y, r * .75, Math.PI, 0); g.stroke(); } if (k.heals) { g.fillStyle = '#fff'; g.fillRect(x - r * .12, y - r * .95, r * .24, r * .7); g.fillRect(x - r * .35, y - r * .72, r * .7, r * .24); }
  if (f.kind === 'giant') { g.fillStyle = '#fde68a'; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * r * .45, y - r * .8); g.lineTo(x + s * r * .95, y - r * 1.4); g.lineTo(x + s * r * .85, y - r * .5); g.fill(); } }
  for (const s of [-1, 1]) { ball(s * r * .35, r * .1, r * .24, '#fff'); ball(s * r * .35 + (f.dx || 0) * r * .08, r * .14, r * .12, '#111'); }
  if (f.slow) { g.strokeStyle = '#7dd3fc'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r + 2, 0, 7); g.stroke(); }
  if (f.hp < f.max) { g.fillStyle = '#1c1917'; g.fillRect(x - r, y - r - 7, r * 2, 4); g.fillStyle = f.hp / f.max > .4 ? '#a3e635' : '#f87171'; g.fillRect(x - r, y - r - 7, r * 2 * Math.max(0, f.hp / f.max), 4); }
}
