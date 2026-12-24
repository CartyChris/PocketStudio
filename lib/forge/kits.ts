/* C for the consoles that need a real compiler suite: cc65 (NES, PC Engine, Lynx, Atari 7800), SDCC (Game Boy, Master
   System, Game Gear), GCC with SGDK (Genesis), GCC for MIPS (Nintendo 64, PlayStation) and tcc816 with PVSnesLib (SNES).
   The compilers are the WebAssembly builds published by romdev (github.com/monteslu/romdev); the steps below follow its
   build recipes. Every tool runs in memory; see tool-runner.ts. */
import { BuildError, fail, type BuildIssue, type BuiltRom } from './types';
import { packFiles, runTool, type InputFile, type KitHost, type RunResult } from './tool-runner';

export type KitSystem = 'nes' | 'pce' | 'lynx' | 'a7800' | 'gb' | 'gbc' | 'sms' | 'gg' | 'snes' | 'genesis' | 'n64' | 'ps1';
export const KIT_SYSTEMS: { id: KitSystem; name: string; ext: string; compiler: string }[] = [
  { id: 'nes', name: 'NES / Famicom', ext: '.nes', compiler: 'cc65' }, { id: 'pce', name: 'PC Engine / TurboGrafx-16', ext: '.pce', compiler: 'cc65' },
  { id: 'lynx', name: 'Atari Lynx', ext: '.lnx', compiler: 'cc65' }, { id: 'a7800', name: 'Atari 7800', ext: '.a78', compiler: 'cc65' },
  { id: 'gb', name: 'Game Boy', ext: '.gb', compiler: 'SDCC' }, { id: 'gbc', name: 'Game Boy Color', ext: '.gbc', compiler: 'SDCC' },
  { id: 'sms', name: 'Master System', ext: '.sms', compiler: 'SDCC' }, { id: 'gg', name: 'Game Gear', ext: '.gg', compiler: 'SDCC' },
  { id: 'snes', name: 'Super Nintendo', ext: '.sfc', compiler: 'tcc816 + PVSnesLib' }, { id: 'genesis', name: 'Genesis / Mega Drive', ext: '.gen', compiler: 'GCC + SGDK' },
  { id: 'n64', name: 'Nintendo 64', ext: '.z64', compiler: 'GCC' }, { id: 'ps1', name: 'PlayStation', ext: '.exe', compiler: 'GCC' }
];
export interface KitProject {
  system: KitSystem; title: string; name: string; files: Map<string, string | Uint8Array>;
  /** Files compiled on their own; left out, every .c/.s/.asm that no other file includes. */
  sources?: string[];
}

const W = '/work/', dec = new TextDecoder();
const isC = (p: string) => /\.c$/i.test(p), isAsm = (p: string) => /\.(s|asm)$/i.test(p);
const text = (d: string | Uint8Array | undefined) => (typeof d === 'string' ? d : d ? dec.decode(d) : '');

/** Files that are translation units: what the manifest lists, or everything nobody includes. */
export function unitsOf(p: KitProject): string[] {
  if (p.sources?.length) { for (const s of p.sources) if (!p.files.has(s)) fail('"sources" names a file that is not in the project: ' + s, 'rom.json'); return p.sources; }
  const all = [...p.files.keys()].filter((f) => isC(f) || isAsm(f)), used = new Set<string>();
  for (const [f, d] of p.files) {
    if (typeof d !== 'string' || !/\.(c|h|s|asm|inc)$/i.test(f)) continue;
    const dir = f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : '';
    for (const m of d.matchAll(/^\s*[#.]\s*(?:include|INCLUDE)\s*["<]([^">]+)[">]/gm)) { used.add(m[1]); used.add(dir + m[1]); }
  }
  // hdr.asm is both included and linked on the SNES: it carries the cartridge header.
  const units = all.filter((f) => !used.has(f) || (p.system === 'snes' && f === 'hdr.asm'));
  if (!units.some(isC)) fail('add a main.c with a main() function');
  return units;
}

/* ---------- messages ---------- */
/** Turns any of the compilers' messages into file, line and plain text. */
export function parseLog(log: string, known: (f: string) => boolean): BuildIssue[] {
  const out: BuildIssue[] = [], seen = new Set<string>();
  const add = (file: string, line: number, message: string, severity: BuildIssue['severity']) => { const k = file + line + message; if (!seen.has(k)) { seen.add(k); out.push({ file, line, message, severity }); } };
  for (const raw of log.split('\n')) {
    const l = raw.trim(); let m = /^(?:\/work\/|\.\/)?([^\s:()]+\.\w+)[:(](\d+)\)?(?::\d+)?:?\s*(fatal error|error|warning)(?:\s+\d+)?\s*:\s*(.+)$/i.exec(l);
    if (m) { add(known(m[1]) ? m[1] : '', known(m[1]) ? +m[2] : 0, (known(m[1]) ? '' : m[1] + ': ') + m[4], /warn/i.test(m[3]) ? 'warning' : 'error'); continue; }
    if ((m = /undefined reference to [`'"]([^'"`]+)['"`]/.exec(l)) || (m = /Undefined Global '_?([^']+)'/.exec(l)) || (m = /Unresolved external '_?([^']+)'/.exec(l)) || (m = /reference to an unknown label "([^"]+)"/i.exec(l))) { add('', 0, '"' + m[1] + '" is used but never defined', 'error'); continue; }
    if ((m = /^(?:\/work\/)?([^\s:()]+\.\w+):(\d+):\s*(\S.*)$/.exec(l)) && known(m[1]) && !/warning|note/i.test(m[3])) add(m[1], +m[2], m[3], 'error');
  }
  return out;
}

class Build {
  log: string[] = []; warnings: BuildIssue[] = [];
  constructor(readonly p: KitProject, readonly host: KitHost, readonly sdk: InputFile[]) {}
  /** The project's own files, mounted at /work. */
  readonly mine: InputFile[] = [];
  known = (f: string) => this.p.files.has(f);
  check(what: string, r: RunResult, output: string, unit = ''): Uint8Array {
    const issues = parseLog(r.log, this.known), errors = issues.filter((i) => i.severity === 'error'), out = r.out[output];
    this.warnings.push(...issues.filter((i) => i.severity === 'warning' && i.file));
    if (r.code !== 0 || !out || !out.length) {
      if (errors.length) throw new BuildError(errors.slice(0, 20).map((e) => (e.file ? e : { ...e, file: unit })));
      fail(what + ' failed: ' + (r.log.trim().split('\n').slice(-4).join(' ').slice(0, 400) || 'no message'), unit);
    }
    return out!;
  }
  /** Compiles a unit unless the same text was compiled before with the same surroundings. */
  async object(unit: string, tag: string, make: () => Promise<Uint8Array>): Promise<Uint8Array> {
    const c = this.host.cache; if (!c) return make();
    let a = 0x811c9dc5, b = 5381;
    const eat = (s: string | Uint8Array) => { for (let i = 0; i < s.length; i++) { const v = typeof s === 'string' ? s.charCodeAt(i) : s[i]; a = Math.imul(a ^ v, 0x01000193); b = (Math.imul(b, 33) + v) | 0; } };
    eat(tag + unit); eat(this.p.files.get(unit) || '');
    for (const [f, d] of this.p.files) if (f !== unit && !isC(f)) { eat(f); eat(d); }
    for (const [f, d] of this.p.files) if (f !== unit && isC(f) && text(this.p.files.get(unit)).includes(f.split('/').pop()!)) { eat(f); eat(d); }
    const key = this.p.system + ':' + unit + ':' + (a >>> 0).toString(36) + (b >>> 0).toString(36), hit = c.get(key);
    if (hit) return hit;
    const o = await make(); c.set(key, o); if (c.size > 200) c.delete(c.keys().next().value!); return o;
  }
}
const flat = (unit: string) => unit.replace(/[^\w.-]/g, '_').replace(/\.\w+$/, '');

/* ---------- cc65: NES, PC Engine, Lynx, Atari 7800 ---------- */
async function cc65(b: Build): Promise<Uint8Array> {
  const t = { nes: 'nes', pce: 'pce', lynx: 'lynx', a7800: 'atari7800' }[b.p.system as 'nes'], objs: InputFile[] = [], files = [...b.sdk, ...b.mine];
  const units = unitsOf(b.p), crt0 = units.findIndex((u) => /crt0/i.test(u)); if (crt0 > 0) units.unshift(units.splice(crt0, 1)[0]);
  for (const u of units) {
    const o = await b.object(u, t, async () => {
      let src = W + u, extra: InputFile[] = [];
      if (isC(u)) {
        const r = await runTool(b.host, 'cc65', ['-t', t, '-I', '/share/cc65/include', '-I', '/work', '-o', '/tmp/out.s', W + u], files, ['/tmp/out.s']);
        src = '/tmp/out.s'; extra = [[src, b.check('cc65', r, src, u)]];
      }
      return b.check('ca65', await runTool(b.host, 'ca65', ['-t', t, '-I', '/share/cc65/asminc', '-I', '/work', '-o', '/tmp/out.o', src], [...files, ...extra], ['/tmp/out.o']), '/tmp/out.o', u);
    });
    objs.push([W + flat(u) + '.o', o]);
  }
  const own = [...b.p.files.keys()].find((f) => /\.cfg$/i.test(f)), std = b.sdk.find(([p]) => p === '/share/cc65/default.cfg');
  const cfg = own ? ['-C', W + own] : std ? ['-C', std[0]] : ['-t', t];
  return b.check('ld65', await runTool(b.host, 'ld65', [...cfg, '-o', '/tmp/out.bin', ...objs.map(([p]) => p), '/share/cc65/lib/' + t + '.lib'], [...files, ...objs], ['/tmp/out.bin']), '/tmp/out.bin');
}

/* ---------- SDCC: Game Boy, Master System, Game Gear ---------- */
/** Intel HEX to a plain image; gaps are filled with FF like an erased chip. */
export function ihxToBin(ihx: string, size: number): Uint8Array {
  let out = new Uint8Array(size).fill(0xff), base = 0;
  for (const l of ihx.split('\n')) {
    if (l[0] !== ':') continue; const at = (i: number) => parseInt(l.substr(1 + i * 2, 2), 16), n = at(0), type = at(3);
    if (type === 4) base = (at(4) << 24) | (at(5) << 16);
    if (type !== 0) continue; const a = base + ((at(1) << 8) | at(2));
    if (a + n > out.length) { const g = new Uint8Array(Math.max(a + n, out.length * 2)).fill(0xff); g.set(out); out = g; }
    for (let i = 0; i < n; i++) out[a + i] = at(4 + i);
  }
  return out;
}
async function sdcc(b: Build): Promise<Uint8Array> {
  const gb = b.p.system === 'gb' || b.p.system === 'gbc', port = gb ? 'sm83' : 'z80', as = gb ? 'sdasgb' : 'sdasz80', files = [...b.sdk, ...b.mine], objs: InputFile[] = [];
  const assemble = async (src: InputFile, u: string) => b.check(as, await runTool(b.host, as, ['-plosgff', '/tmp/out.rel', src[0]], [...files, src], ['/tmp/out.rel']), '/tmp/out.rel', u);
  const units = unitsOf(b.p), crt0 = units.findIndex((u) => /crt0/i.test(u)); if (crt0 < 0) fail('the project needs its start-up file (a crt0 .s file, as in the starter games)'); units.unshift(units.splice(crt0, 1)[0]);
  for (const u of units) objs.push([W + flat(u) + '.rel', await b.object(u, port, async () => {
    if (!isC(u)) return assemble([W + u, b.p.files.get(u)!], u);
    const pp = await runTool(b.host, 'mcpp', ['-I', '/share/sdcc/include', '-I', '/work', '-D__SDCC', '-D__SDCC_' + port, W + u, '/tmp/main.i'], files, ['/tmp/main.i']);
    const src = dec.decode(b.check('the preprocessor', pp, '/tmp/main.i', u));
    const cc = await runTool(b.host, 'sdcc', ['-m' + port, '--c1mode', '-o', '/tmp/main.asm'], [], ['/tmp/main.asm'], src);
    return assemble(['/tmp/main.s', b.check('SDCC', cc, '/tmp/main.asm', u)], u);
  })]);
  const r = await runTool(b.host, 'sdld', ['-n', '-mjwx', '-i', '-b', '_CODE=' + (gb ? '0x150' : '0x100'), '-b', '_DATA=' + (gb ? '0xc200' : '0xc000'), '-k', '/share/sdcc/lib/' + port, '/tmp/out.ihx', ...objs.map(([p]) => p), '-l', port + '.lib', '-e'], [...files, ...objs], ['/tmp/out.ihx']);
  if (/Undefined Global/.test(r.log)) r.code = r.code || 1;
  const rom = ihxToBin(dec.decode(b.check('the linker', r, '/tmp/out.ihx')), 0x8000);
  if (rom.length > 0x8000) fail('the game is larger than 32 KB, and bank switching is not set up in this project: shorten tables, or split graphics into fewer tiles');
  return gb ? fixGb(rom, b.p) : fixSega(rom, b.p.system === 'gg');
}
export function fixGb(rom: Uint8Array, p: { system: string; title: string }): Uint8Array {
  const color = p.system === 'gbc'; if (rom.subarray(0x104, 0x134).every((x) => x === 0xff)) rom.fill(0, 0x104, 0x134);
  const title = p.title.toUpperCase().replace(/[^ -_]/g, ' ').slice(0, 11); for (let i = 0; i < 15; i++) rom[0x134 + i] = i < title.length ? title.charCodeAt(i) : 0;
  rom[0x143] = color ? 0xc0 : 0; rom[0x144] = rom[0x145] = 0x30; rom[0x146] = 0;
  // A start-up file may declare a battery cartridge (type and RAM size); anything else is plain ROM.
  if (![0x03, 0x06, 0x0f, 0x10, 0x13, 0x1b, 0x1e].includes(rom[0x147])) rom[0x147] = rom[0x149] = 0; else if (rom[0x149] < 1 || rom[0x149] > 5) rom[0x149] = 2;
  rom[0x148] = Math.log2(rom.length / 0x8000); rom[0x14a] = 1; rom[0x14b] = 0x33; rom[0x14c] = 0;
  let x = 0; for (let i = 0x134; i <= 0x14c; i++) x = (x - rom[i] - 1) & 0xff; rom[0x14d] = x;
  let s = 0; for (let i = 0; i < rom.length; i++) if (i !== 0x14e && i !== 0x14f) s = (s + rom[i]) & 0xffff; rom[0x14e] = s >> 8; rom[0x14f] = s & 255;
  return rom;
}
export function fixSega(rom: Uint8Array, gg: boolean): Uint8Array {
  rom.set([0x54, 0x4d, 0x52, 0x20, 0x53, 0x45, 0x47, 0x41, 0, 0, 0, 0, 0, 0, 0, gg ? 0x7c : 0x4c], 0x7ff0);
  let s = 0; for (let i = 0; i < 0x7ff0; i++) s = (s + rom[i]) & 0xffff; rom[0x7ffa] = s & 255; rom[0x7ffb] = s >> 8;
  return rom;
}

/* ---------- SNES: tcc816 → wla-65816 → wlalink, with PVSnesLib ---------- */
async function snes(b: Build): Promise<Uint8Array> {
  const headers = b.sdk.filter(([p]) => /\.(h|inc)$/.test(p)), hdr = b.p.files.has('hdr.asm') ? [] : b.sdk.filter(([p]) => p === '/work/hdr.asm'), libs = b.sdk.filter(([p]) => p.endsWith('.obj')), objs: InputFile[] = [];
  const wla = async (src: string, extra: InputFile[], u: string) => b.check('wla-65816', await runTool(b.host, 'wla-65816', ['-I', '/work', '-x', '-o', '/tmp/main.o', src], [...hdr, ...b.mine, ...extra], ['/tmp/main.o']), '/tmp/main.o', u);
  for (const u of unitsOf(b.p)) objs.push([W + flat(u) + '.obj', await b.object(u, 'snes', async () => {
    if (!isC(u)) return wla(W + u, [], u);
    // The compiler names sections after the file, so each unit keeps its own name.
    const cc = await runTool(b.host, 'tcc816', ['-c', '-I', '/work', '-I', '/sdk', '-o', '/tmp/out.s', W + u], [...headers, ...b.mine], ['/tmp/out.s']), s = W + flat(u) + '.gen.asm';
    return wla(s, [[s, b.check('tcc816', cc, '/tmp/out.s', u)]], u);
  })]);
  const link = '[objects]\n' + ['crt0_snes', 'libm', 'libtcc', 'libc'].map((n) => '/lib/' + n + '.obj').concat(objs.map(([p]) => p)).join('\n') + '\n';
  const r = await runTool(b.host, 'wlalink', ['-d', '-A', '-c', '-b', '/work/link.txt', '/tmp/out.sfc'], [...libs, ...objs, ['/work/link.txt', link]], ['/tmp/out.sfc']);
  const code = b.check('the linker', r, '/tmp/out.sfc'), rom = new Uint8Array(Math.max(0x8000, 2 ** Math.ceil(Math.log2(code.length)))); rom.set(code); // cartridge chips come in powers of two
  rom[0x7fd7] = Math.log2(rom.length / 1024);
  if (!b.p.files.has('hdr.asm')) { const t = b.p.title.toUpperCase().replace(/[^ -_]/g, ' ').padEnd(21).slice(0, 21); for (let i = 0; i < 21; i++) rom[0x7fc0 + i] = t.charCodeAt(i); }
  rom.set([0xff, 0xff, 0, 0], 0x7fdc); let s = 0; for (let i = 0; i < rom.length; i++) s = (s + rom[i]) & 0xffff;
  rom.set([(s ^ 0xffff) & 255, (s ^ 0xffff) >> 8, s & 255, s >> 8], 0x7fdc);
  return rom;
}

/* ---------- GCC: Genesis (SGDK), Nintendo 64, PlayStation ---------- */
async function gcc(b: Build, k: { cc1: string; pre: string; cflags: string[]; aflags: string[]; lflags: string[]; script: string; first: string[]; libs: string[] }): Promise<Uint8Array> {
  const headers = b.sdk.filter(([p]) => /\.(h|i|inc)$/.test(p)), link = b.sdk.filter(([p]) => /\.(o|a|ld)$/.test(p)), objs: InputFile[] = [];
  for (const u of unitsOf(b.p)) objs.push([W + flat(u) + '.o', await b.object(u, k.pre, async () => {
    let src = W + u, extra: InputFile[] = [];
    if (isC(u)) {
      const r = await runTool(b.host, k.cc1, [...k.cflags, '-iquote', '/work', '-I', '/work', '-I', '/sdk', '-O2', '-Wall', src, '-o', '/tmp/out.s'], [...headers, ...b.mine], ['/tmp/out.s']);
      src = '/tmp/out.s'; extra = [[src, b.check('the C compiler', r, src, u)]];
    }
    return b.check('the assembler', await runTool(b.host, k.pre + '-as', [...k.aflags, '-I', '/work', src, '-o', '/tmp/out.o'], [...b.mine, ...extra], ['/tmp/out.o']), '/tmp/out.o', u);
  })]);
  const ld = await runTool(b.host, k.pre + '-ld', [...k.lflags, '-T', k.script, '-o', '/tmp/out.elf', '-L', '/lib', ...k.first, ...objs.map(([p]) => p), ...k.libs, '--no-warn-rwx-segments'], [...link, ...objs], ['/tmp/out.elf']);
  const elf = b.check('the linker', ld, '/tmp/out.elf');
  return b.check('objcopy', await runTool(b.host, k.pre + '-objcopy', ['-O', 'binary', '/tmp/in.elf', '/tmp/out.bin'], [['/tmp/in.elf', elf]], ['/tmp/out.bin']), '/tmp/out.bin');
}
const genesis = async (b: Build) => {
  const code = await gcc(b, { cc1: 'cc1-m68k', pre: 'm68k-elf', cflags: ['-mcpu=68000', '-DSGDK_GCC', '-fno-builtin', '-fms-extensions', '-ffunction-sections', '-fdata-sections', '-Wextra', '-Wno-unused-parameter', '-Wno-main'], aflags: ['-march=68000', '--register-prefix-optional', '--bitwise-or'], lflags: [], script: '/lib/genesis.ld', first: ['/lib/sega.o'], libs: ['-lmd', '-lgcc', '-lc'] });
  const rom = new Uint8Array(Math.max(0x20000, Math.ceil(code.length / 0x20000) * 0x20000)); rom.set(code);
  const put = (at: number, s: string, n: number) => { const t = s.toUpperCase().replace(/[^ -_]/g, ' ').padEnd(n).slice(0, n); for (let i = 0; i < n; i++) rom[at + i] = t.charCodeAt(i); };
  put(0x120, b.p.title, 48); put(0x150, b.p.title, 48); new DataView(rom.buffer).setUint32(0x1a4, rom.length - 1);
  let s = 0; for (let i = 0x200; i < rom.length; i += 2) s = (s + (rom[i] << 8) + rom[i + 1]) & 0xffff; rom[0x18e] = s >> 8; rom[0x18f] = s & 255;
  return rom;
};
const mips = (b: Build, big: boolean) => gcc(b, { cc1: 'cc1-mips', pre: 'mips-elf', cflags: [big ? '-meb' : '-mel', '-mabi=32', '-G0', '-ffreestanding', '-fno-builtin'], aflags: [big ? '-EB' : '-EL', '-mabi=32', '-G0'], lflags: [big ? '-EB' : '-EL'], script: '/lib/link.ld', first: ['/lib/crt0.o', '/lib/softint.o'], libs: big ? ['-lgcc', '-lc', '-lm'] : ['-lc', '-lm'] });
/** Boot code for the Nintendo 64: copies the first megabyte of the game to RAM and jumps to it (romdev, MIT). */
const IPL3 = [0x3c08a460, 0x24090400, 0xad090000, 0x3c091000, 0x35291000, 0xad090004, 0x3c09000f, 0x3529ffff, 0xad09000c, 0x8d0a0010, 0x314a0003, 0x1540fffd, 0, 0x3c0b8000, 0x356b0400, 0x01600008, 0];
const n64 = async (b: Build) => {
  const code = await mips(b, true); if (code.length > 0x100000) fail('the game is larger than 1 MB, the most this boot code loads');
  const rom = new Uint8Array(0x101000), v = new DataView(rom.buffer), t = b.p.title.toUpperCase().replace(/[^ -_]/g, ' ').padEnd(20).slice(0, 20);
  [0x80371240, 0xf, 0x80000400, 0x1444].forEach((x, i) => v.setUint32(i * 4, x)); for (let i = 0; i < 20; i++) rom[0x20 + i] = t.charCodeAt(i);
  v.setUint32(0x3c, 0x4e); IPL3.forEach((x, i) => v.setUint32(0x40 + i * 4, x)); rom.set(code, 0x1000); return rom;
};
const ps1 = async (b: Build) => {
  const code = await mips(b, false), out = new Uint8Array(2048 + Math.ceil(code.length / 2048) * 2048), v = new DataView(out.buffer);
  'PS-X EXE'.split('').forEach((c, i) => { out[i] = c.charCodeAt(0); });
  v.setUint32(0x10, 0x80010000, true); v.setUint32(0x18, 0x80010000, true); v.setUint32(0x1c, out.length - 2048, true); v.setUint32(0x30, 0x801ffff0, true);
  out.set(code, 2048); return out;
};

const RECIPE: Record<KitSystem, { packs: string[]; run: (b: Build) => Promise<Uint8Array> }> = {
  nes: { packs: ['cc65', 'cc65-nes'], run: cc65 }, pce: { packs: ['cc65', 'cc65-pce'], run: cc65 }, lynx: { packs: ['cc65', 'cc65-lynx'], run: cc65 }, a7800: { packs: ['cc65', 'cc65-atari7800'], run: cc65 },
  gb: { packs: ['sdcc'], run: sdcc }, gbc: { packs: ['sdcc'], run: sdcc }, sms: { packs: ['sdcc'], run: sdcc }, gg: { packs: ['sdcc'], run: sdcc },
  snes: { packs: ['snes'], run: snes }, genesis: { packs: ['genesis'], run: genesis }, n64: { packs: ['n64'], run: n64 }, ps1: { packs: ['ps1'], run: ps1 }
};
export async function buildKit(p: KitProject, host: KitHost): Promise<BuiltRom> {
  const r = RECIPE[p.system], info = KIT_SYSTEMS.find((k) => k.id === p.system)!;
  const sdk = (await Promise.all(r.packs.map((n) => host.pack(n)))).flatMap(packFiles), b = new Build(p, host, sdk), t0 = Date.now();
  for (const [f, d] of p.files) if (f !== 'rom.json') b.mine.push([W + f, d]);
  const rom = await r.run(b);
  return { rom, name: p.name + info.ext, system: p.system, issues: b.warnings.slice(0, 40), log: [`${info.name} ROM "${p.title}": ${Math.ceil(rom.length / 1024)} KB, compiled with ${info.compiler} in ${((Date.now() - t0) / 1000).toFixed(1)} s.`] };
}
