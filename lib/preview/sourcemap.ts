/* Minimal source-map v3 reader: maps a generated (line, column) back to the
   original position. Used so errors in compiled TS / TSX / JSX point at the
   line the user wrote. Lines are 1-based, columns 1-based (like ErrorEvent). */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP: Record<string, number> = {};
for (let i = 0; i < B64.length; i++) LOOKUP[B64[i]] = i;

/** Decodes one mappings line into segments [genCol, srcIdx, srcLine, srcCol] (absolute, 0-based). */
export interface Seg { gc: number; sl: number; sc: number }
export class SourceMap {
  private lines: Seg[][] = [];
  constructor(map: { mappings: string }) {
    let srcLine = 0, srcCol = 0, srcIdx = 0;
    for (const lineStr of map.mappings.split(';')) {
      const segs: Seg[] = [];
      let genCol = 0;
      if (lineStr) for (const segStr of lineStr.split(',')) {
        const v = decodeVlq(segStr);
        if (!v.length) continue;
        genCol += v[0];
        if (v.length >= 4) { srcIdx += v[1]; srcLine += v[2]; srcCol += v[3]; segs.push({ gc: genCol, sl: srcLine, sc: srcCol }); }
      }
      this.lines.push(segs);
    }
    void srcIdx;
  }
  /** 1-based in, 1-based out; null when the position has no mapping. */
  original(line: number, col: number): { line: number; col: number } | null {
    const segs = this.lines[line - 1];
    if (!segs || !segs.length) {
      // Fall back to the nearest earlier mapped line.
      for (let l = line - 2; l >= 0; l--) { const s = this.lines[l]; if (s && s.length) { const last = s[s.length - 1]; return { line: last.sl + 1, col: last.sc + 1 }; } }
      return null;
    }
    const c = Math.max(0, col - 1);
    let best = segs[0];
    for (const s of segs) { if (s.gc <= c) best = s; else break; }
    return { line: best.sl + 1, col: best.sc + 1 + Math.max(0, c - best.gc) };
  }
}

export function decodeVlq(s: string): number[] {
  const out: number[] = [];
  let value = 0, shift = 0;
  for (let i = 0; i < s.length; i++) {
    const d = LOOKUP[s[i]];
    if (d === undefined) return [];
    value += (d & 31) << shift;
    if (d & 32) { shift += 5; continue; }
    out.push(value & 1 ? -(value >>> 1) : value >>> 1);
    value = 0; shift = 0;
  }
  return out;
}
