// Starts many games in PocketCore, plays each for about 18 seconds of game time and writes down what happened: the numbers behind
// "how reliable are the engines", and the results that scripts/make-library.mjs needs.
//   node scripts/sweep.mjs <list.json> <results.jsonl> [part] [of]
// list.json: [{ "src": "gb", "slug": "ucity", "type": "game", "path": "/path/to/ucity.gbc" }, …]. Run two or more parts side by side.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..'), [, , listFile, outFile, part = '0', of = '1'] = process.argv;
const { outputFiles } = await build({ stdin: { contents: "export * from './lib/pocketcore/runtime'; export * from './lib/pocketcore/systems'; export * from './lib/emu/container'; export * as fflate from 'fflate';", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', write: false });
const bundle = join(tmpdir(), 'pf-sweep-' + process.pid + '.mjs'); writeFileSync(bundle, outputFiles[0].text);
const { Machine, maskOf, hashPicture, coreSystem, coreSystemForFile, notAGame, openGame, provenSystem, fflate } = await import(pathToFileURL(bundle).href);
const NAMED = { 'rb-md': 'segaMD', 'rb-gba': 'gba', 'rb-nes': 'nes', 'rb-sms': 'segaMS', 'rb-gbc': 'gb', 'rb-snes': 'snes', gba: 'gba', nes: 'nes', gb: 'gb' };
const modules = {}, core = async (c) => (modules[c] ||= await WebAssembly.compile(readFileSync(join(root, 'cores', 'dist', c + '.wasm')))), list = JSON.parse(readFileSync(listFile, 'utf8'));
const count = {};
for (let i = +part; i < list.length; i += +of) {
  const g = list[i], r = { src: g.src, slug: g.slug, type: g.type, file: g.path.split('/').pop() }, logs = [];
  try {
    const raw = new Uint8Array(readFileSync(g.path)); r.size = raw.length;
    const wrong = notAGame(raw), o = wrong ? null : openGame(raw, r.file, fflate);
    if (!o) { r.r = 'told'; r.err = wrong || 'zip without a game'; } else {                       // the app says in words why it cannot be played
      const proven = provenSystem(o.bytes.subarray(0, 98304), coreSystemForFile(o.name, o.bytes)?.id || 'x'), name = proven ? o.name.replace(/\.\w+$/, '') + '.' + proven.ext : o.name;
      const named = coreSystemForFile(name, o.bytes), sys = named || coreSystem(NAMED[g.src]);
      const m = await Machine.create(await core(sys.core), { options: sys.options, onLog: (l) => logs.length < 40 && logs.push(l) });
      m.load(o.bytes, named ? name : name.replace(/\.\w+$/, '') + '.' + sys.exts[0]);
      const colors = () => { const p = m.picture(); return new Set(new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h)).size; }, seen = new Set(); let most = 0;
      const t0 = performance.now(), step = (n) => { for (let k = 0; k < n; k++) { m.run(10); most = Math.max(most, colors()); seen.add(hashPicture(m.picture())); } };
      step(60); const idle = seen.size;
      for (const b of ['start', 'a', 'right', 'b', 'down', 'start', 'a', 'left', 'up', 'a']) { m.pad(maskOf([b])); step(2); m.pad(0); step(3); }
      r.ms = +((performance.now() - t0) / m.frames).toFixed(2); r.colors = most; r.scenes = seen.size;
      // A save state must bring back exactly the same half second.
      const s = m.saveState(); m.run(30); const after = hashPicture(m.picture()), back = m.loadState(s); m.run(30); r.state = !back ? 'refused' : hashPicture(m.picture()) === after ? 'ok' : 'differs';
      r.r = most < 2 ? 'blank' : seen.size < 2 ? 'frozen' : seen.size === idle && idle < 3 ? 'still' : 'ok';
    }
  } catch (e) { r.r = 'error'; r.err = String(e.message || e).slice(0, 160); }
  if (r.r !== 'ok') r.log = logs.slice(0, 6);
  count[r.r] = (count[r.r] || 0) + 1; appendFileSync(outFile, JSON.stringify(r) + '\n');
}
console.log(count);
