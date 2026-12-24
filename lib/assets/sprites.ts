// Original pixel art for PocketStudio (CC0). Every sprite is rows of hex digits on the 16-colour palette of pocket.h
// ('.' is see-through), so the same art goes to C, assembly, PNG and HTML. Variety comes from mirroring, recolouring and
// small painters instead of hundreds of typed grids.
export interface Art { name: string; tags: string[]; w: number; h: number; frames: string[][]; /** Frames per second that look right. */ fps: number; /** Repeats without a seam. */ tile?: boolean }

/** The colours pk_init() loads, as 0xRRGGBB (15-bit values widened to 24 bits). */
export const PALETTE16: number[] = [[1, 1, 3], [4, 6, 13], [12, 4, 12], [1, 13, 7], [17, 9, 5], [9, 9, 11], [21, 22, 24], [31, 31, 30], [29, 6, 9], [31, 18, 3], [31, 28, 7], [8, 27, 8], [5, 19, 31], [17, 13, 24], [31, 15, 21], [31, 24, 18]]
  .map(([r, g, b]) => (((r << 3) | (r >> 2)) << 16) | (((g << 3) | (g >> 2)) << 8) | ((b << 3) | (b >> 2)));
export const COLOR_NAMES = ['black', 'navy', 'plum', 'forest', 'brown', 'slate', 'silver', 'white', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'pink', 'skin'];

export const mirrorX = (r: string[]): string[] => r.map((s) => [...s].reverse().join(''));
export const flipY = (r: string[]): string[] => r.slice().reverse();
export const rotate = (r: string[]): string[] => Array.from({ length: r[0].length }, (_, x) => r.map((s) => s[x]).reverse().join(''));
/** recolor(rows, '8C9A'): red becomes blue, orange becomes yellow. */
export const recolor = (r: string[], map: string): string[] => r.map((s) => [...s].map((c) => { for (let i = 0; i < map.length; i += 2) if (map[i] === c) return map[i + 1]; return c; }).join(''));
const shift = (r: string[], dx: number, dy: number): string[] => r.map((_, y) => [...r[0]].map((_c, x) => r[y - dy]?.[x - dx] ?? '.').join(''));
/** Left half typed, right half mirrored. */
const M = (s: string): string[] => s.trim().split(/\s+/).map((l) => l + [...l].reverse().join(''));
const R = (s: string): string[] => s.trim().split(/\s+/);
/** Four-frame walk for a front view: one leg lifts while the body dips, then the other. */
function walk(r: string[], leg = 14): string[][] {
  const w = r[0].length, half = w / 2;
  const step = r.map((s, y) => (y < leg - 1 ? s : (y + 1 < r.length ? r[y + 1].slice(0, half) : '.'.repeat(half)) + s.slice(half)));
  return [r, step, r, mirrorX(step)];
}
const bob = (r: string[]): string[][] => [r, shift(r, 0, 1)];

class Paint {
  g: string[][];
  constructor(public w: number, public h: number, fill = '.') { this.g = Array.from({ length: h }, () => new Array(w).fill(fill)); }
  px(x: number, y: number, c: string): this { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.g[y][x] = c; return this; }
  rect(x: number, y: number, w: number, h: number, c: string): this { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c); return this; }
  disc(cx: number, cy: number, rx: number, ry: number, c: string): this { for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) this.g[y][x] = c; return this; }
  line(x0: number, y0: number, x1: number, y1: number, c: string): this { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let i = 0; i <= n; i++) this.px(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c); return this; }
  outline(c = '0'): this { const o = this.g.map((r) => r.slice()); for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (o[y][x] === '.' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => (o[y + b]?.[x + a] ?? '.') !== '.')) this.g[y][x] = c; return this; }
  each(f: (x: number, y: number, c: string) => string): this { for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.g[y][x] = f(x, y, this.g[y][x]); return this; }
  rows(): string[] { return this.g.map((r) => r.join('')); }
}
const P = (w: number, h = w, fill = '.') => new Paint(w, h, fill);
const rnd = (x: number, y: number, s = 0) => { let n = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(s + 1, 974711); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
/** Seamless stones: distance to the two nearest of k points on a torus. */
function cells(n: number, k: number, seed: number, t = 0): { edge: number; id: number }[][] {
  const pts = Array.from({ length: k }, (_, i) => [rnd(i, 1, seed) * n + Math.sin(t + i) * n * .06, rnd(i, 2, seed) * n + Math.cos(t + i * 2) * n * .06]);
  const d = (a: number, b: number) => { const v = Math.abs(a - b) % n; return Math.min(v, n - v); };
  return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_x, x) => { const s = pts.map((p, id) => ({ id, d: Math.hypot(d(x, p[0]), d(y, p[1])) })).sort((a, b) => a.d - b.d); return { id: s[0].id, edge: s[1].d - s[0].d }; }));
}

export const ART: Art[] = [];
const add = (name: string, tags: string, frames: string[][], fps = 8, tile = false) => ART.push({ name, tags: tags.split(' '), w: frames[0][0].length, h: frames[0].length, frames, fps, ...(tile ? { tile } : {}) });
/** The same drawing in other colours: variants('slime', { red: 'B832' }). */
const variants = (base: string, v: Record<string, string>) => { const a = ART.find((x) => x.name === base)!; for (const [k, map] of Object.entries(v)) add(base + '-' + k, a.tags.join(' ') + ' ' + k, a.frames.map((f) => recolor(f, map)), a.fps, a.tile); };

// ---- characters (front view, 16x16) ----
add('hero', 'character player person walk adventurer', walk(M(`........ .....000 ....0999 ...09999 ...09999 ...09FFF ...0F0FF ...0FFFF ....0FFE ..00CCCC .0CC0CCC .0FF0CCC ..000AAA ...01111 ...0110. ...0440.`)));
variants('hero', { red: 'C8', green: 'CB94', violet: 'CD92' });
add('knight', 'character player armor walk soldier', walk(M(`......08 .....088 ....0066 ...06667 ..066666 ..060000 ..0600A0 ..066666 ...05555 .0066666 06606667 0560666C .00055AA ...06666 ...0660. ...0550.`)));
variants('knight', { gold: '6A598C', dark: '6275C8' });
add('wizard', 'character player magic mage walk', walk(M(`.......0 ......0D .....0DD .....0DA ....0DDD ...0DDDD .0022222 0DDDDDDD .00F0FFF ...0FFFF ..007777 .0D07777 0DD0D777 0FF0DD77 .000DDDD ...04400`), 15));
variants('wizard', { red: 'D8', blue: 'DC21', green: 'DB23' });
add('robot', 'character enemy machine walk', walk(M(`.......8 .......0 ...00000 ..066666 ..06CCCC ..06C07C ..06CCCC ..066666 ...00000 .0055555 0660566A 0560566A .0005555 ...00000 ...0660. ..00550.`)));
variants('robot', { red: '688264C8', gold: '6A59CB' });
add('astronaut', 'character player space walk', walk(M(`........ ....0000 ...07777 ..077777 ..070000 ..070C7C ..070CCC ..070000 ...07777 .0066666 077077C8 067077AB .0007777 ...07777 ...0660. ...0550.`)));
variants('astronaut', { orange: '7969' });
add('ninja', 'character player enemy walk stealth', walk(M(`........ ....0000 ...01111 ..011111 ..011111 ..088888 ..01FFFF ..01F0FF ..011111 ...00111 .0110111 .0FF0888 ..000111 ...01111 ...0110. ...0000.`)));
variants('ninja', { red: '1885', white: '178C' });
add('skeleton', 'character enemy undead walk', walk(M(`....0000 ...07777 ..077777 ..070077 ..070077 ..077770 ...07777 ...07070 ....0000 ..007777 .0700700 .0600777 ..070007 ...00777 ...0770. ...0660.`)));
add('villager', 'character npc person walk', walk(M(`........ ....0000 ...04444 ..044444 ..04FFFF ..0FF0FF ..0FFFFF ...0FFEE ....0FFF ..00BBBB .0BB0BBB .0FF0BBB ..000BBB ...04444 ...0440. ...0220.`)));
variants('villager', { red: 'B84A', blue: 'BC42', elder: 'BD47' });
add('princess', 'character npc person royal walk', walk(M(`......0A ....0AAA ...09999 ..099999 ..09FFFF ..09F0FF ..09FFFF ..099FEE ..090FFF ..00EEEE .0FF0EEE .00F0EEE ..00EEEE .00EEEEE .0EEEEEE ..000000`), 15));
add('zombie', 'character enemy undead walk', walk(M(`........ ....0000 ...03333 ..033BBB ..03BBBB ..0B70BB ..0BBBBB ..0BB000 ...0BBBB .0DD0DDD 0BB0DDDD 0B00D0DD .0.0DDDD ...05555 ...0550. ...0330.`)));
const slime = M(`........ ........ ........ ........ .....000 ...00BBB ..0B77BB .0BB7BBB .0BBBBBB 0BBB00BB 0BBB00BB 0BBBBBBB 0BBBBB00 03BBBBBB .0333333 ..000000`);
const flat = M(`........ ........ ........ ........ ........ ........ ........ ....0000 ..00BBBB .0B77BBB 0BBB00BB 0BBB00BB 0BBBBB00 03BBBBBB 03333333 .0000000`);
add('slime', 'character enemy monster blob hop', [slime, flat, slime, shift(slime, 0, -3)], 6);
variants('slime', { red: 'B832', blue: 'BC31', gold: 'BA39', violet: 'BD32' });
const batUp = M(`........ 0....... 00...... 020..... 0220.0.0 02220020 02222022 .0222222 .0022822 ...02222 ....0272 .....022 ......00 ........ ........ ........`);
const batDn = M(`........ ........ ........ ........ .....0.0 ....0020 ..000222 .0222222 02222822 02220222 0220.072 020...02 00.....0 0....... ........ ........`);
add('bat', 'character enemy monster fly', [batUp, batDn], 8);
variants('bat', { red: '288A', blue: '21' });
const ghost = M(`........ .....000 ...00777 ..077777 ..077777 .0777007 .0777007 .0777777 .0776677 .0777700 .0777777 .0777777 .0777777 .0770777 .000.077 ......00`);
add('ghost', 'character enemy undead float', [ghost, shift(ghost, 0, -1), ghost, shift(ghost, 1, 0)], 5);
variants('ghost', { green: '7B63', pink: '7E68', blue: '7C61' });
const dragon = R(`.........00..... ........08800... ..00...0088880.. .0880.08898870.. .08880088889880. 0889880888800880 0899888088888880 089.9980888.0000 .0..099888880... .00.0889AAA80... .080889AAAA80... .0888899AAA80... ..08888999880... ...0888008880... ...0880..0880... ...0000..0000...`);
add('dragon', 'character enemy boss monster', [dragon, shift(dragon, 0, 1)].map((f) => f.slice()), 4);
variants('dragon', { green: '8B9A', blue: '8C97', dark: '8298' });
const spider = M(`........ .0....0. 0.0..0.0 0..00..0 ..0.0022 00.00222 ..002222 0.022882 .0022222 ..002222 .0.00222 0.0..002 0.0.0.00 .0..0... .....0.. ........`);
add('spider', 'character enemy monster crawl', [spider, spider.map((r, y) => (y > 7 && y < 14 ? shift([r], 0, 0)[0].replace(/^(.)(.{14})(.)$/, '.$2.') : r))], 6);
variants('spider', { green: '2384', red: '288A' });
const fish = P(16).disc(8, 8, 6, 4, '9').each((x, y, c) => (c === '9' && (x === 7 || x === 10) ? '7' : c)).line(0, 4, 2, 7, '9').line(0, 12, 2, 9, '9').rect(0, 5, 2, 7, '9').line(6, 3, 9, 3, '8').line(7, 2, 9, 2, '8').rect(12, 6, 2, 2, '7').px(13, 7, '0').outline().rows();
add('fish', 'character animal water swim', [fish, fish.map((r) => (r.slice(0, 1) === '0' ? '.' : '.') + r.slice(1))], 5);
variants('fish', { blue: '9C8D', green: '9B83', pink: '9E8D' });
const bird = (up: boolean) => { const p = P(16).disc(8, 9, 5, 4, 'C').disc(11, 6, 3, 3, 'C').disc(8, 11, 3, 2, '7').rect(14, 6, 2, 2, '9').px(12, 5, '7').px(12, 6, '0').rect(1, 8, 3, 2, '1'); if (up) p.line(4, 2, 8, 8, '1').line(5, 2, 9, 8, '1').line(6, 3, 9, 7, '1'); else p.line(5, 9, 6, 13, '1').line(6, 9, 7, 13, '1').line(7, 8, 8, 12, '1'); return p.outline().rows(); };
add('bird', 'character animal fly', [bird(true), bird(false)], 8);
variants('bird', { red: 'C812', yellow: 'CA19' });
const cat = (s: number) => P(16).disc(7, 10, 5, 3, '9').disc(11, 7, 3, 3, '9').line(9, 3, 9, 5, '9').line(13, 3, 13, 5, '9').line(1, 4 + s, 2, 9, '9').rect(3 + s, 12, 2, 3, '9').rect(9 - s, 12, 2, 3, '9').px(10, 6, '0').px(13, 6, '0').px(12, 8, 'E').line(5, 8, 5, 10, '4').line(7, 8, 7, 10, '4').outline().rows();
add('cat', 'character animal pet walk', [cat(0), cat(1), cat(0), cat(2)], 8);
variants('cat', { grey: '9645', black: '9541' });
add('eye', 'character enemy monster float boss', [0, 1, 0, -1].map((d) => P(16).disc(7.5, 7.5, 6.4, 6.4, '7').disc(7.5 + d * 2, 7.5, 3.2, 3.2, 'C').disc(7.5 + d * 2, 7.5, 1.5, 1.5, '0').px(6 + d * 2, 6, '7').line(2, 4, 4, 5, '8').line(12, 11, 10, 10, '8').outline().rows()), 4);

// ---- vehicles ----
add('ship', 'vehicle player space shooter', [0, 1].map((f) => M(`.......0 ......07 ......07 .....077 .....07C .....07C ....0771 ..0.0777 .080.777 .0800677 .0866677 .0666667 .0677667 .0000660 .....09${f ? 'A' : '9'} ......${f ? '9A' : '.9'}`)).map((r) => r.map((s) => s.replace(/0\.777777\.0/, '0077777700'))), 10);
variants('ship', { red: '78C98A', green: '7BCA6384' });
add('raider', 'vehicle enemy space shooter', [flipY(M(`.......0 ......08 .....088 .....088 .0..0882 .08.088A 08800888 08880888 08888888 08808882 0880.088 080...00 00.....9 ........ ........ ........`))]);
variants('raider', { violet: '8D21', green: '8B23' });
add('ufo', 'vehicle enemy space alien', [0, 1, 2].map((f) => P(16).disc(7.5, 6, 3.6, 3.6, 'C').px(6, 4, '7').px(5, 5, '7').disc(7.5, 9, 7, 2.6, '6').rect(2, 9, 12, 1, '5').each((x, y, c) => (y === 9 && x > 1 && x < 14 && (x + f) % 3 === 0 ? 'A' : c)).outline().rows()), 6);
const car = (c: string) => P(16).rect(4, 1, 8, 14, c).rect(5, 0, 6, 16, c).rect(5, 4, 6, 3, '1').rect(5, 11, 6, 2, '1').px(5, 4, 'C').px(6, 4, 'C').rect(5, 8, 6, 2, '7').rect(3, 3, 1, 3, '0').rect(12, 3, 1, 3, '0').rect(3, 10, 1, 3, '0').rect(12, 10, 1, 3, '0').px(5, 0, 'A').px(10, 0, 'A').px(5, 15, '2').px(10, 15, '2').rows();
add('car', 'vehicle player race road top', [car('8')]); add('car-blue', 'vehicle race road top', [car('C')]); add('car-green', 'vehicle race road top', [car('B')]); add('car-yellow', 'vehicle taxi race road top', [car('A')]);
add('truck', 'vehicle road side', [P(24, 16).rect(1, 2, 14, 10, '6').rect(1, 2, 14, 2, '7').rect(16, 5, 6, 7, '9').rect(18, 6, 3, 3, 'C').rect(1, 11, 21, 1, '5').disc(5, 13, 2, 2, '5').disc(12, 13, 2, 2, '5').disc(19, 13, 2, 2, '5').outline().rows()]);
add('tank', 'vehicle enemy army top', [P(16).rect(1, 2, 3, 13, '5').rect(12, 2, 3, 13, '5').each((x, y, c) => (c === '5' && y % 3 === 0 ? '0' : c)).rect(4, 3, 8, 11, '3').rect(5, 6, 6, 6, 'B').rect(7, 0, 2, 7, '3').rect(7, 8, 2, 2, '3').outline().rows()]);
add('plane', 'vehicle player fly shooter top', [M(`.......0 ......0C ......0C ......0C .....0C7 .000.0C1 0CCC00C1 0CCCCCCC 0888CCCC .0000CCC .....0CC ......0C ....00CC ...0CCCC ...00080 .......0`)]);
add('rocket', 'vehicle space launch', [0, 1].map((f) => M(`.......0 ......08 ......08 .....088 .....077 .....07C .....07C .....077 .....077 ....0077 ...08077 ..088077 ..088077 ..000055 .....0${f ? '9A' : '89'} ......${f ? '9A' : '09'}`)), 10);
add('boat', 'vehicle water sail', [P(16).line(7, 1, 7, 11, '4').each((x, y, c) => (y > 1 && y < 10 && x > 7 && x < 8 + y * .7 ? '7' : y > 3 && y < 10 && x < 7 && x > 7 - y * .5 ? '8' : c)).each((x, y, c) => (y > 10 && y < 15 && x > y - 10 && x < 25 - y ? (y === 11 ? '9' : '4') : c)).outline().rows()]);
add('submarine', 'vehicle water', [P(16).disc(8, 9, 6.5, 3.8, 'A').rect(6, 3, 4, 3, 'A').line(8, 1, 8, 3, '9').px(9, 1, '9').disc(5, 9, 1.2, 1.2, 'C').disc(9, 9, 1.2, 1.2, 'C').rect(3, 11, 10, 1, '9').rect(0, 7, 1, 5, '6').outline().rows()]);
add('helicopter', 'vehicle fly side', [0, 1].map((f) => P(16).disc(10, 9, 4.4, 3.6, 'B').rect(1, 8, 7, 2, '3').rect(1, 6, 2, 3, '3').rect(11, 7, 3, 3, 'C').rect(9, 4, 1, 2, '5').rect(f ? 6 : 3, 3, f ? 7 : 13, 1, '6').rect(7, 14, 7, 1, '5').px(8, 13, '5').px(12, 13, '5').outline().rows()), 12);
add('train', 'vehicle rail side', [P(24, 16).rect(2, 4, 8, 8, '8').rect(3, 5, 5, 3, 'C').rect(10, 6, 11, 6, '3').rect(17, 2, 2, 4, '5').rect(16, 1, 4, 1, '5').rect(10, 8, 11, 1, 'A').disc(5, 13, 2, 2, '5').disc(12, 13, 2, 2, '5').disc(18, 13, 2, 2, '5').rect(21, 9, 1, 3, 'A').outline().rows()]);

// ---- items (16x16) ----
const coin = [6, 4.2, 1.6, 4.2].map((r, i) => { const p = P(16).disc(7.5, 7.5, r, 6, '9').disc(7.5, 7.5, Math.max(.8, r - 1), 5, 'A'); if (r > 4) p.rect(7, 5, 2, 6, '9'); return p.px(7.5 - r * .5, 4, '7').px(7.5 - r * .5, 5, '7').outline().rows().map((s) => (i === 3 ? s : s)); });
add('coin', 'item pickup money gold spin', coin); variants('coin', { silver: 'A796', copper: 'A994' });
const gem = M(`........ ........ ...00000 ..07CCCC .07CC7CC 07CC7CCC 00000000 0CCC1CCC .0CC1CCC ..0CC1CC ...0C1CC ....01CC .....01C ......01 .......0 ........`);
add('gem', 'item pickup jewel treasure', [gem, recolor(gem, '7C'), gem, recolor(gem, 'C7')], 4); variants('gem', { red: 'C812', green: 'CB13', yellow: 'CA19', violet: 'CD12' });
add('key', 'item pickup door unlock', [P(16).disc(4.5, 7.5, 3.6, 3.6, 'A').disc(4.5, 7.5, 1.3, 1.3, '.').rect(8, 7, 7, 2, 'A').rect(11, 9, 1, 2, '9').rect(13, 9, 2, 3, '9').px(3, 5, '7').outline().rows()]); variants('key', { silver: 'A695', red: 'A892' });
const heart = M(`........ ........ ..000..0 .0888008 08778888 08788888 08888888 08888888 .0888888 ..088888 ...02888 ....0288 .....028 ......02 .......0 ........`);
add('heart', 'item pickup health life', [heart, heart.map((r, y) => (y ? r : r)), shift(heart, 0, -1)], 3); variants('heart', { gold: '8A29', blue: '8C21', empty: '857520' });
const potion = P(16).rect(6, 1, 4, 2, '4').rect(7, 3, 2, 3, '7').disc(7.5, 10, 5, 4.6, '7').disc(7.5, 10.4, 4, 3.6, '8').rect(3, 7, 9, 1, '7').px(5, 10, 'E').px(5, 9, 'E').outline().rows();
add('potion', 'item pickup health magic bottle', [potion]); variants('potion', { blue: '8CE7', green: '8BEA', violet: '8D' });
add('sword', 'item weapon melee', [P(16).line(5, 10, 13, 2, '7').line(5, 9, 12, 2, '7').line(6, 10, 13, 3, '6').line(3, 8, 7, 12, 'A').line(2, 13, 4, 11, '4').px(1, 14, 'A').outline().rows()]); variants('sword', { fire: '7A69', ice: '7C61' });
add('axe', 'item weapon tool', [P(16).line(3, 14, 10, 4, '4').line(4, 14, 11, 4, '9').disc(10, 4, 3.4, 3.4, '6').rect(12, 1, 2, 7, '7').outline().rows()]);
add('bow', 'item weapon ranged', [P(16).each((x, y, c) => { const d = Math.hypot(x - 4, y - 8); return d < 7 && d > 5.4 && x > 4 ? '4' : c; }).line(4, 2, 4, 14, '7').line(2, 8, 14, 8, '6').px(13, 7, '6').px(13, 9, '6').outline().rows()]);
add('shield', 'item armor defence', [M(`........ .0000000 .0666666 .06CCCCA .06CCCCA .06CCCCA .06CAAAA .06CCCCA .06CCCCA .06CCCCA ..06CCCA ...06CCA ....06CA .....066 ......00 ........`)]);
add('bomb', 'item weapon explosive', [0, 1].map((f) => P(16).disc(7, 9.5, 5, 5, '1').disc(5.5, 8, 1.2, 1.2, '6').rect(8, 3, 3, 2, '5').line(10, 3, 12, 1, '4').px(13, 1, f ? 'A' : '9').px(13, 0, f ? '9' : 'A').px(14, 1, f ? '8' : '.').outline().rows()), 8);
const chest = (open: boolean) => { const p = P(16).rect(1, 7, 14, 7, '4').rect(1, 13, 14, 1, '2').rect(1, 7, 1, 7, '9').rect(14, 7, 1, 7, '9'); if (open) p.rect(1, 1, 14, 3, '4').rect(1, 1, 14, 1, '9').rect(2, 4, 12, 3, '0').rect(3, 6, 10, 1, 'A').px(5, 5, 'A').px(8, 5, '7').px(10, 5, 'A'); else p.rect(1, 3, 14, 4, '4').rect(2, 2, 12, 1, '9').rect(1, 7, 14, 1, '2').rect(6, 6, 4, 4, 'A').rect(7, 7, 2, 2, '0'); return p.outline().rows(); };
add('chest', 'item treasure container', [chest(false)]); add('chest-open', 'item treasure container open', [chest(true)]);
const star = (r: number, c = 'A') => P(16).each((x, y, o) => { const a = Math.atan2(x - 7.5, 7.5 - y), k = Math.abs((((a / (Math.PI * 2)) * 5 + 5.5) % 1) - .5) * 2; return Math.hypot(x - 7.5, y - 7.5) < r * (.45 + .55 * k) ? c : o; }).outline().rows();
add('star', 'item pickup power bonus', [star(8), star(7.2, '7'), star(8), star(7.6, '9')], 6);
add('apple', 'item food pickup', [P(16).disc(5.5, 9.5, 4, 4.4, '8').disc(9.5, 9.5, 4, 4.4, '8').line(7, 2, 8, 5, '4').disc(10.5, 3, 2, 1.2, 'B').px(4, 8, 'E').px(4, 7, 'E').outline().rows()]);
add('bread', 'item food pickup', [P(16).disc(7.5, 8, 6.2, 3.8, '9').disc(7.5, 7.4, 5, 2.6, 'F').line(5, 5, 6, 8, '4').line(8, 5, 9, 8, '4').line(11, 6, 11, 8, '4').outline().rows()]);
add('scroll', 'item magic paper', [P(16).rect(3, 3, 10, 10, 'F').rect(2, 2, 12, 2, '9').rect(2, 12, 12, 2, '9').rect(5, 6, 6, 1, '4').rect(5, 8, 5, 1, '4').rect(5, 10, 6, 1, '4').outline().rows()]);
add('ring', 'item magic jewel', [P(16).disc(7.5, 9.5, 4.8, 4.8, 'A').disc(7.5, 9.5, 2.8, 2.8, '.').rect(6, 2, 4, 3, 'C').px(6, 2, '7').outline().rows()]);
add('torch', 'item light fire animated', [0, 1, 2].map((f) => P(16).rect(7, 8, 2, 7, '4').disc(7.5, 5, 2.8, 3.6, '9').disc(7.5, 6, 1.6, 2.2, 'A').px(6 + f, 1, '8').px(8 - f, 2, '8').rect(6, 8, 4, 1, '5').outline().rows()), 8);
add('book', 'item magic', [P(16).rect(3, 2, 10, 12, '3').rect(4, 12, 9, 1, '7').rect(3, 2, 2, 12, '1').rect(7, 5, 4, 3, 'A').outline().rows()]);
add('battery', 'item energy pickup', [P(16).rect(4, 3, 8, 11, 'B').rect(6, 1, 4, 2, '6').rect(4, 3, 8, 3, '5').line(8, 6, 6, 9, 'A').line(6, 9, 9, 9, 'A').line(9, 9, 7, 12, 'A').outline().rows()]);
add('flag', 'item goal checkpoint animated', [0, 1].map((f) => P(16).rect(3, 1, 1, 14, '6').each((x, y, c) => { const o = Math.round(Math.sin(x * .8 + f * 3)); return x > 3 && x < 14 && y > 2 + o && y < 9 + o ? 'B' : c; }).outline().rows()), 5);

// ---- tiles, seamless in both sizes ----
for (const n of [16, 8]) {
  const t = n === 16 ? '' : '-8', k = n / 8, tg = 'tile ground ' + n + 'x' + n + ' ';
  const T = (name: string, tags: string, f: Paint[], fps = 5) => add(name + t, tg + tags, f.map((p) => p.rows()), fps, true);
  const noise = (fill: string, specks: string, d: number, s: number) => P(n, n, fill).each((x, y, c) => { const v = rnd(x, y, s); return v < d ? specks[Math.floor((v / d) * specks.length)] : c; });
  const grass = () => { const p = P(n, n, 'B'); for (let i = 0; i < k * k * 2; i++) { const x = Math.floor(rnd(i, 3, n) * n), y = Math.floor(rnd(i, 4, n) * n); p.px(x, y, '3').px((x + 1) % n, (y + 1) % n, '3').px((x + 2) % n, y, '3'); } return p; };
  const flower = grass(); flower.px(n / 2, n / 2 - 1, 'E').px(n / 2 - 1, n / 2, 'E').px(n / 2 + 1, n / 2, 'E').px(n / 2, n / 2 + 1, 'E').px(n / 2, n / 2, 'A');
  T('grass', 'nature field', [grass()]); T('flowers', 'nature field grass', [flower]);
  const dirt = () => noise('4', '29', .16, 7); T('dirt', 'nature earth', [dirt()]);
  T('grass-top', 'nature platform edge', [dirt().each((x, y, c) => { const e = (n === 16 ? 4 : 2) + Math.floor(rnd(x, 0, 9) * 2.4); return y === 0 ? 'A' : y < e ? 'B' : y === e ? '3' : c; })]);
  T('snow-top', 'nature platform edge winter', [dirt().each((x, y, c) => { const e = (n === 16 ? 4 : 2) + Math.floor(rnd(x, 0, 5) * 2.4); return y < e ? '7' : y === e ? '6' : c; })]);
  const st = cells(n, n === 16 ? 6 : 3, 8); T('stone', 'rock cave', [P(n).each((x, y) => (st[y][x].edge < 1 ? '1' : st[y][x].edge < 2.2 ? '5' : '6'))]);
  T('brick', 'wall castle', [P(n).each((x, y) => { const r = y & 3, o = (y >> 2) & 1 ? 4 : 0; return r === 3 || ((x + o) & 7) === 7 ? '2' : r === 0 ? '9' : '8'; })]);
  T('stone-brick', 'wall castle dungeon', [P(n).each((x, y) => { const r = y % n / k, h = k * 4, a = y % h, o = Math.floor(y / h) & 1 ? n / 2 : 0, b = (x + o) % n; return a === h - 1 || b === n - 1 ? '0' : a === 0 || b === 0 ? '6' : r < 0 ? '5' : '5'; })]);
  T('sand', 'desert beach', [noise('F', '9A', .12, 5)]); T('snow', 'winter', [noise('7', '6', .08, 6)]);
  T('water', 'liquid animated river sea', [0, 1, 2, 3].map((f) => P(n, n, 'C').each((x, y, c) => { const v = (x + Math.floor(y / 4) * 3 + f * k * 2) % n, r = y % 4; return r === 1 && v < 3 * k * .8 ? '7' : r === 2 && v > 2 && v < 3 * k + 2 ? '1' : c; })));
  T('lava', 'liquid animated fire danger', [0, 1, 2, 3].map((f) => { const g = cells(n, n === 16 ? 6 : 3, 8, f * Math.PI / 2); return P(n).each((x, y) => (g[y][x].edge < .9 ? 'A' : g[y][x].edge < 2 ? '9' : '8')); }), 4);
  T('ice', 'winter slippery', [P(n, n, 'C').each((x, y, c) => ((x + y) % n < 2 ? '7' : (x + y) % n === n / 2 && x % 4 ? '7' : y === n - 1 ? '1' : c))]);
  T('wood', 'plank floor wall', [P(n, n, '4').each((x, y, c) => (y % 4 === 3 ? '2' : (x + Math.floor(y / 4) * 5) % n === 0 ? '2' : y % 4 === 0 ? '9' : c))]);
  T('metal', 'factory space wall', [P(n, n, '5').each((x, y, c) => (y === 0 || x === 0 ? '6' : y === n - 1 || x === n - 1 ? '0' : (x === 2 || x === n - 3) && (y === 2 || y === n - 3) ? '7' : c))]);
  T('ladder', 'climb', [P(n).each((x, y) => (x === k || x === n - 1 - k ? '9' : x === k + 1 || x === n - 2 - k ? '4' : y % 4 === 1 && x > k && x < n - k ? '9' : y % 4 === 2 && x > k && x < n - k ? '4' : '.'))]);
  T('spikes', 'danger trap', [P(n).each((x, y) => { const a = Math.abs((x % 8) - 3.5), h = (y - (n - 8)) / 2; return y >= n - 8 && a < h + .6 ? ((x % 8) < 4 ? '7' : '5') : '.'; })]);
  T('checker', 'floor', [P(n).each((x, y) => ((Math.floor(x / (n / 2)) + Math.floor(y / (n / 2))) & 1 ? '6' : '7'))]);
  T('crate', 'box solid', [P(n, n, '9').each((x, y, c) => (x === 0 || y === 0 || x === n - 1 || y === n - 1 ? '2' : x === y || x === n - 1 - y || x === 1 || y === 1 || x === n - 2 || y === n - 2 ? '4' : c))]);
}
const door = (o: boolean, c = '4') => P(16, 24).disc(7.5, 8, 7, 7, '5').rect(1, 8, 14, 16, '5').disc(7.5, 8, 5, 5, o ? '0' : c).rect(3, 8, 10, 16, o ? '0' : c).each((x, y, v) => (!o && v === c && x % 4 === 2 ? '2' : v)).rect(10, 14, 2, 2, o ? '0' : 'A').rows();
add('door', 'tile exit house', [door(false)]); add('door-open', 'tile exit house open', [door(true)]); add('door-locked', 'tile exit key', [door(false, '8')]);
add('tree', 'nature tile plant forest', [P(24, 32).rect(10, 20, 4, 11, '4').rect(10, 20, 1, 11, '2').disc(11.5, 13, 10, 9, '3').disc(10.5, 11, 8, 7, 'B').disc(8, 8, 3, 2, 'A').each((x, y, c) => (c === 'B' && rnd(x, y, 3) < .14 ? '3' : c)).outline().rows()]);
add('pine', 'nature tile plant forest winter', [P(16, 32).rect(7, 25, 2, 6, '4').each((x, y, c) => { const l = y < 9 ? y - 1 : y < 17 ? y - 6 : y - 12; return y > 0 && y < 26 && Math.abs(x - 7.5) < l * .55 + .5 ? (x < 7 ? 'B' : '3') : c; }).outline().rows()]);
add('palm', 'nature tile plant beach', [P(24, 32).line(11, 30, 13, 9, '4').line(12, 30, 14, 9, '9').line(13, 9, 3, 6, 'B').line(13, 9, 2, 12, '3').line(13, 8, 22, 5, 'B').line(13, 9, 23, 12, '3').line(13, 8, 13, 2, 'B').line(13, 8, 7, 2, 'B').line(14, 8, 19, 2, '3').line(3, 7, 12, 9, 'B').line(14, 9, 22, 6, 'B').disc(13, 11, 1.6, 1.6, '4').outline().rows()]);
add('bush', 'nature tile plant', [P(16).disc(5, 10, 4.4, 4, '3').disc(10.5, 10, 4.4, 4, '3').disc(7.5, 8, 5, 4.4, 'B').px(5, 7, 'A').px(8, 6, 'A').px(10, 9, '8').px(6, 10, '8').outline().rows()]);
add('cactus', 'nature tile plant desert danger', [P(16).rect(6, 2, 4, 13, 'B').rect(2, 5, 2, 5, 'B').rect(2, 9, 5, 2, 'B').rect(12, 4, 2, 5, 'B').rect(9, 7, 5, 2, 'B').rect(8, 3, 1, 12, '3').outline().rows()]);
add('rock', 'nature tile solid', [P(16).disc(8, 10, 6.4, 4.8, '5').disc(7, 8.6, 4.4, 2.8, '6').line(9, 9, 11, 12, '0').outline().rows()]);
const cloud = P(32, 16).disc(8, 10, 6, 4, '7').disc(15, 7, 7, 5.6, '7').disc(23, 9.6, 6.6, 4.4, '7').rect(7, 10, 18, 4, '7').each((x, y, c) => (c === '7' && y > 11 ? '6' : c)).rows();
add('cloud', 'nature sky background', [cloud]); add('cloud-dark', 'nature sky background storm', [recolor(cloud, '7665')]);
add('platform', 'tile platform solid', [P(24, 8).rect(0, 0, 24, 3, 'B').rect(0, 0, 24, 1, 'A').rect(1, 3, 22, 3, '4').rect(3, 6, 18, 1, '2').outline().rows()]);
add('platform-metal', 'tile platform moving factory', [P(24, 8).rect(0, 1, 24, 5, '5').rect(0, 1, 24, 1, '7').each((x, y, c) => (y === 3 && x % 6 === 3 ? 'A' : c)).rows()]);
add('hill', 'nature background', [P(32, 16).each((x, y, c) => (y > 15 - 14 * Math.sin((x + .5) / 32 * Math.PI) ? (y < 18 - 14 * Math.sin((x + .5) / 32 * Math.PI) ? 'B' : '3') : c)).rows()]);
add('house', 'tile building town', [P(32, 32).rect(4, 14, 24, 17, 'F').each((x, y, c) => (y > 1 && y < 15 && Math.abs(x - 15.5) < y + 1 ? (y % 3 ? '8' : '2') : c)).rect(13, 21, 6, 10, '4').px(17, 26, 'A').rect(6, 18, 5, 5, 'C').rect(21, 18, 5, 5, 'C').rect(8, 18, 1, 5, '7').rect(23, 18, 1, 5, '7').outline().rows()]);

// ---- interface ----
add('cursor', 'ui pointer mouse', [R(`00...... 070..... 0770.... 07770... 077770.. 0777770. 07770000 0707700. 00.0770. ...000..`)]);
const arrow = R(`...00... ...0A0.. 0000AA0. 0AAAAAA0 0AAAAAA0 0000AA0. ...0A0.. ...00...`);
add('arrow-right', 'ui pointer direction', [arrow]); add('arrow-left', 'ui pointer direction', [mirrorX(arrow)]); add('arrow-down', 'ui pointer direction', [rotate(arrow)]); add('arrow-up', 'ui pointer direction', [flipY(rotate(arrow))]);
const btn = (c: string, l: string[]) => { const p = P(16).disc(7.5, 8, 6.6, 6.6, '2').disc(7.5, 7, 6.6, 6.2, c); l.forEach((r, y) => [...r].forEach((v, x) => v === '#' && p.px(5 + x, 4 + y, '7'))); return p.outline().rows(); };
add('button-a', 'ui button pad', [btn('8', ['.###.', '#...#', '#...#', '#####', '#...#', '#...#'])]); add('button-b', 'ui button pad', [btn('C', ['####.', '#...#', '####.', '#...#', '#...#', '####.'])]);
add('dpad', 'ui button pad', [P(16).rect(5, 1, 6, 14, '5').rect(1, 5, 14, 6, '5').rect(7, 2, 2, 2, '7').rect(7, 12, 2, 2, '7').rect(2, 7, 2, 2, '7').rect(12, 7, 2, 2, '7').outline().rows()]);
const panel = (a: string, b: string, c: string) => P(24).each((x, y) => { const d = Math.min(x, y, 23 - x, 23 - y), k = Math.min(x, 23 - x) + Math.min(y, 23 - y); return k < 2 ? '.' : d === 0 || k < 3 ? '0' : d === 1 ? b : d === 2 ? c : a; }).rows();
const pn = panel('1', '7', 'C'), cut = (r: string[], x: number, y: number) => r.slice(y, y + 8).map((s) => s.slice(x, x + 8));
add('panel', 'ui window dialog nine-slice', [pn]); add('panel-wood', 'ui window dialog nine-slice', [panel('4', '9', '2')]); add('panel-light', 'ui window dialog nine-slice', [panel('7', '6', '5')]);
add('frame-corner', 'ui window border', [cut(pn, 0, 0)]); add('frame-top', 'ui window border', [cut(pn, 8, 0)], 1, false); add('frame-side', 'ui window border', [cut(pn, 0, 8)]); add('frame-fill', 'ui window border', [cut(pn, 8, 8)], 1, true);
for (const [nm, c, d] of [['health', '8', '2'], ['mana', 'C', '1'], ['energy', 'B', '3']] as const) add('bar-' + nm, 'ui bar meter five-steps', [0, 1, 2, 3, 4].map((f) => P(32, 8).rect(0, 1, 32, 6, '0').rect(1, 2, 30, 4, '5').rect(1, 2, 30 - Math.round(f * 7.5), 4, c).rect(1, 5, 30 - Math.round(f * 7.5), 1, d).rect(1, 2, 30 - Math.round(f * 7.5), 1, '7').rows()), 2);
add('heart-small', 'ui item health 8x8', [R(`.00.00.. 0880880. 0878880. 0888880. .08880.. ..080... ...0.... ........`)]); add('coin-small', 'ui item money 8x8', [R(`..000... .0AA90.. 0A7AA90. 0A7AA90. 0AAAA90. .0A990.. ..000... ........`)]);

// ---- effects ----
add('explosion', 'effect fire blast', [2, 4, 6.5, 7.5, 7.5].map((r, f) => P(16).disc(7.5, 7.5, r, r, f > 3 ? '5' : '8').disc(7.5, 7.5, r * .75, r * .75, f > 3 ? '.' : '9').disc(7.5, 7.5, r * .45, r * .45, f > 2 ? '.' : f ? 'A' : '7').each((x, y, c) => (f > 1 && rnd(x, y, f) < f * .13 ? '.' : c)).rows()), 12);
add('sparkle', 'effect magic shine', [1, 3, 5, 2].map((r) => P(16).line(8 - r, 8, 8 + r, 8, 'A').line(8, 8 - r, 8, 8 + r, 'A').line(8 - r / 2, 8, 8 + r / 2, 8, '7').line(8, 8 - r / 2, 8, 8 + r / 2, '7').px(8, 8, '7').rows()), 10);
add('smoke', 'effect dust puff', [0, 1, 2, 3].map((f) => P(16).disc(6 - f * .7, 10 - f, 3 + f * .4, 3 + f * .4, '6').disc(10 + f * .7, 9 - f, 2.6 + f * .5, 2.6 + f * .5, '7').disc(8, 7 - f, 2.4 + f * .4, 2.4 + f * .4, '6').each((x, y, c) => (rnd(x, y, f) < f * .2 ? '.' : c)).rows()), 8);
add('slash', 'effect weapon attack', [0, 1, 2].map((f) => P(16).each((x, y, c) => { const d = Math.hypot(x - 1, y - 14), a = Math.atan2(14 - y, x - 1) / Math.PI * 2; return d < 14 && d > 10 + Math.abs(a - .5) * 6 && a > .1 + f * .2 && a < .6 + f * .2 ? (d > 12.6 ? '7' : 'C') : c; }).rows()), 14);
add('fireball', 'effect projectile fire magic', [0, 1].map((f) => P(16).disc(10, 7.5, 4, 4, '9').disc(11, 7.5, 2.4, 2.4, 'A').px(12, 7, '7').line(1 + f, 6, 6, 6, '8').line(2 - f, 9, 6, 9, '8').line(3, 7, 6, 7, '9').line(3 + f, 8, 6, 8, '9').rows()), 10); variants('fireball', { ice: '9C8171A7' });
add('bullet', 'effect projectile 8x8', [R(`........ ........ ..0990.. .09AA90. .09AA90. ..0990.. ........ ........`)]); add('laser', 'effect projectile 8x8', [R(`...CC... ...CC... ...77... ...77... ...77... ...77... ...CC... ...CC...`)]);
add('splash', 'effect water', [0, 1, 2].map((f) => P(16).disc(7.5, 14, 3 + f * 2, 1.4, 'C').line(6 - f, 13, 4 - f, 9 - f, 'C').line(7 - f, 13, 5 - f, 9 - f, '7').line(9 + f, 13, 11 + f, 9 - f, 'C').line(8 + f, 13, 10 + f, 9 - f, '7').disc(7.5, 8 - f * 2, 1.4 - f * .3, 1.8, 'C').px(7, 7 - f * 2, '7').rows()), 8);

export const art = (name: string): Art | undefined => ART.find((a) => a.name === name);
/** Best matches first: words hit the name (3), a tag (2) or part of either (1). */
export function searchArt(query: string, limit = 24): Art[] {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return ART.slice(0, limit);
  return ART.map((a) => ({ a, s: words.reduce((n, w) => n + (a.name === w ? 4 : a.name.split('-').includes(w) ? 3 : a.tags.includes(w) ? 2 : (a.name + ' ' + a.tags.join(' ')).includes(w.replace(/s$/, '')) ? 1 : 0), 0) })).filter((x) => x.s).sort((x, y) => y.s - x.s).slice(0, limit).map((x) => x.a);
}
