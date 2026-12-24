// RAM search: find where a game keeps a value (lives, position, health) by playing it and narrowing candidates.
// Works on console addresses in the console's own byte order, whatever order the emulator stores its memory in.
import { maskOf, type Machine, type Region } from '../pocketcore/runtime';
import type { CoreSystem } from '../pocketcore/systems';

export type Size = 1 | 2 | 4;
export type Filter =
  | { op: 'eq' | 'ne' | 'gt' | 'lt'; value: number }
  | { op: 'changed' | 'unchanged' | 'increased' | 'decreased' }
  | { op: 'changed_by'; value: number };                            // now - before; negative means it went down
export interface Hit { address: number; value: number; previous: number }
/** One step of a button script: hold these buttons for this many frames. */
export interface Step { buttons: string[]; frames: number }

/** "right:30, 10, a+right:5" → steps. A bare number waits. The step list of game.play is understood as well. */
export function parseScript(src: unknown): Step[] {
  let list: unknown = src; if (typeof src === 'string' && /^\s*[[{]/.test(src)) try { list = JSON.parse(src); } catch { /* read it as text */ }
  if (list && typeof list === 'object') return (Array.isArray(list) ? list : [list]).flatMap((s: Record<string, unknown> | string | number) => {
    if (typeof s !== 'object') return parseScript(String(s));
    const v = s.press ?? s.hold ?? s.tap ?? [], buttons = (Array.isArray(v) ? v : [v]).flatMap((b) => String(b).toLowerCase().split(/[+, ]+/)).filter(Boolean), frames = Number(s.frames ?? s.wait ?? (buttons.length ? ('hold' in s ? 30 : 6) : 0));
    for (const b of buttons) if (!maskOf([b])) throw new Error('unknown button "' + b + '"; use up down left right a b x y l r start select');
    return frames > 0 ? [{ buttons, frames: Math.min(36000, Math.trunc(frames)) }, ...(buttons.length && !('hold' in s) ? [{ buttons: [], frames: 6 }] : [])] : [];
  });
  const text = String(src ?? '');
  return text.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = /^(?:([a-z0-9+ ]*?)\s*[: ]\s*)?(\d+)$/i.exec(s) || /^([a-z0-9+]+)$/i.exec(s);
    if (!m) throw new Error('cannot read the step "' + s + '"; write "right:30" (hold right for 30 frames) or "30" (wait)');
    const buttons = (m[1] || '').toLowerCase().split('+').map((b) => b.trim()).filter((b) => b && b !== 'wait' && b !== 'none');
    for (const b of buttons) if (!maskOf([b])) throw new Error('unknown button "' + b + '"; use up down left right a b x y l r start select');
    return { buttons, frames: Math.min(36000, m[2] === undefined ? 1 : Number(m[2])) };
  });
}
export function play(m: Machine, steps: Step[], each?: () => void): number {
  let n = 0;
  for (const s of steps) { m.pad(maskOf(s.buttons)); if (each) for (let i = 0; i < s.frames; i++) { m.run(1, false); each(); } else m.run(s.frames, false); n += s.frames; }
  m.pad(0);
  return n;
}

export const isBig = (sys: CoreSystem) => sys.cpu === '68000';
/** Genesis RAM sits in the emulator as native 16-bit words, so its bytes come in swapped pairs. */
const swapped = (sys: CoreSystem) => sys.id === 'segaMD';

export function peek(m: Machine, sys: CoreSystem, address: number, size: Size): number | null {
  let v = 0;
  for (let i = 0; i < size; i++) {
    const a = address + (isBig(sys) ? i : size - 1 - i), b = m.read(swapped(sys) ? a ^ 1 : a, 1);
    if (!b) return null;
    v = v * 256 + b[0];
  }
  return v;
}
export function poke(m: Machine, sys: CoreSystem, address: number, size: Size, value: number): boolean {
  let ok = true, v = value < 0 ? value + 256 ** size : value;
  for (let i = 0; i < size; i++) { const a = address + (isBig(sys) ? size - 1 - i : i); ok = m.write(swapped(sys) ? a ^ 1 : a, Uint8Array.of(v % 256)) && ok; v = Math.floor(v / 256); }
  return ok;
}

interface Block { start: number; now: Uint8Array; before: Uint8Array; region: Region }
export class RamSearch {
  private blocks: Block[] = [];
  /** One flag per byte of every block: still a candidate. */
  private alive: Uint8Array[] = [];
  readonly regions: { start: number; size: number }[];
  constructor(private m: Machine, private sys: CoreSystem, public size: Size = 1, opts: { from?: number; to?: number; aligned?: boolean } = {}) {
    const step = opts.aligned ?? (sys.cpu === 'arm' || sys.cpu === '68000') ? size : 1, seen = new Set<number>();
    for (const r of m.regions()) {
      // Mirrors of the same memory would report every hit several times; huge windows are cartridge space, not RAM.
      // Addresses from 0x80000000 up are the emulator's own labels for video memory, which the CPU cannot reach.
      if (!r.writable || r.size > 0x100000 || r.start >= 0x80000000 || seen.has(r.ptr) || r.start + r.size <= (opts.from ?? 0) || r.start > (opts.to ?? 0xffffffff)) continue;
      seen.add(r.ptr);
      const now = this.grab(r), alive = new Uint8Array(r.size);
      for (let i = 0; i + size <= r.size; i += step) { const a = r.start + i; if (a >= (opts.from ?? 0) && a <= (opts.to ?? 0xffffffff)) alive[i] = 1; }
      this.blocks.push({ start: r.start, now, before: now, region: r }); this.alive.push(alive);
    }
    if (!this.blocks.length) throw new Error('this emulator shows no writable memory' + (opts.from !== undefined ? ' in that range' : ''));
    this.regions = this.blocks.map((b) => ({ start: b.start, size: b.now.length }));
  }
  private grab(r: Region): Uint8Array {
    const s = this.m.view(r).slice();
    if (swapped(this.sys)) for (let i = 0; i + 1 < s.length; i += 2) { const t = s[i]; s[i] = s[i + 1]; s[i + 1] = t; }
    return s;
  }
  private get(b: Uint8Array, i: number): number {
    if (this.size === 1) return b[i];
    let v = 0; const big = isBig(this.sys);
    for (let k = 0; k < this.size; k++) v = v * 256 + b[i + (big ? k : this.size - 1 - k)];
    return v;
  }
  get count(): number { let n = 0; for (const a of this.alive) for (let i = 0; i < a.length; i++) n += a[i]; return n; }
  /** Remembers the current values without dropping anything: the next "changed" compares with this moment. */
  mark(): void { for (const b of this.blocks) b.now = this.grab(b.region); }
  /** Compares memory now with the last snapshot, keeps what matches, and takes a new snapshot. */
  filter(f: Filter): number {
    const wrap = 256 ** this.size, want = 'value' in f ? ((f.value % wrap) + wrap) % wrap : 0;
    this.blocks.forEach((b, k) => {
      b.before = b.now; b.now = this.grab(b.region);
      const alive = this.alive[k];
      for (let i = 0; i < alive.length; i++) {
        if (!alive[i]) continue;
        const v = this.get(b.now, i), p = this.get(b.before, i);
        const keep = f.op === 'eq' ? v === want : f.op === 'ne' ? v !== want : f.op === 'gt' ? v > want : f.op === 'lt' ? v < want
          : f.op === 'changed' ? v !== p : f.op === 'unchanged' ? v === p : f.op === 'increased' ? v > p : f.op === 'decreased' ? v < p
          : (v - p + wrap) % wrap === want;
        if (!keep) alive[i] = 0;
      }
    });
    return this.count;
  }
  list(max = 50): Hit[] {
    const out: Hit[] = [];
    this.blocks.forEach((b, k) => { const a = this.alive[k]; for (let i = 0; i < a.length && out.length < max; i++) if (a[i]) out.push({ address: b.start + i, value: this.get(b.now, i), previous: this.get(b.before, i) }); });
    return out;
  }
}

/** Values of some addresses while a button script runs, sampled every `every` frames. */
export function watch(m: Machine, sys: CoreSystem, addresses: number[], size: Size, steps: Step[], every = 1): { frames: number; series: number[][] } {
  const series = addresses.map((a) => { const v = peek(m, sys, a, size); if (v === null) throw new Error('no memory at 0x' + a.toString(16)); return [v]; });
  let n = 0;
  const frames = play(m, steps, () => { if (++n % every === 0) addresses.forEach((a, i) => series[i].push(peek(m, sys, a, size)!)); });
  return { frames, series };
}

/** Proves what an address does: the same script twice from the same moment, once with the value held. */
export function freezeTest(m: Machine, sys: CoreSystem, address: number, size: Size, value: number, steps: Step[]): { normal: number; held: number; pixels: number; total: number; before: number; normalPicture: Uint8ClampedArray; heldPicture: Uint8ClampedArray; w: number; h: number } {
  const state = m.saveState(), before = peek(m, sys, address, size);
  if (before === null) throw new Error('no memory at 0x' + address.toString(16));
  play(m, steps); m.run(1, true);
  const p = m.picture(), normalPicture = p.data.slice(), normal = peek(m, sys, address, size)!;
  m.loadState(state);
  if (!poke(m, sys, address, size, value)) throw new Error('0x' + address.toString(16) + ' cannot be written');
  play(m, steps, () => poke(m, sys, address, size, value)); m.run(1, true);
  const q = m.picture(), heldPicture = q.data.slice(), held = peek(m, sys, address, size)!;
  let pixels = 0;
  for (let i = 0; i < Math.min(normalPicture.length, heldPicture.length); i += 4) if (normalPicture[i] !== heldPicture[i] || normalPicture[i + 1] !== heldPicture[i + 1] || normalPicture[i + 2] !== heldPicture[i + 2]) pixels++;
  m.loadState(state);
  return { normal, held, pixels, total: q.w * q.h, before, normalPicture, heldPicture, w: q.w, h: q.h };
}
