// Rebuilds toolchain/starters/<system>.json: complete example games in C for each console, from romdev's example library
// (MIT). A game is only included when it compiles with our own pipeline (lib/forge/kits) and then boots, draws and reacts
// to buttons in PocketCore. Usage: node scripts/make-starters.mjs <folder with "<system>-<genre>" examples> <list.json> [system …]
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from '../tests/rom/harness.mjs';
import { nodeKitHost, root } from './kit-tools.mjs';

const [src, listFile, ...only] = process.argv.slice(2), GENRES = ['platformer', 'puzzle', 'racing', 'shmup', 'sports'];
const { buildKit, KIT_SYSTEMS } = await load('lib/forge/kits'), { Machine, maskOf, hashPicture } = await load('lib/pocketcore/runtime'), { coreSystem } = await load('lib/pocketcore/systems'), { encodePng } = await load('lib/agent/memory-fs');
/** Small corrections to the example code. PC Engine: the border colour was never set, which left a white bar under the picture. */
const fixups = (name, text) => name === 'pce_video.c' ? text.replace(/( *vdc_set_reg\(VDC_VCR, 0x00EE\);[^\n]*\n)/, '$1    vce_set_color(256, 0);         /* color 256 fills the border around the picture: black */\n') : text;
const list = JSON.parse(readFileSync(listFile, 'utf8')).examples, host = nodeKitHost(), out = join(root, 'toolchain', 'starters'); mkdirSync(out, { recursive: true });
const NAME = { atari7800: 'a7800' }, FROM = Object.fromEntries(Object.entries(NAME).map(([a, b]) => [b, a]));
// Documentation, romdev's own metadata, and the start-up files our SDK packs already contain.
const SKIP = /\.(md|json|log|rom)$|^(vendor|include|COPYING|LICENSE)|patch-header|^\.|^(sega\.s|sega\.preprocessed\.s|rom_header\.c|md\.ld|apu_blob\.asm|spc_driver\.asm)$/;
const isText = (f) => /\.(c|h|s|asm|inc|cfg|ld)$/.test(f);

/** Boots the ROM and plays a little: proof that it draws and listens, and the picture for the gallery. */
async function boot(sys, rom, name) {
  const cs = coreSystem(sys); if (!cs) return null;
  const m = await Machine.create(readFileSync(join(root, 'cores', 'dist', cs.core + '.wasm')), { options: cs.options, ramBase: cs.ramBase }); m.load(rom, name);
  const colours = () => { const p = m.picture(); return new Set(new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h)).size; };
  m.run(240); const s0 = m.saveState(); m.run(30); const idle = hashPicture(m.picture()); let reacts = false;
  for (const b of ['start', 'a', 'b']) { m.loadState(s0); m.pad(maskOf([b])); m.run(6); m.pad(0); m.run(24); reacts ||= hashPicture(m.picture()) !== idle; }
  m.loadState(s0);
  for (const b of ['start', 'b', 'a', 'start']) { m.pad(maskOf([b])); m.run(8); m.pad(0); m.run(50); }
  const s1 = m.saveState(); m.run(30); const still = hashPicture(m.picture());
  for (const b of ['right', 'left', 'up', 'down', 'a', 'b']) { m.loadState(s1); m.pad(maskOf([b])); m.run(30); m.pad(0); reacts ||= hashPicture(m.picture()) !== still; }
  m.loadState(s1); m.pad(maskOf(['right'])); m.run(40); m.pad(0); m.run(20);
  const p = m.picture(), w = 128, h = Math.round(w * p.h / p.w / (cs.id === 'atari2600' ? 1.6 : 1)), t = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t.set(p.data.subarray((Math.floor(y * p.h / h) * p.w + Math.floor(x * p.w / w)) * 4, (Math.floor(y * p.h / h) * p.w + Math.floor(x * p.w / w)) * 4 + 4), (y * w + x) * 4);
  return { colours: colours(), reacts, shot: 'data:image/png;base64,' + Buffer.from(await encodePng(t, w, h)).toString('base64') };
}

for (const info of KIT_SYSTEMS) {
  if (only.length && !only.includes(info.id)) continue;
  const from = FROM[info.id] || info.id, seen = new Map(), games = [];
  for (const genre of GENRES) {
    const dir = join(src, from + '-' + genre); if (!existsSync(join(dir, 'main.c'))) continue;
    const files = new Map();
    for (const f of readdirSync(dir).sort()) if (!SKIP.test(f) && !statSync(join(dir, f)).isDirectory()) { const b = readFileSync(join(dir, f)); files.set(f, isText(f) ? fixups(f, b.toString('utf8')) : new Uint8Array(b)); }
    const meta = list.find((e) => e.example === from + '/' + genre) || {}, [, head, rest] = /^([A-Z0-9][A-Z0-9 '&!-]+?)\s+-\s+(.*)$/s.exec(meta.description || '') || [null, genre.toUpperCase(), meta.description || ''];
    const title = head.toLowerCase().replace(/(^|[\s-])\w/g, (c) => c.toUpperCase()), t = Date.now();
    try {
      const r = await buildKit({ system: info.id, title, name: genre, files }, host), b = await boot(info.id, r.rom, r.name);
      const ok = !b || (b.colours > 2 && b.reacts);
      console.log((info.id + '/' + genre).padEnd(20), ok ? 'ok  ' : 'LEFT OUT', title.padEnd(18), r.rom.length + ' B', b ? b.colours + ' colours, reacts ' + b.reacts : 'not booted (no PocketCore)', Date.now() - t + ' ms'); if (!ok) continue;
      const names = [];
      for (const [f, d] of files) {
        // Identical support files are stored once; a file that differs between games keeps its own copy.
        let key = f; for (let i = 2; seen.has(key) && Buffer.compare(Buffer.from(seen.get(key)), Buffer.from(d)); i++) key = f + '#' + i;
        seen.set(key, d); names.push(key);
      }
      games.push({ id: genre, title, about: rest.replace(/\s*Edit game\.h for [^.]*\.\s*(Set 0 for[^:]*:\s*)?/i, ' ').replace(/\s+/g, ' ').trim().slice(0, 260), mechanics: (meta.mechanics || []).slice(0, 8), techniques: (meta.techniques || []).slice(0, 8), files: names, shot: b?.shot });
    } catch (e) { console.log((info.id + '/' + genre).padEnd(20), 'LEFT OUT', e.message.split('\n')[0].slice(0, 200)); }
  }
  // The console's hardware notes and known pitfalls, for the AI agent (examples.read … "docs").
  const docs = {}; for (const [k, f] of [['How this console thinks', 'MENTAL_MODEL.md'], ['Known problems and fixes', 'TROUBLESHOOTING.md']]) { const at = join(src, from + '-platformer', f); if (existsSync(at)) docs[k] = readFileSync(at, 'utf8'); }
  const pack = { docs, system: info.id, licence: 'MIT, Copyright (c) 2026 Luis Montes (romdev, github.com/monteslu/romdev)', games, files: Object.fromEntries([...seen].map(([k, d]) => [k, typeof d === 'string' ? d : { b64: Buffer.from(d).toString('base64') }])) };
  // Pictures of consoles PocketCore cannot play (N64) were taken in the app; keep them when a pack is rebuilt.
  const before = existsSync(join(out, info.id + '.json')) ? JSON.parse(readFileSync(join(out, info.id + '.json'), 'utf8')).games : []; for (const g of games) g.shot ||= before.find((x) => x.id === g.id)?.shot;
  const s = JSON.stringify(pack); writeFileSync(join(out, info.id + '.json'), s); console.log('  ' + info.id + '.json', (s.length / 1024).toFixed(0) + ' KB,', games.length, 'games');
}
