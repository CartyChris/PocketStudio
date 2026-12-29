// Draws the race. The road is a stack of flat strips, painted from far to near, each a little lower and wider than the
// one behind it. Bends slide the strips sideways, hills move them up and down. That is the whole trick.
import { SEGMENT, LIGHT } from './config.js';
import { ghostAt } from './race.js';
import { ahead, pieceAt, wrap } from './track.js';

const FAR = 170, LENS = .84, EYE = 1000, ROAD = 2000, CAR_AHEAD = EYE * LENS;   // how many strips, and where the camera hangs

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, k) => { const x = hex(a), y = hex(b); return 'rgb(' + x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(',') + ')'; };
/** The colours at a moment of the race: 0 is the start in daylight, 1 the end at night. */
export function lightAt(t) {
  const p = Math.max(0, Math.min(1, t)) * (LIGHT.length - 1), i = Math.min(LIGHT.length - 2, Math.floor(p)), k = p - i, a = LIGHT[i], b = LIGHT[i + 1], out = {};
  for (const key in a) out[key] = Array.isArray(a[key]) ? a[key].map((c, n) => mix(c, b[key][n], k)) : typeof a[key] === 'string' ? mix(a[key], b[key], k) : a[key] + (b[key] - a[key]) * k;
  return out;
}
const noise = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };   // the same "random" number for the same place

function drawCar(g, x, y, w, color, dark, o = {}) {
  const h = w * .52, r = (a, b, c, d) => g.fillRect(x + a * w, y - h * b, c * w, h * d);
  g.globalAlpha = o.alpha ?? 1;
  g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(x, y, w * .54, h * .13, 0, 0, 7); g.fill();
  g.fillStyle = '#0b0d14'; r(-.46, .28, .17, .28); r(.29, .28, .17, .28);                       // wheels
  const lean = (o.steer || 0) * w * .05;
  g.fillStyle = dark; g.beginPath(); g.moveTo(x - w * .33 + lean, y - h * .62); g.lineTo(x - w * .24 + lean * 2, y - h); g.lineTo(x + w * .24 + lean * 2, y - h); g.lineTo(x + w * .33 + lean, y - h * .62); g.fill();
  g.fillStyle = 'rgba(186,230,253,.55)'; g.beginPath(); g.moveTo(x - w * .27 + lean, y - h * .65); g.lineTo(x - w * .2 + lean * 2, y - h * .94); g.lineTo(x + w * .2 + lean * 2, y - h * .94); g.lineTo(x + w * .27 + lean, y - h * .65); g.fill();
  g.fillStyle = color; g.beginPath(); g.roundRect ? g.roundRect(x - w * .5, y - h * .68, w, h * .5, h * .1) : g.rect(x - w * .5, y - h * .68, w, h * .5); g.fill();
  g.fillStyle = dark; r(-.5, .32, 1, .12);
  g.fillStyle = o.brake ? '#ff5a5a' : '#a11226'; r(-.45, .58, .16, .13); r(.29, .58, .16, .13);
  if (o.night > .3) { g.fillStyle = 'rgba(255,60,60,' + (o.brake ? .5 : .22) * o.night + ')'; for (const s of [-.37, .37]) { g.beginPath(); g.arc(x + s * w, y - h * .52, w * .16, 0, 7); g.fill(); } }
  g.fillStyle = '#e5e7eb'; r(-.11, .5, .22, .14);
  g.globalAlpha = 1;
}
function drawTree(g, x, y, s, L) { g.fillStyle = mix('#4a3322', '#0c0a12', L.dark); g.fillRect(x - s * .04, y - s * .3, s * .08, s * .3); for (const [k, w] of [[.2, .34], [.45, .27], [.7, .18]]) { g.fillStyle = mix(k > .4 ? '#2f7d43' : '#276a39', '#0b1a18', L.dark); g.beginPath(); g.moveTo(x - s * w, y - s * k); g.lineTo(x, y - s * (k + .45)); g.lineTo(x + s * w, y - s * k); g.fill(); } }
function drawHouse(g, x, y, s, L, n) {
  const w = s * (.7 + noise(n) * .5), h = s * (.8 + noise(n + 1) * 1.3); g.fillStyle = mix(['#8d99ae', '#b08968', '#7c8fa3'][n % 3], '#0d1026', L.dark); g.fillRect(x - w / 2, y - h, w, h);
  if (w < 14) return; const cols = 4, rows = 6;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const on = noise(n * 31 + i * 7 + j) < .15 + L.dark * .5; g.fillStyle = on && L.dark > .15 ? '#fcd34d' : 'rgba(15,23,42,.45)'; g.fillRect(x - w / 2 + w * (.12 + i * .21), y - h * (.94 - j * .15), w * .12, h * .08); }
}
function drawLamp(g, x, y, s, L, side) {
  g.strokeStyle = mix('#4b5563', '#1f2937', L.dark); g.lineWidth = Math.max(1, s * .035); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - s); g.lineTo(x - side * s * .28, y - s * 1.04); g.stroke();
  if (L.dark > .1) { g.fillStyle = 'rgba(253,230,138,' + L.dark * .3 + ')'; g.beginPath(); g.arc(x - side * s * .28, y - s, s * .2, 0, 7); g.fill(); } g.fillStyle = L.dark > .1 ? '#fef3c7' : '#d1d5db'; g.fillRect(x - side * s * .28 - s * .06, y - s * 1.03, s * .12, s * .05);
}
function drawSign(g, x, y, s, right) {   // an arrow board on the outside of a sharp bend
  g.fillStyle = '#1f2937'; g.fillRect(x - s * .03, y - s * .5, s * .06, s * .5); g.fillStyle = '#facc15'; g.fillRect(x - s * .28, y - s * .9, s * .56, s * .42);
  g.strokeStyle = '#111827'; g.lineWidth = Math.max(1, s * .08); const d = right ? 1 : -1; g.beginPath(); g.moveTo(x - d * s * .08, y - s * .82); g.lineTo(x + d * s * .1, y - s * .69); g.lineTo(x - d * s * .08, y - s * .56); g.stroke();
}

export function draw(g, W, H, r, o) {
  const { track } = r, L = lightAt(o.light), U = Math.min(W / 2, H * .62), horizon = H * .46, here = pieceAt(track, r.z), part = wrap(r.z, track.length) / SEGMENT % 1;
  const ground = here.y0 + (here.y1 - here.y0) * part, eyeY = ground + EYE;
  // Sky, sun or moon, stars, and two rows of hills that slide with the bends.
  const sky = g.createLinearGradient(0, 0, 0, horizon * 1.15); sky.addColorStop(0, L.sky[0]); sky.addColorStop(1, L.sky[1]); g.fillStyle = sky; g.fillRect(0, 0, W, H);
  if (L.dark > .3) { g.fillStyle = 'rgba(255,255,255,' + (L.dark - .3) + ')'; for (let i = 0; i < 70; i++) g.fillRect(((noise(i) * W * 1.4 + o.turn * 60) % W + W) % W, noise(i + 99) * horizon * .8, 1.6, 1.6); }
  const low = o.light < .5; g.fillStyle = low ? '#fff3c4' : '#e2e8f0'; g.beginPath(); g.arc(((W * .7 + o.turn * 60) % (W * 1.2) + W * 1.2) % (W * 1.2) - W * .1, low ? horizon * (.25 + o.light * 1.3) : horizon * .28, U * (low ? .13 : .08), 0, 7); g.fill();
  for (const [far, tall, tone] of [[90, .2, .45], [170, .13, 0]]) { g.fillStyle = tone ? L.fog : L.hill; g.globalAlpha = tone ? .55 : 1; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W + 20; x += 20) { const k = (x - o.turn * far) / (U * 1.1); g.lineTo(x, horizon + 4 - H * tall * (.5 + .3 * Math.sin(k) + .2 * Math.sin(k * 2.3 + far))); } g.lineTo(W, H); g.fill(); g.globalAlpha = 1; }
  // Where every strip lands on the screen.
  const strips = []; let x = 0, dx = -here.bend * part;
  for (let i = -3; i < FAR; i++) {                        // three strips beside and behind the car fill the bottom of the picture
    const p = track.pieces[(here.index + i + track.pieces.length) % track.pieces.length], z1 = (i - part) * SEGMENT + CAR_AHEAD, z2 = z1 + SEGMENT;
    const at = (z, y, cx) => { const s = LENS / Math.max(60, z); return { x: W / 2 + s * (cx - r.x * ROAD) * U, y: horizon - s * (y - eyeY) * H * .5, w: s * ROAD * U }; };
    strips.push({ p, i, a: at(z1, p.y0, x), b: at(z2, p.y1, i < 0 ? 0 : x + dx) }); if (i >= 0) { x += dx; dx += p.bend; }
  }
  // Which cars stand on which strip.
  const on = {}; const put = (z, c) => { const d = ahead(wrap(r.z, track.length), z, track.length); const n = Math.floor(d / SEGMENT + part); if (d > -60 && n >= 0 && n < FAR) (on[n] ||= []).push({ ...c, k: (d / SEGMENT + part) % 1 }); };
  for (const t of r.traffic) put(t.z, { x: t.x, color: t.color, dark: '#1f2937' });
  const gh = o.ghost && ghostAt(r.ghost, r.lapTime); if (gh) put(gh.z, { x: gh.x, color: '#e0f2fe', dark: '#7dd3fc', alpha: .45 });
  const strip = (color, a, b, ka, kb, side) => { g.fillStyle = color; g.beginPath(); g.moveTo(a.x + a.w * (side + ka[0]), a.y); g.lineTo(a.x + a.w * (side + ka[1]), a.y); g.lineTo(b.x + b.w * (side + kb[1]), b.y); g.lineTo(b.x + b.w * (side + kb[0]), b.y); g.fill(); };
  for (let n = strips.length - 1; n >= 0; n--) {
    const { p, i, a, b } = strips[n], band = (p.index / 4 | 0) % 2, mist = Math.max(0, i / FAR - .35) * 1.3;
    if (a.y > b.y) {                                       // a strip that faces away from you, behind a hill, is not drawn
      const top = Math.floor(b.y), tall = Math.ceil(a.y) - top + 1;
      g.fillStyle = L.grass[band]; g.fillRect(0, top, W, tall);
      strip(L.edge[band], a, b, [-1.1, 1.1], [-1.1, 1.1], 0); strip(L.road[band], a, b, [-1, 1], [-1, 1], 0);
      if (band) for (const s of [-.333, .333]) strip(L.line, a, b, [-.012, .012], [-.012, .012], s);
      if (p.index < 4) strip((p.index % 2) ? '#111827' : '#f9fafb', a, b, [-1, 1], [-1, 1], 0);   // the line
      if (mist) { g.globalAlpha = Math.min(.9, mist); g.fillStyle = L.fog; g.fillRect(0, top, W, tall); g.globalAlpha = 1; }
    }
    const size = a.w * .9, k = p.index;
    if (i > 1) {
      if (Math.abs(p.bend) > 2.4 && k % 10 === 0) drawSign(g, a.x - Math.sign(p.bend) * a.w * 1.3, a.y, size * .5, p.bend > 0);
      else if (o.scenery === 'city' && k % 26 === 0) { const s = (k / 26) % 2 ? 1 : -1; drawLamp(g, a.x + s * a.w * 1.22, a.y, size, L, s); }
      if (o.scenery === 'city' ? k % 9 === 4 : k % 5 === 2) { const s = noise(k) < .5 ? -1 : 1, sx = a.x + s * a.w * (1.75 + noise(k + 5) * 2.4); if (sx > -size * 2 && sx < W + size * 2) (o.scenery === 'city' && noise(k + 8) < .7 ? (sx2) => drawHouse(g, sx2, a.y, size * 1.3, L, k) : (sx2) => drawTree(g, sx2, a.y, size * (.8 + noise(k + 3) * .5), L))(sx); }
    }
    for (const c of on[i] || []) { const w = a.w + (b.w - a.w) * c.k, cx = a.x + (b.x - a.x) * c.k, cy = a.y + (b.y - a.y) * c.k; if (w > 4) drawCar(g, cx + c.x * w, cy, w * .32, c.color, c.dark, { alpha: c.alpha, night: L.dark }); }
  }
  // Night falls over everything, and your headlights cut a cone into it.
  const mw = LENS / CAR_AHEAD * ROAD * U, my = horizon + LENS / CAR_AHEAD * EYE * H * .5, cy = Math.min(H - 8, my);
  if (L.dark > .1) {
    const n = g.createLinearGradient(0, horizon, 0, H); n.addColorStop(0, 'rgba(4,6,20,' + L.dark * .5 + ')'); n.addColorStop(1, 'rgba(4,6,20,' + L.dark * .15 + ')'); g.fillStyle = n; g.fillRect(0, horizon, W, H - horizon);
    const c = g.createLinearGradient(0, cy, 0, horizon); c.addColorStop(0, 'rgba(254,243,199,0)'); c.addColorStop(.25, 'rgba(254,243,199,' + L.dark * .2 + ')'); c.addColorStop(1, 'rgba(254,243,199,0)'); g.fillStyle = c; g.beginPath(); g.moveTo(W / 2 - mw * .13, cy); g.lineTo(W / 2 - U * .75, horizon); g.lineTo(W / 2 + U * .75, horizon); g.lineTo(W / 2 + mw * .13, cy); g.fill();
  }
  const shake = o.calm ? 0 : (Math.abs(r.x) > 1 ? 3 : .8) * (r.speed / 12000) * Math.sin(o.now / 22);
  if (r.slip && !o.calm) { g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; for (let i = 0; i < 8; i++) { const sx = W / 2 + (noise(i + (o.now / 60 | 0)) - .5) * mw * .9; g.beginPath(); g.moveTo(sx, cy - mw * .3 * noise(i + 3)); g.lineTo(sx + (sx - W / 2) * .15, cy); g.stroke(); } }
  drawCar(g, W / 2, cy + shake, mw * .32, r.car.color, r.car.dark, { steer: r.steer, brake: o.brake, night: L.dark });
}
