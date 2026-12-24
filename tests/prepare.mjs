// Prepares cross-check inputs for the unit tests (both steps are optional; tests skip what is missing):
//  1. Rust fixtures: cargo test with PF_FIXTURES writes patch and text fixtures from the Rust core.
//  2. ABI stub: a tiny C wasm with pf-core's exports, so the JS glue is tested without a wasm32 Rust toolchain.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'tests', '.out');
mkdirSync(join(out, 'fixtures'), { recursive: true });
const r1 = spawnSync('cargo', ['test', '--quiet', '--manifest-path', join(root, 'rust', 'pf-core', 'Cargo.toml'), 'write_'], { env: { ...process.env, PF_FIXTURES: join(out, 'fixtures') }, stdio: 'inherit' });
console.log('[prepare] rust fixtures: ' + (r1.status === 0 ? 'ok' : 'skipped (cargo unavailable or failed)'));
const r2 = spawnSync('clang', ['--target=wasm32', '-O2', '-nostdlib', '-Wl,--no-entry', '-Wl,--export-dynamic', '-o', join(out, 'abi-stub.wasm'), join(root, 'tests', 'abi', 'stub.c')], { stdio: 'inherit' });
console.log('[prepare] abi stub: ' + (r2.status === 0 ? 'ok' : 'skipped (clang/wasm-ld unavailable)'));
