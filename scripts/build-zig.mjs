// Compiles zig/pf-core.zig to zig/pf-core.wasm (committed, so builds without Zig still have it) and self-tests it.
// Zig comes from PyPI (pip install ziglang) or a `zig` on PATH. Run: npm run build:zig
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { selfTest } from './build-wasm.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = join(root, '.cache', 'pf-core-zig.wasm'), out = join(root, 'zig', 'pf-core.wasm');
mkdirSync(dirname(tmp), { recursive: true });
const args = ['build-exe', join(root, 'zig', 'pf-core.zig'), '-target', 'wasm32-freestanding', '-fno-entry', '-rdynamic', '-O', 'ReleaseSmall', '-femit-bin=' + tmp];
let r = spawnSync('zig', args, { stdio: 'inherit' });
if (r.error || r.status !== 0) r = spawnSync('python3', ['-m', 'ziglang', ...args], { stdio: 'inherit' });
if (r.status !== 0) { console.error('[pf-core zig] no Zig compiler (pip install ziglang)'); process.exit(1); }
await selfTest(readFileSync(tmp));
copyFileSync(tmp, out);
console.log('[pf-core zig] built and self-tested zig/pf-core.wasm (' + readFileSync(out).length + ' bytes)');
