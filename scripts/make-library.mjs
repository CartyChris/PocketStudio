// Builds library/games.json, the list of free homebrew games that Discover offers. Only descriptions are kept here: the
// games themselves are fetched from the collections' own repositories, at a fixed version, when somebody opens one.
//   node scripts/make-library.mjs <folder with the clones> <results.jsonl of scripts/sweep.mjs>
// A game is listed when it started, drew and kept running in PocketCore, and is not built on somebody else's characters.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { extname, join } from 'node:path';

const [dir, resultsFile] = process.argv.slice(2), read = (f) => readFileSync(f, 'utf8');
const SOURCES = {
  gb: { dir: 'database', repo: 'gbdev/database', name: 'Homebrew Hub', page: 'https://hh.gbdev.io/game/', system: 'gb' },
  gba: { dir: 'gba-db', repo: 'gbadev-org/games', name: 'Homebrew Hub', page: 'https://hh.gbdev.io/game/', system: 'gba' },
  nes: { dir: 'nes-db', repo: 'nesdev-org/homebrew-db', name: 'Homebrew Hub', page: 'https://hh.gbdev.io/game/', system: 'nes' },
  'rb-nes': { dir: 'nes-games', repo: 'retrobrews/nes-games', name: 'RetroBrews', system: 'nes' }, 'rb-gba': { dir: 'gba-games', repo: 'retrobrews/gba-games', name: 'RetroBrews', system: 'gba' },
  'rb-md': { dir: 'md-games', repo: 'retrobrews/md-games', name: 'RetroBrews', system: 'segaMD' }, 'rb-sms': { dir: 'sms-games', repo: 'retrobrews/sms-games', name: 'RetroBrews', system: 'segaMS' },
  'rb-gbc': { dir: 'gbc-games', repo: 'retrobrews/gbc-games', name: 'RetroBrews', system: 'gb' }, 'rb-snes': { dir: 'snes-games', repo: 'retrobrews/snes-games', name: 'RetroBrews', system: 'snes' }
};
const word = (list) => new RegExp('(^|[^a-z0-9])(' + list + ')([^a-z0-9]|$)', 'i');
// Fan games and copies of known brands. The makers may tolerate them; a list inside another product should not spread them.
const BRAND = word("super mario|mario\\w*|luigi\\w*|luigo|yoshi|wario|zelda|majiatros|pok[eé]\\w*|poke|pikachu|pikakilla|whackemon|laby'?mon|sonic|metroid|kirby|donkey|mega ?man|rockman|castlevania|contra|final fantasy|final-tankasy|chocobo|dragon ?ball|harvest moon|shantae|g?b?doom|wolfenstein|quake|mine ?craft|minicraft|mineboy\\w*|terraria|undertale|deltarune|tigertale|fnaf|freddy|among us|impostor|touhou|star ?wars|star ?trek|imperium strike|simpson\\w*|south park|sponge\\w*|disney|mickey|pooh|tigger|shrek|barbie|batman|superman|spider-?man|marvel|harry potter|lord of the rings|matrix|gematrix|terminator|exterminator|indiana|jurassic|tetris|pac-?m[ae]n\\w*|pakman|pak man|arkanoid|bomberman|frogger|space invaders|galaga|asteroids|centipede|gorf|bust[- ]a[- ]move|bustamove|puzzle bobble|rick dangerous\\w*|another ?world|cave ?story|metal gear|street fighter|mortal kombat|resident evil|half-?life|portal|flappy\\w*|angry|candy crush|roblox|fortnite|balatro|survivors|naruto|sailor moon|saint seiya|evangelion|digimon|yu-?gi\\w*|beyblade|naseem|tonka|bluemchen|denki|toy story|tomb raider|futurama|morty|adventure time|pony|brony\\w*|derpy\\w*|twin peaks|monty python|burger king|simburger\\w*|cook|nintend\\w*|nintencat|playstation|ps9|felix|crazy taxi|crazy cars|out ?run|ik\\+?|ikplus|barbarian|deflektor|nebulus|lords? ?of ?midnight|doomdark\\w*|castle ?master|chaos\\w*|yahtzee\\w*|scrabble|monopoly|jet ?pa[ck]\\w*|gold ?runner|lode ?runner|boulder ?dash|columns\\w*|puyo|snoopy|garfield|titanic\\w*|xena|tron\\w*|bad apple|rick ?roll|video player\\w*|animal crossing|metal crossing|elder scrolls|morrowind|jet ?set|manic miner|chuckie egg|q\\*?-?bert\\w*|xevious|yars|ultima|monster ?hunter|mhgb|keystone capers|megamania|celeste\\w*|spelunky|gbcspelunky|robotech|exit planet dust|void stranger|trogba|trogdor|peasant'?s ?quest|steins\\w*|google dino|bloxorz|void stranger|rhythm heaven|warcraft|warii|civ gb|scoundrel|submachine|grandma|the squire|pocketware|advance wars|minecart|zoink|lucky luke|x-?men|jungle book|cannon fodder|donald duck|asteroidsb|asteroidsp|dungeon master|gba tactics|cosmic smash\\w*|cosmicsmash\\w*|crystal ?clear\\w*|elevator|eliminator|looptheloop|loop the loop|tailgunner|3 ?weeks ?in ?paradise|airball|astrohawk|indivisible\\w*|snail ?maze|legally distinct\\w*|tobacco|nobunaga|jamon volador|project-x|rygar|2ch|dvd screensaver\\w*");
const RUDE = word('penis|sex\\w*|porn\\w*|nude|naked|boob\\w*|titt?y|tits|fuck\\w*|shit\\w*|bitch\\w*|hentai|xxx|erotic\\w*|strip ?poker|beauty.?girls\\w*|suicid\\w*|cocaine|drug\\w*|rape|slut\\w*|asshole|dick|yiff|lewd|kill yourself|weed|marijuana|pothead|faggot|nsfw|poop\\w*|farts|genital|waifu|gay|jihad|hitler|nazi|yeltsin|taliban|isda|jesus|gesusa|bible|terror\\w*|grannies|wiener|connard|cocks?|stripper|papi ?commando\\w*|russian ?roulette\\w*');
/** Of a description, only words that leave no doubt. */
const ADULT = word('sexual|porn\\w*|hentai|erotic\\w*|xxx|nudity|nsfw|18\\+');
const CRACK = /trainer|crack ?intro|\bintro\b|cracktro|\+\s?\d+\b|^menu #|^dangan/i;
const PICKS = new Set(('ucity tobutobugirldeluxe deadeus shock-lobster libbet infinity-preview-version-100 porklike-gb black-castle traumatarium soul-void waternet geometrix retroid sheepitup adjustris skyland afska_beat-beast sym-merged varooom3d feline apotris hero-core-gba-port gerbil-space-program butano-fighter goodboyadvance.gba anguna.gba waimanu.gba novathesquirrel thwaite super-tilt-bro.nes driar.nes lala.nes nomolos.nes owlia.nes twindragons.nes filthykitchen.nes roboninjaclimb.nes superuwol.nes oldtowers.bin miniplanets.bin dragonscastle.bin goplanes.bin xump2.bin tgunii.smd silvervalley.sms astroforce.sms lostraider.sms galacticrevenge.sms kunkunkokokun.sms baraburu.sms nwarpdaisakusen.smc furryrpg.smc saf.smc hilda.sfc').split(' '));

const results = new Map(read(resultsFile).split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((r) => [r.src + ':' + r.slug, r]));
const clean = (s, n) => { let t = String(s || '').replace(/<[^>]*>/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*_`>|]+/g, ' ').replace(/&amp;/g, '&').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ').trim(); if (t.length > n) { t = t.slice(0, n); t = t.slice(0, Math.max(t.lastIndexOf(' '), n - 20)).replace(/[\s,;:.-]+$/, '') + '\u2026'; } return t; };
const link = (v) => { const u = Array.isArray(v) ? v[0] : v; try { const x = new URL(String(u)); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : ''; } catch { return ''; } };
const PIC = /\.(png|gif|jpe?g|webp|bmp)$/i, games = [], out = { brand: 0, rude: 0, crack: 0, untested: 0, kind: 0 }, dropped = { brand: [], rude: [] };
const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

function add(src, g) {
  const r = results.get(src + ':' + g.slug), all = [g.t, g.slug, g.b || '', g.tags || ''].join(' ').replace(/[-_]/g, ' ');
  if (!r || (r.r !== 'ok' && !(r.r === 'still' && g.k === 'tool'))) { out.untested++; return; }
  if (g.nsfw || RUDE.test((g.t + ' ' + g.slug).replace(/[-_]/g, ' ')) || ADULT.test(all)) { out.rude++; dropped.rude.push(g.t); return; }
  if (BRAND.test((g.t + ' ' + g.slug).replace(/[-_]/g, ' ')) || BRAND.test(g.slug.replace(/\.\w+$/, ''))) { out.brand++; dropped.brand.push(g.t); return; }
  if (g.k !== 'game' && CRACK.test(g.t)) { out.crack++; return; }
  games.push({ id: src + ':' + g.slug, t: g.t, s: SOURCES[src].system, ...(g.c ? { c: 1 } : {}), k: g.k, ...(g.d ? { d: g.d } : {}), ...(g.y ? { y: g.y } : {}), ...(g.b ? { b: g.b } : {}), p: g.p, z: g.z, ...(g.i ? { i: g.i } : {}), ...(g.l ? { l: g.l } : {}), ...(g.w ? { w: g.w } : {}), ...(g.g ? { g: g.g } : {}), ...(g.n > 1 ? { n: g.n } : {}), ...(PICKS.has(g.slug) ? { star: 1 } : {}) });
}
/** A small picture: the first one under 160 KB, else the smallest. */
const picture = (folder, names) => { const l = names.filter((n) => PIC.test(n) && existsSync(join(folder, n))).map((n) => [n, statSync(join(folder, n)).size]).filter((x) => x[1] > 200); return (l.find((x) => x[1] < 160e3) || l.sort((a, b) => a[1] - b[1]).find((x) => x[1] < 900e3) || [])[0] || ''; };

for (const src of ['gb', 'gba', 'nes']) {
  const base = join(dir, SOURCES[src].dir, 'entries');
  for (const slug of readdirSync(base).sort()) {
    let g; try { g = JSON.parse(read(join(base, slug, 'game.json'))); } catch { continue; }
    const r = results.get(src + ':' + g.slug); if (!r) { out.untested++; continue; }
    const f = (g.files || []).find((x) => x.default) || (g.files || []).find((x) => x.playable) || (g.files || [])[0], p = join(base, slug, f.filename);
    const year = /(19[89]\d|20[0-2]\d)/.exec(String(g.date || ''))?.[1], repo = link(g.repository);
    add(src, { slug: g.slug, t: clean(g.title, 70) || g.slug.replace(/-+/g, ' ').replace(/^./, (c) => c.toUpperCase()), k: ['game', 'demo', 'tool', 'music'].includes(g.typetag) ? g.typetag : 'game', c: g.platform === 'GBC' || /\.(gbc|cgb)$/i.test(f.filename), d: clean(g.developer, 60), y: year ? +year : 0, b: clean(g.description, 200), tags: (g.tags || []).join(' '), nsfw: g.nsfw,
      p: 'entries/' + slug + '/' + f.filename, z: statSync(p).size, i: picture(join(base, slug), g.screenshots || []) && 'entries/' + slug + '/' + picture(join(base, slug), g.screenshots || []), l: clean(g.gameLicense || g.license, 40), w: link(g.gameWebsite || g.website), g: /github\.com|gitlab\.com|codeberg\.org/.test(repo) ? repo : '' });
  }
}
const seen = new Set(games.map((g) => g.s + norm(g.t)));
for (const src of Object.keys(SOURCES).filter((s) => s.startsWith('rb-'))) {
  const base = join(dir, SOURCES[src].dir), xml = readdirSync(base).find((f) => f.endsWith('.xml')); if (!xml) continue;
  const tag = (b, t) => (new RegExp('<' + t + '>([\\s\\S]*?)</' + t + '>').exec(b)?.[1] || '').replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
  for (const m of read(join(base, xml)).matchAll(/<game>([\s\S]*?)<\/game>/g)) {
    const p = tag(m[1], 'path').replace(/^\.\//, ''), t = clean(tag(m[1], 'name'), 70), pic = tag(m[1], 'image').replace(/^\.\//, ''); if (!p || !existsSync(join(base, p)) || seen.has(SOURCES[src].system + norm(t))) continue;
    const title = t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s:(\[-])([a-z])/g, (_x, a, b) => a + b.toUpperCase()) : t;
    add(src, { slug: p, t: title, k: 'game', c: /\.gbc$/i.test(p), d: clean(tag(m[1], 'developer'), 60), y: +(/^(\d{4})/.exec(tag(m[1], 'releasedate'))?.[1] || 0), b: clean(tag(m[1], 'desc'), 200), p, z: statSync(join(base, p)).size, i: picture(base, [pic]), n: +(/\d+$/.exec(tag(m[1], 'players'))?.[0] || 1) });
  }
}
const used = Object.fromEntries(Object.entries(SOURCES).filter(([k]) => games.some((g) => g.id.startsWith(k + ':'))).map(([k, s]) => [k, { repo: s.repo, ref: execFileSync('git', ['-C', join(dir, s.dir), 'rev-parse', 'HEAD']).toString().trim(), name: s.name, ...(s.page ? { page: s.page } : {}) }]));
games.sort((a, b) => a.t.localeCompare(b.t, 'en', { sensitivity: 'base' }));
writeFileSync('library/games.json', '{"made":' + JSON.stringify(new Date().toISOString().slice(0, 10)) + ',"sources":' + JSON.stringify(used) + ',"games":[\n' + games.map((g) => JSON.stringify(g)).join(',\n') + '\n]}\n');
const by = {}; for (const g of games) by[g.s] = (by[g.s] || 0) + 1;
console.log(games.length + ' games', by, 'left out', out, 'with picture', games.filter((g) => g.i).length, 'picks', games.filter((g) => g.star).map((g) => g.t).join('; '), 'missing picks', [...PICKS].filter((p) => !games.some((g) => g.id.endsWith(':' + p))).join(' '));
if (process.env.SHOW) console.log(JSON.stringify(dropped, null, 0));
