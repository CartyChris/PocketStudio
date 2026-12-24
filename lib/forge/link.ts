/* A small linker for 32-bit ARM ELF objects (what TinyCC and clang emit with -c).
   Code and constants go in ROM; initialised data is stored in ROM and copied to RAM by the start-up code. */
import { BuildError, fail } from './types';

export interface LinkInput { name: string; bytes: Uint8Array; library?: boolean }
export interface LinkLayout {
  rom: number; ram?: number; ramSize?: number; bigRam?: number; bigRamSize?: number;
  /** Bytes of `ram` that code may use. Code there runs without wait states, several times faster than from the cartridge. */
  fastCode?: number;
}
export interface Linked { image: Uint8Array; symbols: Map<string, number>; codeSize: number; ramUsed: number; bss: number; memBase: number; /** Bytes of code running from fast RAM. */ fastCode: number }

interface Section { name: string; type: number; flags: number; offset: number; size: number; link: number; info: number; align: number; addr: number }
interface Sym { name: string; value: number; size: number; bind: number; shndx: number }
interface Obj { name: string; library: boolean; bytes: Uint8Array; dv: DataView; sections: Section[]; syms: Sym[] }

const ALLOC = 2, WRITE = 1, EXEC = 4, NOBITS = 8, SYMTAB = 2, REL = 9, RELA = 4, UNDEF = 0, ABS = 0xfff1, COMMON = 0xfff2;
const align = (v: number, a: number) => (a > 1 ? Math.ceil(v / a) * a : v);

function parse(input: LinkInput): Obj {
  const b = input.bytes, dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 52 || dv.getUint32(0) !== 0x7f454c46 || b[4] !== 1 || dv.getUint16(18, true) !== 40) fail('not a 32-bit ARM object file', input.name);
  const shoff = dv.getUint32(32, true), shent = dv.getUint16(46, true), shnum = dv.getUint16(48, true), strndx = dv.getUint16(50, true);
  const dec = new TextDecoder();
  const cstr = (at: number) => { let e = at; while (e < b.length && b[e]) e++; return dec.decode(b.subarray(at, e)); };
  const raw = Array.from({ length: shnum }, (_, i) => { const o = shoff + i * shent, f = (k: number) => dv.getUint32(o + k * 4, true);
    return { nameOff: f(0), type: f(1), flags: f(2), offset: f(4), size: f(5), link: f(6), info: f(7), align: f(8) }; });
  const sections: Section[] = raw.map((s) => ({ ...s, name: cstr(raw[strndx].offset + s.nameOff), addr: 0 }));
  const symtab = sections.find((s) => s.type === SYMTAB);
  const syms: Sym[] = [];
  if (symtab) {
    const strs = sections[symtab.link].offset;
    for (let o = symtab.offset; o < symtab.offset + symtab.size; o += 16) {
      syms.push({ name: cstr(strs + dv.getUint32(o, true)), value: dv.getUint32(o + 4, true), size: dv.getUint32(o + 8, true), bind: b[o + 12] >> 4, shndx: dv.getUint16(o + 14, true) });
    }
  }
  return { name: input.name, library: !!input.library, bytes: b, dv, sections, syms };
}

const isAlloc = (s: Section) => !!(s.flags & ALLOC) && !s.name.startsWith('.ARM.ex') && s.size > 0;

function explain(name: string): string {
  if (/^__aeabi_[fd]|^__(float|fix|add|sub|mul|div)[sd]f/.test(name)) return 'floating-point maths is not available on this console (use integers or fixed point)';
  if (/^(printf|sprintf|puts|putchar)$/.test(name)) return '"' + name + '" is not available; draw text with pk_text() or pk_number()';
  if (/^(malloc|free|calloc|realloc)$/.test(name)) return '"' + name + '" is not available; use fixed-size arrays';
  if (name === 'main') return 'the game needs a function called main()';
  return '"' + name + '" is used but never defined';
}

export function linkArm(inputs: LinkInput[], layout: LinkLayout): Linked {
  const objs = inputs.map(parse);
  const inPlace = layout.ram === undefined;                          // DS: one block of RAM holds code and data
  // Global definitions. A game's own definition replaces a library one of the same name.
  interface Def { obj: Obj; sym: Sym; weak: boolean }
  const defs = new Map<string, Def>(), commons = new Map<string, { size: number; align: number; addr: number }>();
  for (const obj of objs) for (const sym of obj.syms) {
    if (sym.bind === 0 || !sym.name || sym.shndx === UNDEF) continue;
    if (sym.shndx === COMMON) { const c = commons.get(sym.name); commons.set(sym.name, { size: Math.max(sym.size, c?.size || 0), align: Math.max(sym.value, c?.align || 1), addr: 0 }); continue; }
    const weak = sym.bind === 2, old = defs.get(sym.name);
    if (!old || (old.obj.library && !obj.library) || (old.weak && !weak)) defs.set(sym.name, { obj, sym, weak });
    else if (!weak && !obj.library) fail('"' + sym.name + '" is defined twice (also in ' + old.obj.name + ')', obj.name);
  }
  // Layout: start-up code first, then code and constants; data and zeroed data follow.
  const place: { obj: Obj; s: Section }[] = objs.flatMap((obj) => obj.sections.filter(isAlloc).map((s) => ({ obj, s })));
  const code = place.filter((p) => !(p.s.flags & WRITE) && p.s.type !== NOBITS);
  code.sort((a, b) => (a.s.name === '.crt0' ? 0 : 1) - (b.s.name === '.crt0' ? 0 : 1));
  const data = place.filter((p) => p.s.flags & WRITE && p.s.type !== NOBITS);
  const bss = place.filter((p) => p.s.type === NOBITS);
  const sizeOf = (list: typeof data) => list.reduce((n, p) => align(n, p.s.align) + p.s.size, 0);
  const ramNeed = sizeOf(data) + sizeOf(bss) + [...commons.values()].reduce((n, c) => align(n, c.align) + c.size, 0);
  const small = !inPlace && ramNeed <= (layout.ramSize || 0);
  // Hot code goes to fast RAM: the drawing library first, then the game's own files, smallest first, while there is room.
  const fast = new Set<Section>(); let room = inPlace ? 0 : (layout.fastCode || 0) - (small ? ramNeed : 0) - 256;
  for (const p of code.filter((x) => x.s.flags & EXEC && x.s.name !== '.crt0').sort((x, y) => Number(y.obj.library) - Number(x.obj.library) || x.s.size - y.s.size)) if (p.s.size + 8 <= room) { fast.add(p.s); room -= p.s.size + 8; }
  // A branch reaches 32 MB, but cartridge and RAM are further apart: such calls go through an 8-byte jump placed next to the caller.
  const homeOf = (obj: Obj, sym: Sym): Section | undefined => { const d = sym.bind === 0 ? { obj, sym } : defs.get(sym.name); return d && d.sym.shndx !== ABS && d.sym.shndx !== COMMON ? d.obj.sections[d.sym.shndx] : undefined; };
  const jumpKey = (fromFast: boolean, obj: Obj, sym: Sym) => (fromFast ? 'f:' : 's:') + (sym.bind === 0 ? obj.name + ':' + obj.syms.indexOf(sym) : sym.name);
  const jumps = new Map<string, { fast: boolean; obj: Obj; sym: Sym; addr: number }>();
  if (fast.size) for (const obj of objs) for (const rel of obj.sections) {
    const from = rel.type === REL || rel.type === RELA ? obj.sections[rel.info] : undefined;
    if (!from || !isAlloc(from) || from.type === NOBITS) continue;
    for (let o = rel.offset; o < rel.offset + rel.size; o += rel.type === REL ? 8 : 12) {
      const info = obj.dv.getUint32(o + 4, true), type = info & 255, sym = obj.syms[info >>> 8], to = sym && (type === 1 || type === 28 || type === 29) ? homeOf(obj, sym) : undefined;
      if (to && fast.has(from) !== fast.has(to)) jumps.set(jumpKey(fast.has(from), obj, sym), { fast: fast.has(from), obj, sym, addr: 0 });
    }
  }
  let at = layout.rom;
  for (const p of code) if (!fast.has(p.s)) { at = align(at, p.s.align); p.s.addr = at; at += p.s.size; }
  at = align(at, 4);
  for (const j of jumps.values()) if (!j.fast) { j.addr = at; at += 8; }
  const fastLma = at, fastBase = layout.ram || 0;
  let f = fastBase;
  for (const p of code) if (fast.has(p.s)) { f = align(f, Math.max(4, p.s.align)); p.s.addr = f; f += p.s.size; }
  f = align(f, 4);
  for (const j of jumps.values()) if (j.fast) { j.addr = f; f += 8; }
  const fastEnd = f, codeEnd = fastLma + (fastEnd - fastBase);
  let ramBase = codeEnd, ramLimit = 0x370000;
  if (!inPlace) { ramBase = small ? fastEnd : layout.bigRam!; ramLimit = small ? layout.ramSize! : layout.bigRamSize!; }
  let r = ramBase;
  for (const p of data) { r = align(r, p.s.align); p.s.addr = r; r += p.s.size; }
  const dataEnd = align(r, 4);
  r = dataEnd;
  for (const p of bss) { r = align(r, p.s.align); p.s.addr = r; r += p.s.size; }
  for (const c of commons.values()) { r = align(r, c.align || 4); c.addr = r; r += c.size; }
  const bssEnd = align(r, 4);
  if (bssEnd - ramBase > ramLimit) fail('the game needs ' + Math.ceil((bssEnd - ramBase) / 1024) + ' KB of RAM for variables; ' + Math.floor(ramLimit / 1024) + ' KB is available (make large tables const so they stay in ROM)');

  const special = new Map<string, number>([['__data_start', ramBase], ['__data_end', dataEnd], ['__data_lma', inPlace ? ramBase : codeEnd], ['__bss_start', dataEnd], ['__bss_end', bssEnd],
    ['__fast_lma', fastLma], ['__fast_start', fastBase], ['__fast_end', fastEnd]]);
  const symbols = new Map<string, number>(special);
  const addrOf = (obj: Obj, sym: Sym): number => {
    if (sym.shndx === ABS) return sym.value;
    const sec = obj.sections[sym.shndx];
    return sec ? sec.addr + sym.value : 0;
  };
  for (const [name, d] of defs) symbols.set(name, addrOf(d.obj, d.sym));
  for (const [name, c] of commons) if (!defs.has(name)) symbols.set(name, c.addr);

  const imageEnd = inPlace ? dataEnd : codeEnd + (dataEnd - ramBase);
  if (imageEnd - layout.rom > 32 * 1024 * 1024) fail('the ROM would be larger than 32 MB');
  const image = new Uint8Array(imageEnd - layout.rom);
  const fileAt = (p: { s: Section }) => (fast.has(p.s) ? fastLma + (p.s.addr - fastBase) : !inPlace && p.s.flags & WRITE ? codeEnd + (p.s.addr - ramBase) : p.s.addr) - layout.rom;
  for (const p of [...code, ...data]) image.set(p.obj.bytes.subarray(p.s.offset, p.s.offset + p.s.size), fileAt(p));

  const out = new DataView(image.buffer), missing = new Map<string, string>(), problems: string[] = [];
  for (const obj of objs) for (const rel of obj.sections) {
    if (rel.type !== REL && rel.type !== RELA) continue;
    const target = obj.sections[rel.info];
    if (!target || !isAlloc(target) || target.type === NOBITS) continue;
    const ent = rel.type === REL ? 8 : 12;
    for (let o = rel.offset; o < rel.offset + rel.size; o += ent) {
      const off = obj.dv.getUint32(o, true), info = obj.dv.getUint32(o + 4, true), type = info & 255, sym = obj.syms[info >>> 8];
      if (!sym) continue;
      let S: number;
      if (sym.bind === 0) S = addrOf(obj, sym);
      else {
        const v = symbols.get(sym.name);
        if (v === undefined) { if (sym.bind !== 2) missing.set(sym.name, obj.name); S = 0; } else S = v;
      }
      const P = target.addr + off, q = fileAt({ s: target }) + off;
      const word = out.getUint32(q, true), extra = rel.type === RELA ? obj.dv.getInt32(o + 8, true) : null;
      if (type === 2 || type === 38) out.setUint32(q, (S + (extra ?? word)) >>> 0, true);                         // ABS32
      else if (type === 3) out.setUint32(q, (S + (extra ?? word) - P) >>> 0, true);                               // REL32
      else if (type === 1 || type === 28 || type === 29) {                                                          // B / BL
        const A = extra ?? ((word << 8) >> 6), jump = jumps.get(jumpKey(fast.has(target), obj, sym));
        const X = (jump ? jump.addr : S) + A - P;
        if (S && (X < -0x2000000 || X > 0x1fffffc || X & 3)) problems.push(obj.name + ': a call to "' + sym.name + '" cannot reach its target');
        out.setUint32(q, ((word & 0xff000000) | ((X >> 2) & 0x00ffffff)) >>> 0, true);
      } else if (type === 43 || type === 44) {                                                                      // MOVW / MOVT
        const A = extra ?? ((((((word >>> 4) & 0xf000) | (word & 0xfff)) << 16)) >> 16);
        const v = type === 43 ? (S + A) & 0xffff : ((S + A) >>> 16) & 0xffff;
        out.setUint32(q, ((word & 0xfff0f000) | ((v & 0xf000) << 4) | (v & 0xfff)) >>> 0, true);
      } else if (type !== 0 && type !== 40) problems.push(obj.name + ': unsupported relocation type ' + type);
    }
  }
  for (const j of jumps.values()) {                                                                                 // ldr pc, [pc, #-4]; .word target
    const q = (j.fast ? fastLma + j.addr - fastBase : j.addr) - layout.rom, to = j.sym.bind === 0 ? addrOf(j.obj, j.sym) : symbols.get(j.sym.name) || 0;
    out.setUint32(q, 0xe51ff004, true); out.setUint32(q + 4, to >>> 0, true);
  }
  if (missing.size) throw new BuildError([...missing].map(([n, file]) => ({ file: file.replace(/\.o$/, '.c'), line: 0, message: explain(n), severity: 'error' as const })));
  if (problems.length) fail(problems[0]);
  return { image, symbols, codeSize: codeEnd - layout.rom, ramUsed: bssEnd - ramBase, bss: bssEnd - dataEnd, memBase: ramBase, fastCode: fastEnd - fastBase };
}
