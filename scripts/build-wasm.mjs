// Builds rust/pf-core to public/vendor/pf-core.wasm, then self-tests it. When Rust is unavailable or its build
// fails, the prebuilt Zig core (zig/pf-core.wasm, same ABI, checked against the Rust fixtures) is used instead.
// Never fails the deploy: with neither, the app uses its TypeScript fallback.
//   PF_SKIP_RUST=1      skip entirely
//   PF_INSTALL_RUST=0   do not install rustup when cargo is missing (default: install on Vercel/CI)
import { spawnSync } from 'node:child_process';
import { existsSync, copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outFile = join(root, 'public', 'vendor', 'pf-core.wasm');
const log = (m) => console.log('[pf-core] ' + m);
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { stdio: 'inherit', timeout: 300000, ...opts });

function findCargo() {
  for (const c of ['cargo', join(homedir(), '.cargo', 'bin', 'cargo')]) {
    const r = spawnSync(c, ['--version'], { encoding: 'utf8' });
    if (r.status === 0) return c;
  }
  return null;
}

/** Loads the module and checks CRC32, create/apply round trips for IPS/UPS/BPS, line diff and block find. */
export async function selfTest(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const w = instance.exports;
  const put = (b) => { const p = w.pf_alloc(b.length); new Uint8Array(w.memory.buffer, p, b.length).set(b); return [p, b.length]; };
  const take = () => new Uint8Array(w.memory.buffer, w.pf_out_ptr(), w.pf_out_len()).slice();
  const [cp, cn] = put(new TextEncoder().encode('123456789'));
  if ((w.pf_crc32(cp, cn) >>> 0) !== 0xcbf43926) throw new Error('crc32 known answer failed');
  const src = Uint8Array.from({ length: 5000 }, (_, i) => (i * 131) & 255);
  const dst = src.slice(0, 5200 > src.length ? src.length : 5200); dst[10] = 1; dst[4000] = 2; dst.fill(7, 100, 300);
  for (const fmt of [0, 1, 2]) {
    const [sp, sn] = put(src), [dp, dn] = put(dst);
    if (!w.pf_create(fmt, sp, sn, dp, dn)) throw new Error('create failed for format ' + fmt);
    const patch = take();
    const [pp, pn] = put(patch);
    if (!w.pf_apply(sp, sn, pp, pn)) throw new Error('apply failed for format ' + fmt);
    const outB = take();
    if (outB.length !== dst.length || outB.some((b, i) => b !== dst[i])) throw new Error('round trip mismatch for format ' + fmt);
  }
  // Text tools: line diff runs and a whitespace-insensitive SEARCH match.
  const te = new TextEncoder();
  const [ap, an] = put(te.encode('a\nb\nc\n')), [bp, bn] = put(te.encode('a\nX\nc\n'));
  if (!w.pf_diff(ap, an, bp, bn)) throw new Error('diff failed');
  const runs = Array.from(new Uint32Array(take().buffer)).join(',');
  if (runs !== '0,1,1,1,2,1,0,1') throw new Error('diff mismatch: ' + runs);
  const hay = te.encode('fn a() {\n    let x = 1;\n}\n');
  const [hp, hn] = put(hay), [np, nn] = put(te.encode('let  x = 1;\n'));
  if (!w.pf_find(hp, hn, np, nn)) throw new Error('find failed');
  const f = Array.from(new Uint32Array(take().buffer)).join(',');
  if (f !== '2,9,23,1') throw new Error('find mismatch: ' + f);
  // ROM lab: identify a GBA header and repair its complement check.
  const gba = new Uint8Array(0xc0); gba[3] = 0xea; gba[0xb2] = 0x96; te.encodeInto('PFTEST', gba.subarray(0xa0));
  const [gp, gn] = put(gba);
  if (w.pf_rom_identify(gp, gn) !== 3) throw new Error('rom identify mismatch');
  if (w.pf_rom_fix(gp, gn, 3) !== 2) throw new Error('rom fix did not repair');
  const fixed = take(); let sum = 0; for (let i = 0xa0; i <= 0xbd; i++) sum = (sum + fixed[i]) & 255;
  if (((sum + 0x19) & 255) !== 0) throw new Error('rom fix wrong complement');
  return true;
}

/** Copies the prebuilt Zig core into place after the same self-test. */
async function useZig(why) {
  const zig = join(root, 'zig', 'pf-core.wasm');
  if (!existsSync(zig)) return log(why + '; no Zig core either, TypeScript fallback will be used.');
  try {
    await selfTest(readFileSync(zig));
    mkdirSync(dirname(outFile), { recursive: true });
    copyFileSync(zig, outFile);
    log(why + '; using the Zig core (' + readFileSync(outFile).length + ' bytes, self-tested).');
  } catch (e) { rmSync(outFile, { force: true }); log('Zig core self-test failed (' + e.message + '); TypeScript fallback will be used.'); }
}

async function main() {
  if (process.env.PF_SKIP_RUST === '1') return useZig('Rust skipped (PF_SKIP_RUST=1)');
  let cargo = findCargo();
  const ci = !!(process.env.VERCEL || process.env.CI);
  if (!cargo && ci && process.env.PF_INSTALL_RUST !== '0') {
    log('installing a minimal Rust toolchain for the WebAssembly build…');
    run('sh', ['-c', 'curl --proto =https --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable --target wasm32-unknown-unknown'], { timeout: 240000 });
    cargo = findCargo();
  }
  if (!cargo) return useZig('Rust is not available');
  const rustup = cargo.replace(/cargo$/, 'rustup');
  run(rustup, ['target', 'add', 'wasm32-unknown-unknown'], { timeout: 180000 });
  const targetDir = join(root, '.cache', 'rust-target');
  const r = run(cargo, ['build', '--release', '--target', 'wasm32-unknown-unknown', '--manifest-path', join(root, 'rust', 'pf-core', 'Cargo.toml')], { env: { ...process.env, CARGO_TARGET_DIR: targetDir } });
  const built = join(targetDir, 'wasm32-unknown-unknown', 'release', 'pf_core.wasm');
  if (r.status !== 0 || !existsSync(built)) return useZig('Rust build did not complete');
  try {
    await selfTest(readFileSync(built));
    mkdirSync(dirname(outFile), { recursive: true });
    copyFileSync(built, outFile);
    log('built and self-tested: public/vendor/pf-core.wasm (' + readFileSync(outFile).length + ' bytes)');
  } catch (e) {
    rmSync(outFile, { force: true });
    await useZig('Rust self-test failed (' + e.message + ')');
  }
}

if (import.meta.url === 'file://' + process.argv[1]) main().catch((e) => useZig('error: ' + e.message));
