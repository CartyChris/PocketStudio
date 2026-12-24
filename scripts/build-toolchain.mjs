// Builds the in-browser C toolchain for GBA / DS homebrew into toolchain/dist/ (committed, so deploys never need it):
//   tcc-arm.wasm   TinyCC (ARM code generator) compiled to WebAssembly; compiles the user's C in the browser
//   *.o            start-up code and the pocket.h runtime, compiled with clang (better code than TinyCC)
//   headers.json   the headers the compiler sees
// Needs a system clang with the ARM target (any LLVM 15+), and to rebuild the compiler itself:
// @yowasp/clang (npm i --no-save @yowasp/clang) plus TinyCC's source: TINYCC_DIR=/path/to/tinycc
// (https://github.com/TinyCC/tinycc, built from commit 3d75aa81765c1231b00a54249e3febb3619f0fb0).
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'toolchain');
const src = join(root, 'src'), inc = join(root, 'include'), dist = join(root, 'dist');
mkdirSync(dist, { recursive: true });
const load = (dir) => Object.fromEntries(readdirSync(dir).map((f) => [f, readFileSync(join(dir, f))]));
/** ARM objects come from the system clang (the WebAssembly clang only targets WebAssembly). */
function obj(args, out) {
  const r = spawnSync('clang', [...args, '-o', join('dist', out)], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(out + ': clang failed');
  console.log('  ' + out + ' ' + readFileSync(join(dist, out)).length + ' bytes');
}

const arm = (cpu) => ['--target=armv4t-none-eabi', '-marm', '-mcpu=' + cpu, '-ffreestanding', '-fno-builtin', '-fno-pic', '-mno-unaligned-access', '-O2', '-c', '-Iinclude', '-Isrc'];
obj([...arm('arm7tdmi'), 'src/crt0-gba.s'], 'crt0-gba.o');
obj([...arm('arm7tdmi'), 'src/aeabi.s'], 'aeabi.o');
obj([...arm('arm7tdmi'), 'src/rt.c'], 'rt-gba.o');
obj([...arm('arm7tdmi'), 'src/crt0-nds9.s'], 'crt0-nds9.o');
obj([...arm('arm7tdmi'), 'src/crt0-nds7.s'], 'crt0-nds7.o');
obj([...arm('arm946e-s'), '-DPOCKET_NDS', 'src/rt.c'], 'rt-nds.o');
writeFileSync(join(dist, 'headers.json'), JSON.stringify(Object.fromEntries(readdirSync(inc).sort().map((f) => [f, readFileSync(join(inc, f), 'utf8')]))));

const tcc = process.env.TINYCC_DIR;
if (tcc) {
  const yowasp = process.env.YOWASP_CLANG ? pathToFileURL(join(process.env.YOWASP_CLANG, 'gen', 'bundle.js')).href : '@yowasp/clang';
  const { runClang } = await import(yowasp);
  const dec = new TextDecoder(); let log = '';
  const io = { stdout: (b) => b && (log += dec.decode(b)), stderr: (b) => b && (log += dec.decode(b)) };
  const files = {}; for (const f of readdirSync(tcc)) if (/\.(c|h|def)$/.test(f)) files[f] = readFileSync(join(tcc, f));
  const stub = {
    // Written here instead of running TinyCC's configure script.
    'config.h': ['#define TCC_VERSION "0.9.28rc"', '#define CONFIG_TCCDIR "/tcc"', '#define CONFIG_TCC_SEMLOCK 0', '#define CONFIG_TCC_BACKTRACE 0', '#define CONFIG_TCC_BCHECK 0',
      '#define CONFIG_TCC_PREDEFS 0', '#define CONFIG_TCC_SYSINCLUDEPATHS "/include"', '#define CONFIG_TCC_LIBPATHS "/lib"', '#define CONFIG_TCC_CRTPREFIX "/lib"', ''].join('\n'),
    // Each compile runs in a fresh WebAssembly instance, so an error can simply exit instead of unwinding.
    'setjmp.h': '#pragma once\n#include <stdlib.h>\ntypedef int jmp_buf[1];\n#define setjmp(b) 0\n#define longjmp(b, v) exit(1)\n'
  };
  const args = ['clang', '--target=wasm32-wasip1', '-Os', '-flto', '-w', '-DONE_SOURCE=1', '-DTCC_TARGET_ARM', '-DTCC_ARM_EABI', '-DTCC_ARM_VFP', '-Istub', '-Isrc',
    '-D_WASI_EMULATED_PROCESS_CLOCKS', '-D_WASI_EMULATED_SIGNAL', '-D_WASI_EMULATED_MMAN', 'src/tcc.c', '-lwasi-emulated-process-clocks', '-lwasi-emulated-signal', '-lwasi-emulated-mman',
    '-lc-printscan-long-double', '-Wl,--strip-all', '-Wl,-z,stack-size=1048576', '-o', 'tcc-arm.wasm'];
  try { const r = await runClang(args, { src: files, stub }, io); writeFileSync(join(dist, 'tcc-arm.wasm'), r['tcc-arm.wasm']); console.log('  tcc-arm.wasm ' + r['tcc-arm.wasm'].length + ' bytes'); }
  catch (e) { console.error(log); throw new Error('tcc-arm.wasm: ' + e.message); }
} else console.log('  (TINYCC_DIR not set: keeping the committed tcc-arm.wasm)');
console.log('[toolchain] done');
