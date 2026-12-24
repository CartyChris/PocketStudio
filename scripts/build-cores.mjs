// Builds PocketCore: open-source emulator cores compiled straight to small WebAssembly modules (no Emscripten, no
// RetroArch front end), all behind the same flat API in cores/shim/pocketcore.c. They power single-file HTML exports,
// the AI agent's frame-exact test bench and the command-line tools.
//   node scripts/build-cores.mjs [core …]      (needs clang + wasm-ld 18, wasi-libc, libc++-dev-wasm32, binaryen)
//   CORES_SRC=/path/to/sources                 (default .cache/cores; missing sources are fetched at the pinned commit)
import { spawnSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.env.CORES_SRC || join(root, '.cache', 'cores');
const OBJ = join(root, '.cache', 'cores-obj');
const DIST = join(root, 'cores', 'dist');
const shim = join(root, 'cores', 'shim');

/** Files below dir that match, relative to dir. `*` stays inside one folder. */
function glob(dir, patterns) {
  const out = [];
  for (const p of patterns) {
    const neg = p.startsWith('!'), pat = neg ? p.slice(1) : p;
    const d = dirname(pat), re = new RegExp('^' + basename(pat).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
    const hit = existsSync(join(dir, d)) ? readdirSync(join(dir, d)).filter((n) => re.test(n)).map((n) => join(d, n)) : [];
    if (!neg && !hit.length) throw new Error('no source matches ' + pat + ' in ' + dir);
    if (neg) for (const h of hit) { const i = out.indexOf(h); if (i >= 0) out.splice(i, 1); } else for (const h of hit) if (!out.includes(h)) out.push(h);
  }
  return out.filter((f) => /\.(c|cpp|cc|cxx)$/.test(f));
}

const CORES = JSON.parse(readFileSync(join(root, 'cores', 'cores.json'), 'utf8'));

function source(id, c) {
  const dir = join(SRC, basename(c.repo));
  if (existsSync(dir)) return dir;
  mkdirSync(dir, { recursive: true });
  const tgz = join(SRC, basename(c.repo) + '.tgz');
  const r = spawnSync('sh', ['-c', 'curl -sSL --fail -o "$1" "$2" && tar xzf "$1" -C "$3" --strip-components=1', 'sh', tgz, `https://codeload.github.com/${c.repo}/tar.gz/${c.commit}`, dir], { stdio: 'inherit' });
  if (r.status !== 0) { rmSync(dir, { recursive: true, force: true }); throw new Error('could not fetch ' + c.repo); }
  return dir;
}

async function pool(jobs, n) {
  const fails = []; let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < jobs.length) {
      const j = jobs[next++];
      const r = await new Promise((res) => { const p = spawn(j[0], j[1]); let err = ''; p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => res({ code, err })); });
      if (r.code !== 0) fails.push(j[2] + '\n' + r.err.split('\n').filter((l) => /error|undefined/.test(l)).slice(0, 6).join('\n'));
    }
  }));
  return fails;
}

async function buildCore(id) {
  const c = CORES[id], dir = source(id, c), t0 = Date.now();
  const work = join(OBJ, id); mkdirSync(work, { recursive: true }); mkdirSync(DIST, { recursive: true });
  for (const [to, text] of Object.entries(c.write || {})) { const p = join(work, to); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); }
  const files = glob(dir, c.sources);
  const inc = ['-I' + work, '-I' + join(shim, 'compat'), ...(c.include || []).map((i) => '-I' + join(dir, i))];
  const base = () => ['--target=wasm32-wasi', c.opt || '-O2', '-w', '-fno-strict-aliasing', '-ffunction-sections', '-fdata-sections', '-fvisibility=hidden', '-DNDEBUG', '-D__LIBRETRO__', '-DHAVE_STDINT_H', ...inc, ...(c.define || []).map((d) => '-D' + d), ...(c.flags || [])];
  // Small, documented source changes (cores.json "patch"): made on a copy that sits next to the original's own headers.
  const patched = new Map();
  for (const x of c.patch || []) {
    const text = readFileSync(join(dir, x.file), 'utf8').replace(/\r\n/g, '\n'); if (!text.includes(x.from)) throw new Error('patch does not apply: ' + x.file);
    const to = join(work, 'patched_' + basename(x.file)), next = text.replace(x.from, x.to); if (!existsSync(to) || readFileSync(to, 'utf8') !== next) writeFileSync(to, next);
    patched.set(x.file, to); inc.push('-I' + join(dir, dirname(x.file)));
  }
  const objs = [], jobs = [];
  const add = (src, name) => {
    const cpp = /\.(cpp|cc|cxx)$/.test(src), o = join(work, name.replace(/[\/\\]/g, '_') + '.o');
    objs.push(o);
    if (existsSync(o) && statSync(o).mtimeMs > statSync(src).mtimeMs && !process.env.FORCE) return;
    jobs.push([cpp ? 'clang++' : 'clang', [...base(), ...(cpp ? ['-I' + join(shim, 'compat-cxx'), ...(c.exceptions ? ['-fexceptions'] : ['-fno-exceptions', '-fno-rtti']), ...(c.cxxflags || [])] : c.cflags || []), '-c', src, '-o', o], name]);
  };
  for (const f of files) add(patched.get(f) || join(dir, f), f);
  add(join(shim, 'pocketcore.c'), 'pocketcore.c');
  for (const to of Object.keys(c.write || {})) if (/\.c(pp)?$/.test(to)) add(join(work, to), 'gen_' + to);
  for (const f of c.extra || []) add(join(root, 'cores', f), f);
  const fails = await pool(jobs, Math.max(1, cpus().length));
  if (fails.length) throw new Error(fails.length + ' files failed:\n' + fails.slice(0, 12).join('\n'));
  const raw = join(work, id + '.raw.wasm'), out = join(DIST, id + '.wasm');
  const link = spawnSync(files.some((f) => /\.(cpp|cc|cxx)$/.test(f)) ? 'clang++' : 'clang', ['--target=wasm32-wasi', '-mexec-model=reactor', '-O2', ...objs, '-o', raw,
    '-Wl,--gc-sections,--strip-all,--no-entry', '-Wl,-z,stack-size=' + (c.stack || 262144), '-Wl,--initial-memory=' + (c.memory || 33554432), '-Wl,--max-memory=' + (c.max || 268435456), ...(c.link || [])], { encoding: 'utf8' });
  if (link.status !== 0) throw new Error('link failed:\n' + link.stderr.split('\n').filter((l) => /error|undefined/.test(l)).slice(0, 30).join('\n'));
  const opt = spawnSync('wasm-opt', [c.wasmopt || '-O3', '--strip-debug', '--strip-producers', '--enable-bulk-memory', '--enable-sign-ext', '--enable-mutable-globals', '--enable-nontrapping-float-to-int', raw, '-o', out], { encoding: 'utf8' });
  if (opt.status !== 0) { console.warn(opt.stderr.slice(0, 400)); copyFileSync(raw, out); }
  const lic = (c.license_files || []).map((f) => '==== ' + f + ' ====\n' + readFileSync(join(dir, f), 'utf8')).join('\n\n');
  writeFileSync(join(DIST, id + '.license.txt'), `${c.name}\nSource: https://github.com/${c.repo} at commit ${c.commit}\nLicence: ${c.license}\nBuilt by scripts/build-cores.mjs with cores/shim/pocketcore.c as the front end.\n${(c.patch || []).map((x) => 'Changed: ' + x.file + ', ' + x.why + '\n').join('')}\n${lic}`);
  console.log(`${id}: ${files.length} files, ${(statSync(raw).size / 1024).toFixed(0)} -> ${(statSync(out).size / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

const want = process.argv.slice(2);
let failed = 0;
for (const id of want.length ? want : Object.keys(CORES)) {
  try { await buildCore(id); } catch (e) { failed++; console.error(id + ': ' + e.message); }
}
process.exit(failed ? 1 : 0);
