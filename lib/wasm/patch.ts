/* ROM patch codecs: IPS / UPS / BPS (apply + create) and CRC32.
   Primary engine: rust/pf-core compiled to public/vendor/pf-core.wasm during
   the Vercel build. Fallback: this TypeScript port, which mirrors the Rust
   line for line and is cross-checked byte-for-byte against Rust fixtures. */
import { vendorBase } from '../core/env';

export type PatchFormat = 'ips' | 'ups' | 'bps';
const MAX_OUTPUT = 512 * 1024 * 1024;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(d: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = CRC_TABLE[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

class Fail extends Error {}
class Reader {
  pos = 0;
  constructor(private b: Uint8Array, private end = b.length) {}
  get remaining() { return this.end - this.pos; }
  u8(): number { if (this.pos >= this.end) throw new Fail('patch ends early'); return this.b[this.pos++]; }
  bytes(n: number): Uint8Array { if (this.pos + n > this.end) throw new Fail('patch ends early'); const s = this.b.subarray(this.pos, this.pos + n); this.pos += n; return s; }
  be(n: number): number { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + this.u8(); return v; }
  vlq(): number {
    let data = 0, shift = 1;
    for (;;) {
      const x = this.u8();
      data += (x & 0x7f) * shift;
      if (x & 0x80) break;
      shift *= 128; data += shift;
      if (shift > 2 ** 49) throw new Fail('number too large');
    }
    if (!Number.isSafeInteger(data)) throw new Fail('number too large');
    return data;
  }
}
class Writer {
  private a: number[] = [];
  push(...b: number[]) { for (const x of b) this.a.push(x & 0xff); }
  bytes(s: ArrayLike<number>) { for (let i = 0; i < s.length; i++) this.a.push(s[i]); }
  vlq(v: number) { for (;;) { const x = v % 128; v = Math.floor(v / 128); if (v === 0) { this.a.push(0x80 | x); return; } this.a.push(x); v -= 1; } }
  u32le(v: number) { this.push(v, v >>> 8, v >>> 16, v >>> 24); }
  out(): Uint8Array { return Uint8Array.from(this.a); }
  crcFooter(src: Uint8Array, dst: Uint8Array): Uint8Array { this.u32le(crc32(src)); this.u32le(crc32(dst)); const body = this.out(); this.u32le(crc32(body)); return this.out(); }
}
const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const eq = (a: Uint8Array, s: string) => s.split('').every((c, i) => a[i] === c.charCodeAt(0));

/* ----- IPS ----- */
function ipsApply(src: Uint8Array, patch: Uint8Array): Uint8Array {
  const r = new Reader(patch);
  if (!eq(r.bytes(5), 'PATCH')) throw new Fail('not an IPS patch (missing PATCH header)');
  let out = src.slice();
  const grow = (n: number) => { if (out.length < n) { const g = new Uint8Array(n); g.set(out); out = g; } };
  for (;;) {
    const rec = r.bytes(3);
    if (eq(rec, 'EOF')) {
      if (r.remaining >= 3) { const n = r.be(3); if (n < out.length) out = out.slice(0, n); }
      return out;
    }
    const offset = (rec[0] << 16) | (rec[1] << 8) | rec[2];
    const size = r.be(2);
    let len = size, rle = -1;
    if (size === 0) { len = r.be(2); rle = r.u8(); }
    const end = offset + len;
    if (end > MAX_OUTPUT) throw new Fail('patch writes past the size limit');
    grow(end);
    if (rle >= 0) out.fill(rle, offset, end); else out.set(r.bytes(len), offset);
  }
}
function ipsCreate(src: Uint8Array, dst: Uint8Array): Uint8Array {
  if (dst.length > 0xffffff + 1) throw new Fail('IPS supports files up to 16 MiB; use BPS');
  const w = new Writer(); w.bytes([0x50, 0x41, 0x54, 0x43, 0x48]);
  const n = dst.length;
  const differs = (k: number) => k >= src.length || src[k] !== dst[k];
  let i = 0;
  while (i < n) {
    if (!differs(i)) { i++; continue; }
    let start = i;
    if (start === 0x454f46) start -= 1;
    let end = i;
    while (end < n && end - start < 0xffff) {
      if (differs(end)) { end++; continue; }
      let k = end;
      while (k < n && k - end < 6 && k < src.length && src[k] === dst[k]) k++;
      if (k < n && k - end < 6 && k - start < 0xffff) end = k; else break;
    }
    const len = end - start, run = dst.subarray(start, end);
    if (len >= 9 && run.every((b) => b === run[0])) w.push(start >> 16, start >> 8, start, 0, 0, len >> 8, len, run[0]);
    else { w.push(start >> 16, start >> 8, start, len >> 8, len); w.bytes(run); }
    i = end;
  }
  w.bytes([0x45, 0x4f, 0x46]);
  if (dst.length < src.length) w.push(n >> 16, n >> 8, n);
  return w.out();
}

/* ----- UPS ----- */
function upsApply(src: Uint8Array, patch: Uint8Array): Uint8Array {
  if (patch.length < 16 || !eq(patch, 'UPS1')) throw new Fail('not a UPS patch');
  const bodyEnd = patch.length - 12;
  if (u32le(patch, patch.length - 4) !== crc32(patch.subarray(0, patch.length - 4))) throw new Fail('UPS patch is corrupt (patch checksum)');
  const r = new Reader(patch, bodyEnd); r.pos = 4;
  const a = r.vlq(), b = r.vlq();
  const sc = crc32(src), ra = u32le(patch, bodyEnd), rb = u32le(patch, bodyEnd + 4);
  let outLen: number, expect: number;
  if (src.length === a && sc === ra) { outLen = b; expect = rb; }
  else if (src.length === b && sc === rb) { outLen = a; expect = ra; }
  else throw new Fail('this patch is for a different file (source checksum mismatch)');
  if (outLen > MAX_OUTPUT) throw new Fail('output too large');
  const out = new Uint8Array(outLen);
  out.set(src.subarray(0, Math.min(outLen, src.length)));
  let pos = 0;
  while (r.pos < bodyEnd) {
    pos += r.vlq();
    for (;;) { const x = r.u8(); if (pos < out.length) out[pos] ^= x; pos++; if (x === 0) break; }
  }
  if (crc32(out) !== expect) throw new Fail('result checksum mismatch');
  return out;
}
function upsCreate(src: Uint8Array, dst: Uint8Array): Uint8Array {
  const w = new Writer(); w.bytes([0x55, 0x50, 0x53, 0x31]); w.vlq(src.length); w.vlq(dst.length);
  const n = Math.max(src.length, dst.length);
  const at = (b: Uint8Array, i: number) => i < b.length ? b[i] : 0;
  let i = 0, last = 0;
  while (i < n) {
    if (at(src, i) === at(dst, i)) { i++; continue; }
    w.vlq(i - last);
    while (i < n && at(src, i) !== at(dst, i)) { w.push(at(src, i) ^ at(dst, i)); i++; }
    w.push(0); i++; last = i;
  }
  return w.crcFooter(src, dst);
}

/* ----- BPS ----- */
function bpsApply(src: Uint8Array, patch: Uint8Array): Uint8Array {
  if (patch.length < 16 || !eq(patch, 'BPS1')) throw new Fail('not a BPS patch');
  const bodyEnd = patch.length - 12;
  if (u32le(patch, patch.length - 4) !== crc32(patch.subarray(0, patch.length - 4))) throw new Fail('BPS patch is corrupt (patch checksum)');
  if (u32le(patch, bodyEnd) !== crc32(src)) throw new Fail('this patch is for a different file (source checksum mismatch)');
  const r = new Reader(patch, bodyEnd); r.pos = 4;
  const srcSize = r.vlq(), dstSize = r.vlq();
  if (srcSize !== src.length) throw new Fail('source size does not match the patch');
  if (dstSize > MAX_OUTPUT) throw new Fail('output too large');
  r.bytes(r.vlq());
  const out = new Uint8Array(dstSize);
  let o = 0, srcRel = 0, dstRel = 0;
  while (r.pos < bodyEnd) {
    const d = r.vlq(), len = Math.floor(d / 4) + 1, cmd = d % 4;
    if (o + len > dstSize) throw new Fail('patch writes past the output size');
    if (cmd === 0) { if (o + len > src.length) throw new Fail('source read out of range'); out.set(src.subarray(o, o + len), o); o += len; }
    else if (cmd === 1) { out.set(r.bytes(len), o); o += len; }
    else if (cmd === 2) {
      const v = r.vlq(); srcRel += v % 2 ? -Math.floor(v / 2) : Math.floor(v / 2);
      if (srcRel < 0 || srcRel + len > src.length) throw new Fail('source copy out of range');
      out.set(src.subarray(srcRel, srcRel + len), o); o += len; srcRel += len;
    } else {
      const v = r.vlq(); dstRel += v % 2 ? -Math.floor(v / 2) : Math.floor(v / 2);
      if (dstRel < 0) throw new Fail('target copy out of range');
      for (let k = 0; k < len; k++) { if (dstRel >= o) throw new Fail('target copy out of range'); out[o++] = out[dstRel++]; }
    }
  }
  if (o !== dstSize) throw new Fail('output size mismatch');
  if (crc32(out) !== u32le(patch, bodyEnd + 4)) throw new Fail('result checksum mismatch');
  return out;
}
function bpsCreate(src: Uint8Array, dst: Uint8Array): Uint8Array {
  const w = new Writer(); w.bytes([0x42, 0x50, 0x53, 0x31]); w.vlq(src.length); w.vlq(dst.length); w.vlq(0);
  const n = dst.length;
  let i = 0, dstRel = 0, lit = -1;
  const flush = (from: number, to: number) => { if (to > from) { w.vlq((to - from - 1) * 4 + 1); w.bytes(dst.subarray(from, to)); } };
  while (i < n) {
    let m = 0;
    while (i + m < n && i + m < src.length && src[i + m] === dst[i + m]) m++;
    if (m >= 4 || (m > 0 && i + m === n)) {
      if (lit >= 0) { flush(lit, i); lit = -1; }
      w.vlq((m - 1) * 4); i += m; continue;
    }
    let run = 1;
    while (i + run < n && dst[i + run] === dst[i]) run++;
    if (run >= 8) {
      if (lit >= 0) { flush(lit, i); lit = -1; }
      w.vlq(1); w.push(dst[i]);
      const delta = i - dstRel;
      w.vlq((run - 2) * 4 + 3);
      w.vlq(Math.abs(delta) * 2 + (delta < 0 ? 1 : 0));
      dstRel = i + run - 1; i += run; continue;
    }
    if (lit < 0) lit = i;
    i++;
  }
  if (lit >= 0) flush(lit, n);
  return w.crcFooter(src, dst);
}

export function detectPatch(p: Uint8Array): PatchFormat | null {
  return eq(p, 'PATCH') ? 'ips' : eq(p, 'UPS1') ? 'ups' : eq(p, 'BPS1') ? 'bps' : null;
}

/* ----- engine selection: Rust WASM first, TypeScript fallback ----- */
interface WasmCore { memory: WebAssembly.Memory; pf_alloc(n: number): number; pf_free(p: number, n: number): void; pf_out_ptr(): number; pf_out_len(): number; pf_err_ptr(): number; pf_err_len(): number; pf_crc32(p: number, n: number): number; pf_apply(sp: number, sn: number, pp: number, pn: number): number; pf_create(f: number, sp: number, sn: number, dp: number, dn: number): number; pf_diff?(ap: number, an: number, bp: number, bn: number): number; pf_find?(hp: number, hn: number, np: number, nn: number): number; pf_rom_identify?(p: number, n: number): number; pf_rom_header?(p: number, n: number, sys: number): number; pf_rom_fix?(p: number, n: number, sys: number): number; pf_rom_strings?(p: number, n: number, min: number, cap: number): number; pf_rom_palettes?(p: number, n: number, cap: number): number }
let wasm: WasmCore | null = null;
let wasmTried = false;
export type Engine = 'rust-wasm' | 'zig-wasm' | 'typescript';
export let engine: Engine = 'typescript';
export const engineName = (e: Engine) => (e === 'rust-wasm' ? 'Rust WebAssembly' : e === 'zig-wasm' ? 'Zig WebAssembly' : 'TypeScript');

/** Loads public/vendor/pf-core.wasm if the deploy built it. Safe to call often. */
/** Loads public/vendor/pf-core.wasm: the Rust build when the deploy could compile it, else the Zig build. */
export async function loadCore(url = vendorBase() + 'pf-core.wasm'): Promise<Engine> {
  if (wasmTried) return engine;
  wasmTried = true;
  try {
    const res = await fetch(url);
    if (!res.ok) return engine;
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
    wasm = instance.exports as unknown as WasmCore;
    const id = (instance.exports as { pf_engine?: () => number }).pf_engine;
    engine = typeof id === 'function' && id() === 2 ? 'zig-wasm' : 'rust-wasm';
  } catch { wasm = null; }
  return engine;
}
/** The loaded Rust core, or null when running on the TypeScript fallback. */
export function wasmCore(): WasmCore | null { return wasm; }
export function viaWasm(fn: (put: (b: Uint8Array) => [number, number]) => number): Uint8Array {
  const w = wasm!, allocs: [number, number][] = [];
  const put = (b: Uint8Array): [number, number] => { const p = w.pf_alloc(b.length); new Uint8Array(w.memory.buffer, p, b.length).set(b); allocs.push([p, b.length]); return [p, b.length]; };
  try {
    const ok = fn(put);
    if (!ok) throw new Fail(new TextDecoder().decode(new Uint8Array(w.memory.buffer, w.pf_err_ptr(), w.pf_err_len())));
    return new Uint8Array(w.memory.buffer, w.pf_out_ptr(), w.pf_out_len()).slice();
  } finally { allocs.forEach(([p, n]) => w.pf_free(p, n)); }
}

export function applyPatch(rom: Uint8Array, patch: Uint8Array): Uint8Array {
  const f = detectPatch(patch);
  if (!f) throw new Error('unknown patch format (expected IPS, UPS or BPS)');
  if (wasm) return viaWasm((put) => { const [sp, sn] = put(rom), [pp, pn] = put(patch); return wasm!.pf_apply(sp, sn, pp, pn); });
  return f === 'ips' ? ipsApply(rom, patch) : f === 'ups' ? upsApply(rom, patch) : bpsApply(rom, patch);
}
export function createPatch(format: PatchFormat, original: Uint8Array, modified: Uint8Array): Uint8Array {
  if (wasm) return viaWasm((put) => { const [sp, sn] = put(original), [dp, dn] = put(modified); return wasm!.pf_create(format === 'ips' ? 0 : format === 'ups' ? 1 : 2, sp, sn, dp, dn); });
  return format === 'ips' ? ipsCreate(original, modified) : format === 'ups' ? upsCreate(original, modified) : bpsCreate(original, modified);
}
/** TypeScript implementations, exported for cross-checking. */
export const ts = { ipsApply, ipsCreate, upsApply, upsCreate, bpsApply, bpsCreate };
