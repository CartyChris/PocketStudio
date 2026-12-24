// Finding things in a ROM: byte patterns, text in unknown encodings, pointers, free space, differences.
import { romMap, showAddress } from './map';

/** "A9 ?? 8D 00 20": hex pairs, ?? matches anything. */
export function findBytes(b: Uint8Array, pattern: string, max = 100): number[] {
  const p = (pattern.replace(/0x|\$|[\s,]/gi, '').match(/../g) || []).map((x) => (x === '??' ? -1 : /^[0-9a-f]{2}$/i.test(x) ? parseInt(x, 16) : NaN));
  if (!p.length || p.some(Number.isNaN) || p.every((x) => x < 0)) throw new Error('write the pattern as hex pairs, with ?? for any byte: "A9 ?? 8D 00 20"');
  const out: number[] = [];
  outer: for (let i = 0; i + p.length <= b.length && out.length < max; i++) { for (let k = 0; k < p.length; k++) if (p[k] >= 0 && b[i + k] !== p[k]) continue outer; out.push(i); }
  return out;
}

export interface TextHit { offset: number; /** Bytes per letter: 2 for wide encodings. */ step: number; /** Byte that means "A" and "a" (absent when the word has no such letters). */ upper?: number; lower?: number; ascii: boolean; table: Record<string, number> }
/** Relative search: a word is found by the distances between its letters, so any alphabetical encoding works. Upper and lower case may sit apart. */
export function relativeSearch(b: Uint8Array, word: string, max = 50): TextHit[] {
  const c = Array.from(word), kind = (ch: string) => (/[A-Z]/.test(ch) ? 0 : /[a-z]/.test(ch) ? 1 : /[0-9]/.test(ch) ? 2 : 3), ORG = ['A', 'a', '0'];
  if (c.filter((ch) => kind(ch) < 2).length < 3) throw new Error('relative search needs a word with at least 3 letters');
  const rel = c.map((ch) => { const k = kind(ch); return { k, d: k < 3 ? ch.charCodeAt(0) - ORG[k].charCodeAt(0) : 0 }; }), out: TextHit[] = [];
  const letters = rel.filter((r) => r.k < 2);
  if (new Set(letters.map((r) => r.k + ':' + r.d)).size < 2) throw new Error('that word repeats one letter; use a more varied word');
  for (const step of [1, 2]) for (let i = 0; i + (c.length - 1) * step < b.length && out.length < max; i++) {
    const base: (number | undefined)[] = [undefined, undefined, undefined];
    let ok = true;
    for (let k = 0; k < rel.length && ok; k++) {
      const r = rel[k]; if (r.k === 3) continue;
      const v = b[i + k * step] - r.d;
      if (base[r.k] === undefined) { base[r.k] = v; if (v < 0 || v + (r.k < 2 ? 25 : 9) > 255) ok = false; } else if (base[r.k] !== v) ok = false;
    }
    if (!ok) continue;
    // A 2-byte hit must have one constant filler byte, else it is chance.
    if (step === 2 && rel.some((_, k) => k > 0 && i + k * 2 - 1 < b.length && b[i + k * 2 - 1] !== b[i + 1])) continue;
    const table: Record<string, number> = {};
    for (const [k, n] of [[0, 26], [1, 26], [2, 10]] as const) if (base[k] !== undefined) for (let j = 0; j < n; j++) table[String.fromCharCode(ORG[k].charCodeAt(0) + j)] = base[k]! + j;
    rel.forEach((r, k) => { if (r.k === 3) table[c[k]] = b[i + k * step]; });
    out.push({ offset: i, step, upper: base[0], lower: base[1], ascii: step === 1 && (base[0] ?? 65) === 65 && (base[1] ?? 97) === 97, table });
  }
  return out.sort((x, y) => Number(y.ascii) - Number(x.ascii) || x.step - y.step);
}
export function encodeText(text: string, table: Record<string, number>, step = 1): Uint8Array {
  const out = new Uint8Array(text.length * step);
  Array.from(text).forEach((c, i) => { if (table[c] === undefined) throw new Error('the game\'s table has no byte for ' + JSON.stringify(c)); out[i * step] = table[c]; });
  return out;
}
/** Reads bytes through a character table; unknown bytes show as <hex>. */
export function decodeText(b: Uint8Array, offset: number, len: number, table: Record<string, number>, step = 1): string {
  const back = new Map(Object.entries(table).map(([c, v]) => [v, c])); let s = '';
  for (let i = 0; i < len && offset + i * step < b.length; i++) { const v = b[offset + i * step]; s += back.get(v) ?? '<' + v.toString(16).padStart(2, '0') + '>'; }
  return s;
}

export interface PointerHit { offset: number; format: string }
/** Every place that could hold the address of a file offset, in the forms this console's games use. Two-byte forms give chance hits. */
export function findPointers(b: Uint8Array, sys: string, offset: number, max = 60): PointerHit[] {
  const place = romMap(sys, b).toCpu(offset);
  if (!place) throw new Error('offset 0x' + offset.toString(16) + ' is outside the ROM or in its header');
  const a = place.address, le = (n: number) => Array.from({ length: n }, (_, i) => Math.floor(a / 256 ** i) & 255), out: PointerHit[] = [];
  const forms: [string, number[], number][] = sys === 'gba' ? [['32-bit pointer', le(4), 4], ['32-bit Thumb pointer', [le(4)[0] | 1, ...le(4).slice(1)], 4]]
    : sys === 'segaMD' ? [['32-bit big-endian', le(4).reverse(), 2]]
    : sys === 'snes' ? [['24-bit', le(3), 1], ['24-bit, other mirror', [...le(2), le(3)[2] ^ 0x80], 1], ['16-bit (same bank)', le(2), 1]]
    : [['16-bit (bank ' + (place.bank ?? 0) + ')', le(2), 1]];
  for (const [format, bytes, align] of forms) for (let i = 0; i + bytes.length <= b.length && out.length < max; i += align) { let k = 0; while (k < bytes.length && b[i + k] === bytes[k]) k++; if (k === bytes.length && !out.some((x) => x.offset === i)) out.push({ offset: i, format }); }
  return out;
}

/** Long runs of one filler byte (00 or FF), biggest first. Usually unused, but not proof: tables can be all zeros. */
export function freeSpace(b: Uint8Array, min = 64, max = 40): { offset: number; length: number; fill: number }[] {
  const out: { offset: number; length: number; fill: number }[] = [];
  for (let i = 0; i < b.length;) { const v = b[i]; let j = i + 1; while (j < b.length && b[j] === v) j++; if ((v === 0 || v === 0xff) && j - i >= min) out.push({ offset: i, length: j - i, fill: v }); i = j; }
  return out.sort((x, y) => y.length - x.length).slice(0, max);
}
export interface DiffRange { offset: number; from: Uint8Array; to: Uint8Array }
/** Changed bytes grouped into ranges; changes closer than `gap` share one. */
export function diffRoms(a: Uint8Array, b: Uint8Array, gap = 4): { ranges: DiffRange[]; bytes: number; lengths: [number, number] } {
  const n = Math.min(a.length, b.length), spans: [number, number][] = []; let bytes = 0;
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) { bytes++; const l = spans[spans.length - 1]; if (l && i - l[1] <= gap) l[1] = i + 1; else spans.push([i, i + 1]); }
  return { ranges: spans.map(([s, e]) => ({ offset: s, from: a.slice(s, e), to: b.slice(s, e) })), bytes, lengths: [a.length, b.length] };
}
/** "0x1A3 = 00:$01A3" */
export function where(sys: string, b: Uint8Array, offset: number): string {
  try { const p = romMap(sys, b).toCpu(offset); return '0x' + offset.toString(16).toUpperCase() + (p ? ' = ' + showAddress(sys, p) + (p.note ? ' (' + p.note + ')' : '') : ' (header)'); } catch { return '0x' + offset.toString(16).toUpperCase(); }
}
