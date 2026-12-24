// Builds the GBA homebrew ROM and a colour-mod IPS patch for the "GBA homebrew" template.
// Needs clang + ld.lld + llvm-objcopy (any LLVM 15+). The outputs are committed, so deploys never need this.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), out = join(here, '..', '..', 'templates', 'gba'), tmp = join(here, '.build');
mkdirSync(tmp, { recursive: true }); mkdirSync(out, { recursive: true });
const run = (c, a) => { const r = spawnSync(c, a, { stdio: 'inherit' }); if (r.status !== 0) throw new Error(c + ' failed'); };
const cc = ['--target=armv4t-none-eabi', '-marm', '-mcpu=arm7tdmi', '-O2', '-ffreestanding', '-nostdlib', '-fno-builtin', '-fno-pic', '-c'];
run('clang', [...cc, join(here, 'crt0.s'), '-o', join(tmp, 'crt0.o')]);
run('clang', [...cc, join(here, 'main.c'), '-o', join(tmp, 'main.o')]);
run('ld.lld', ['-T', join(here, 'gba.ld'), join(tmp, 'crt0.o'), join(tmp, 'main.o'), '-o', join(tmp, 'rom.elf')]);
run('llvm-objcopy', ['-O', 'binary', join(tmp, 'rom.elf'), join(tmp, 'rom.bin')]);
let rom = new Uint8Array(readFileSync(join(tmp, 'rom.bin')));
const padded = new Uint8Array(Math.ceil(rom.length / 1024) * 1024); padded.set(rom); rom = padded;
let sum = 0; for (let i = 0xa0; i <= 0xbc; i++) sum += rom[i];
rom[0xbd] = (-(sum + 0x19)) & 0xff;                                  // header complement check
writeFileSync(join(out, 'spark-catcher.gba'), rom);
// Colour mod: find the PFPAL01 table and swap the four colours, then write an IPS patch.
const tag = Buffer.from('PFPAL01\0'), at = Buffer.from(rom).indexOf(tag);
if (at < 0) throw new Error('palette tag not found');
const rgb = (r, g, b) => r | (g << 5) | (b << 10);
const mod = rom.slice();
[rgb(31, 8, 20), rgb(8, 31, 31), rgb(31, 20, 4), rgb(31, 31, 18)].forEach((c, i) => { mod[at + 8 + i * 2] = c & 255; mod[at + 9 + i * 2] = c >> 8; });
const recs = [];                                                       // minimal IPS writer (records of changed runs)
for (let i = 0; i < rom.length;) { if (rom[i] === mod[i]) { i++; continue; } let j = i; while (j < rom.length && rom[j] !== mod[j] && j - i < 0xffff) j++; recs.push([i, mod.slice(i, j)]); i = j; }
const parts = [Buffer.from('PATCH')];
for (const [o, d] of recs) parts.push(Buffer.from([o >> 16, (o >> 8) & 255, o & 255, d.length >> 8, d.length & 255]), Buffer.from(d));
parts.push(Buffer.from('EOF'));
writeFileSync(join(out, 'color-mod.ips'), Buffer.concat(parts));
copyFileSync(join(here, 'main.c'), join(out, 'main.c'));
console.log('[gba] spark-catcher.gba ' + rom.length + ' bytes, palette at 0x' + at.toString(16) + ', ' + recs.length + ' patch record(s)');
