// Rebuilds the SDK packs in toolchain/kits/ (headers, start-up code and libraries the console C compilers link with) from
// the romdev packages. The results are committed, so an app build never needs this.
//   ROMDEV_DIR=/path/to/node_modules node scripts/make-kits.mjs      (needs romdevtools 0.176 and its toolchain packages)
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { load } from '../tests/rom/harness.mjs';
import { nodeKitHost, packageDir, root } from './kit-tools.mjs';

const { runTool } = await load('lib/forge/tool-runner');
const host = nodeKitHost(), out = join(root, 'toolchain', 'kits'); mkdirSync(out, { recursive: true });
const CC65 = join(packageDir('romdev-toolchain-cc65'), 'share', 'cc65'), SDCC = join(packageDir('romdev-toolchain-sdcc'), 'share', 'sdcc');
const GEN = join(packageDir('romdev-toolchain-m68k-gcc'), 'share', 'genesis', 'lib'), RD = join(packageDir('romdevtools'), 'src');
function walk(dir, keep, base = dir, list = []) { for (const n of readdirSync(dir).sort()) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, keep, base, list); else if (keep(relative(base, p))) list.push([relative(base, p), p]); } return list; }
const b64 = (p) => (p instanceof Uint8Array ? Buffer.from(p) : readFileSync(p)).toString('base64');
const texts = (prefix, list) => Object.fromEntries(list.map(([r, p]) => [prefix + r, readFileSync(p, 'utf8')]));
function save(name, pack) { const s = JSON.stringify({ text: pack.text || {}, bin: pack.bin || {} }); writeFileSync(join(out, name + '.json'), s); console.log(name.padEnd(16), (s.length / 1024).toFixed(0) + ' KB,', Object.keys(pack.text || {}).length, 'text,', Object.keys(pack.bin || {}).length, 'binary'); }
async function tool(name, argv, inputs, output) { const r = await runTool(host, name, argv, inputs, [output]); if (r.code || !r.out[output]?.length) throw new Error(name + ': ' + r.log.slice(-600)); return r.out[output]; }

/** GCC libraries without their debug records: a fraction of the size, same code. */
const slim = async (pre, p) => { try { return b64(await tool(pre + '-objcopy', ['--strip-debug', '/work/in.a', '/tmp/out.a'], [['/work/in.a', new Uint8Array(readFileSync(p))]], '/tmp/out.a')); } catch (e) { console.warn('  not slimmed: ' + p.split('/').pop() + ' (' + e.message.slice(0, 80) + ')'); return b64(p); } };

// cc65: shared headers, then one library and default memory layout per console.
save('cc65', { text: { ...texts('/share/cc65/include/', walk(join(CC65, 'include'), (r) => /\.h$/.test(r) && !/^(apple|atari(?!7800)|c128|c16|cbm(?!\.h)|cx16|geos|gamate|kim|mouse|em\.h|osic|pet|plus4|supervision|sym1|telestrat|vic20|creativision|rp6502|agat)/.test(r))), ...texts('/share/cc65/asminc/', walk(join(CC65, 'asminc'), (r) => /\.(inc|mac)$/.test(r) && !/^(apple|c128|c16|cx16|geos|gamate|kim|osic|pet|plus4|supervision|sym1|telestrat|vic20|creativision|rp6502|atari(?!7800)|vic2|ted|vdc|mega65)/.test(r))) } });
for (const t of ['nes', 'pce', 'lynx', 'atari7800']) save('cc65-' + t, { text: { ['/share/cc65/default.cfg']: readFileSync(t === 'pce' ? join(RD, 'toolchains', 'cc65', 'presets', 'pce', 'rom32k.cfg') : join(CC65, 'cfg', t + '.cfg'), 'utf8') }, bin: { ['/share/cc65/lib/' + t + '.lib']: b64(join(CC65, 'lib', t + '.lib')) } });

// SDCC: only what the Game Boy and Z80 ports use.
save('sdcc', { text: texts('/share/sdcc/include/', walk(join(SDCC, 'include'), (r) => /\.h$/.test(r) && !/^(mcs51|pic1|hc08|rab|z180|xa51|ds|mos|pdk|stm8|f8|r2k|r3k|ez80|tlcs|sst|hc|asm\/(?!sm83|z80|default))/.test(r))), bin: Object.fromEntries(['sm83', 'z80'].map((p) => ['/share/sdcc/lib/' + p + '/' + p + '.lib', b64(join(SDCC, 'lib', p, p + '.lib'))])) });

// SNES: PVSnesLib's headers and its runtime, assembled here from source.
{
  const lib = join(RD, 'platforms', 'snes', 'lib', 'pvsneslib'), inc = walk(join(lib, 'include'), (r) => /\.(h|asm|inc|i)$/.test(r)), src = walk(join(lib, 'source'), (r) => /\.(asm|inc|i)$/.test(r));
  const files = [...src, ...inc].map(([r, p]) => ['/work/' + r, readFileSync(p, 'utf8')]); files.push(['/work/comp_defs.asm', '; HIROM / FASTROM definitions\n.SLOWROM\n']);
  const libc = Buffer.from(await tool('tcc816', ['-c', '-I', '/work', '-o', '/tmp/out.s', '/work/libc_c.c'], [...files, ['/work/libc_c.c', readFileSync(join(lib, 'source', 'libc_c.c'), 'utf8')]], '/tmp/out.s')).toString();
  files.push(['/work/libc_c.asm', libc.replace(/^\s*\.include\s+"hdr\.asm".*$/im, '')]);
  const bin = {}; for (const u of ['crt0_snes', 'libm', 'libtcc', 'libc']) bin['/lib/' + u + '.obj'] = b64(await tool('wla-65816', ['-I', '/work', '-x', '-d', '-o', '/tmp/o', '/work/' + u + '.asm'], files, '/tmp/o'));
  save('snes', { text: { ...texts('/sdk/', inc.filter(([r]) => /\.(h|inc)$/.test(r))), '/work/hdr.asm': readFileSync(join(lib, 'include', 'hdr.asm'), 'utf8') }, bin });
}
// Genesis: SGDK's headers, its library, and the start-up code with the cartridge header in front.
{
  const S = join(GEN, 'sgdk'), headers = walk(join(S, 'include'), (r) => /\.(h|i|inc)$/.test(r)).map(([r, p]) => ['/sdk/' + r, readFileSync(p, 'utf8')]);
  const sys = walk(join(GEN, 'c'), (r) => /\.h$/.test(r)).map(([r, p]) => ['/sdk/' + r.replace(/^(sys-)?include\//, ''), readFileSync(p, 'utf8')]);
  const cc = ['-mcpu=68000', '-DSGDK_GCC', '-fno-builtin', '-fms-extensions', '-I', '/sdk', '-O2'];
  const hs = await tool('cc1-m68k', [...cc, '/work/h.c', '-o', '/tmp/h.s'], [...sys, ...headers, ['/work/h.c', readFileSync(join(S, 'rom_header.c'), 'utf8')]], '/tmp/h.s');
  const ho = await tool('m68k-elf-as', ['-march=68000', '/work/h.s', '-o', '/tmp/h.o'], [['/work/h.s', hs]], '/tmp/h.o'), hb = await tool('m68k-elf-objcopy', ['-O', 'binary', '/work/h.o', '/tmp/h.bin'], [['/work/h.o', ho]], '/tmp/h.bin');
  const sega = await tool('m68k-elf-as', ['-march=68000', '-I', '/work', '--register-prefix-optional', '--bitwise-or', '/work/sega.s', '-o', '/tmp/sega.o'], [['/work/sega.s', readFileSync(join(S, 'sega.preprocessed.s'), 'utf8')], ['/work/out/rom_header.bin', hb]], '/tmp/sega.o');
  save('genesis', { text: { ...Object.fromEntries([...sys, ...headers]), '/lib/genesis.ld': readFileSync(join(S, 'md.ld'), 'utf8') }, bin: { '/lib/sega.o': b64(sega), '/lib/libmd.a': await slim('m68k-elf', join(S, 'libmd.seed.a')), ...Object.fromEntries(await Promise.all(['libgcc.a', 'libc.a', 'libm.a'].map(async (n) => ['/lib/' + n, await slim('m68k-elf', join(GEN, 'c', n))]))) } });
}
// Nintendo 64 (big endian) and PlayStation (little endian): start-up code, link script and the C library.
for (const [name, e, big] of [['n64', 'be', true], ['ps1', 'el', false]]) {
  const L = join(RD, 'toolchains', 'mips-c', 'lib'), end = big ? ['-meb', '-EB'] : ['-mel', '-EL'], as = async (s) => tool('mips-elf-as', [end[1], '-mabi=32', '-G0', '/work/a.s', '-o', '/tmp/a.o'], [['/work/a.s', s]], '/tmp/a.o');
  const soft = await tool('cc1-mips', [end[0], '-mabi=32', '-O2', '-G0', '-ffreestanding', '-fno-builtin', '/work/s.c', '-o', '/tmp/s.s'], [['/work/s.c', readFileSync(join(L, 'softint.c'), 'utf8')]], '/tmp/s.s');
  save(name, { text: { '/lib/link.ld': readFileSync(join(L, name + '.ld'), 'utf8') }, bin: { '/lib/crt0.o': b64(await as(readFileSync(join(L, name + '-crt0.s'), 'utf8'))), '/lib/softint.o': b64(await as(soft)), ...Object.fromEntries(await Promise.all((big ? ['libc.a', 'libm.a', 'libgcc.a'] : ['libc.a', 'libm.a']).map(async (n) => ['/lib/' + n, await slim('mips-elf', join(L, e, n))]))) } });
}
