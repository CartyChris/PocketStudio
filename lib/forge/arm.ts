/* Game Boy Advance and Nintendo DS: compile C with TinyCC, link, and write the cartridge header. */
import { BuildError, fail, type AssetLoader, type BuildIssue, type BuiltRom } from './types';
import { linkArm, type LinkInput } from './link';
import { runWasi } from './wasi';

let compiler: Promise<WebAssembly.Module> | null = null;
function loadCompiler(load: AssetLoader): Promise<WebAssembly.Module> {
  compiler ||= load('tcc-arm.wasm').then((b) => WebAssembly.compile(b as BufferSource)).catch((e) => { compiler = null; throw e; });
  return compiler;
}

export interface ArmProject { system: 'gba' | 'nds'; title: string; sources: Map<string, string>; name: string }

function parseDiagnostics(output: string): BuildIssue[] {
  const issues: BuildIssue[] = [];
  for (const line of output.split('\n')) {
    const m = /^(?:In file included from [^:]+:\d+:\s*)*([^:\n]+):(\d+):\s*(error|warning):\s*(.*)$/.exec(line.trim());
    if (m) issues.push({ file: m[1].replace(/^\//, ''), line: Number(m[2]), severity: m[3] as 'error' | 'warning', message: m[4] });
    else if (/^tcc: error:/.test(line)) issues.push({ file: '', line: 0, severity: 'error', message: line.replace(/^tcc: error:\s*/, '') });
  }
  return issues;
}
/** Comments and string contents blanked, line numbers kept. */
export const codeOnly = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, (m) => m.replace(/[^\n]/g, ' '));

export async function compileC(project: ArmProject, load: AssetLoader): Promise<{ objects: LinkInput[]; warnings: BuildIssue[] }> {
  const module = await loadCompiler(load), ENC = new TextEncoder();
  const headers = JSON.parse(new TextDecoder().decode(await load('headers.json'))) as Record<string, string>;
  const units = [...project.sources.keys()].filter((p) => p.endsWith('.c')).sort();
  if (!units.length) fail('no .c files to compile');
  const objects: LinkInput[] = [], warnings: BuildIssue[] = [], errors: BuildIssue[] = [];
  for (const [path, src] of project.sources) {
    const code = codeOnly(src), m = /\b(float|double)\b/.exec(code);
    if (m) errors.push({ file: path, line: code.slice(0, m.index).split('\n').length, severity: 'error', message: '"' + m[1] + '" is not available: this console has no floating-point unit. Use integers or fixed point (value << 8).' });
  }
  if (errors.length) throw new BuildError(errors);
  for (const unit of units) {
    const files = new Map<string, Uint8Array>();
    for (const [n, text] of Object.entries(headers)) files.set('include/' + n, ENC.encode(text));
    for (const [p, text] of project.sources) files.set(p, ENC.encode(text));
    const out = unit.replace(/\.c$/, '.o');
    const args = ['tcc', '-c', unit, '-o', out, '-nostdinc', '-I/include', '-I.', '-Wall', project.system === 'nds' ? '-DPOCKET_NDS' : '-DPOCKET_GBA'];
    const r = await runWasi(module, args, files);
    const found = parseDiagnostics(r.output);
    warnings.push(...found.filter((i) => i.severity === 'warning'));
    const obj = r.files.get(out);
    if (r.code !== 0 || !obj?.length) {
      const bad = found.filter((i) => i.severity === 'error');
      throw new BuildError(bad.length ? bad : [{ file: unit, line: 0, severity: 'error', message: r.output.trim().slice(0, 600) || 'the compiler failed' }]);
    }
    objects.push({ name: out, bytes: obj });
  }
  return { objects, warnings };
}

const ascii = (rom: Uint8Array, at: number, text: string, len: number) => { for (let i = 0; i < len; i++) rom[at + i] = i < text.length ? text.charCodeAt(i) : 0; };
export const cartTitle = (t: string) => (t.toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim() || 'HOMEBREW').slice(0, 12);
const cartCode = (t: string) => (t.toUpperCase().replace(/[^A-Z0-9]/g, '') + 'HMBW').slice(0, 4);

export function gbaHeaderSum(rom: Uint8Array): number { let s = 0; for (let i = 0xa0; i <= 0xbc; i++) s += rom[i]; return -(s + 0x19) & 0xff; }
export function crc16(b: Uint8Array, start: number, end: number): number {
  let c = 0xffff;
  for (let i = start; i < end; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1; }
  return c;
}

const lib = async (load: AssetLoader, name: string): Promise<LinkInput> => ({ name, bytes: await load(name), library: true });

export async function buildArm(project: ArmProject, load: AssetLoader): Promise<BuiltRom> {
  const { objects, warnings } = await compileC(project, load);
  const nds = project.system === 'nds', title = cartTitle(project.title);
  const inputs = [await lib(load, nds ? 'crt0-nds9.o' : 'crt0-gba.o'), ...objects, await lib(load, nds ? 'rt-nds.o' : 'rt-gba.o'), await lib(load, 'aeabi.o')];
  const linked = linkArm(inputs, nds ? { rom: 0x02000000 } : { rom: 0x08000000, ram: 0x03000000, ramSize: 16 * 1024, bigRam: 0x02000000, bigRamSize: 256 * 1024, fastCode: 24 * 1024 });
  let rom: Uint8Array;
  if (!nds) {
    rom = new Uint8Array(Math.ceil(linked.image.length / 1024) * 1024); rom.set(linked.image);
    ascii(rom, 0xa0, title, 12); ascii(rom, 0xac, cartCode(project.title), 4); ascii(rom, 0xb0, 'PS', 2);
    rom[0xbd] = gbaHeaderSum(rom);
  } else {
    const arm7 = linkArm([await lib(load, 'crt0-nds7.o')], { rom: 0x02380000 }).image;
    const up = (n: number) => Math.ceil(n / 512) * 512;
    // Code at 0x200 marks homebrew: retail cartridges start at 0x4000, where emulators expect an encrypted area.
    const off9 = 0x200, off7 = off9 + up(linked.image.length), total = off7 + up(arm7.length);
    rom = new Uint8Array(total); rom.set(linked.image, off9); rom.set(arm7, off7);
    const dv = new DataView(rom.buffer), w = (at: number, v: number) => dv.setUint32(at, v >>> 0, true);
    ascii(rom, 0, title, 12); ascii(rom, 0x0c, '####', 4); ascii(rom, 0x10, 'PS', 2);
    let cap = 0; while (0x20000 << cap < total) cap++;
    rom[0x14] = cap;
    w(0x20, off9); w(0x24, 0x02000000); w(0x28, 0x02000000); w(0x2c, up(linked.image.length));
    w(0x30, off7); w(0x34, 0x02380000); w(0x38, 0x02380000); w(0x3c, up(arm7.length));
    w(0x80, total); w(0x84, 0x200);
    dv.setUint16(0x15e, crc16(rom, 0, 0x15e), true);
  }
  const log = [(nds ? 'Nintendo DS' : 'Game Boy Advance') + ' ROM "' + title + '": ' + Math.ceil(rom.length / 1024) + ' KB, ' + (linked.ramUsed / 1024).toFixed(1) + ' KB of RAM for variables.' + (linked.fastCode ? ' ' + (linked.fastCode / 1024).toFixed(1) + ' KB of code runs from fast RAM.' : '')];
  return { rom, name: project.name + (nds ? '.nds' : '.gba'), system: project.system, log, issues: warnings };
}
