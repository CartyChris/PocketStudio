/* MIDI files in and out. A file can come from anywhere, so every read is bounds-checked and everything is counted. */
import { DRUM_CH, HIGH, LOW, MAX, newTune, prune, tidy, type Note, type Pattern, type Tracks, type Tune } from './model';

export const MIDI_LIMITS = { bytes: 2_000_000, events: 200_000, tracks: 128 };
const PPQ = 480, STEP = PPQ / 4;

export function toMidi(t: Tune): Uint8Array<ArrayBuffer> {
  const vlq = (n: number): number[] => { const out = [n & 127]; while ((n >>= 7)) out.unshift((n & 127) | 128); return out; };
  const text = (s: string) => [...new TextEncoder().encode(s)], be = (n: number, w: number) => Array.from({ length: w }, (_, i) => (n >>> (8 * (w - 1 - i))) & 255);
  const total = t.order.reduce((n, o) => n + t.patterns[o].len, 0) * STEP;
  const chunk = (evs: { at: number; first?: boolean; d: number[] }[]) => {
    evs.sort((a, b) => a.at - b.at || Number(!!b.first) - Number(!!a.first));      // note-offs before the note-ons of the same moment
    let now = 0; const out: number[] = [];
    for (const e of evs) { out.push(...vlq(e.at - now)); for (const b of e.d) out.push(b); now = e.at; }
    out.push(...vlq(Math.max(0, total - now)), 0xff, 0x2f, 0);
    return [...text('MTrk'), ...be(out.length, 4)].concat(out);
  };
  const title = text(t.title), us = Math.round(60_000_000 / t.bpm);
  const chunks = [chunk([{ at: 0, d: [0xff, 3, ...vlq(title.length), ...title] }, { at: 0, d: [0xff, 0x51, 3, ...be(us, 3)] }, { at: 0, d: [0xff, 0x58, 4, 4, 2, 24, 8] }])];
  for (let ch = 0; ch < 4; ch++) {
    const evs: { at: number; first?: boolean; d: number[] }[] = [], mc = ch === DRUM_CH ? 9 : ch;
    if (ch !== DRUM_CH) evs.push({ at: 0, d: [0xc0 | mc, ch === 2 ? 38 : 80] });    // synth bass, square lead
    let base = 0;
    for (const o of t.order) {
      for (const x of t.patterns[o].tracks[ch]) {
        const n = ch === DRUM_CH ? [36, 38, 42, 46][x.n] : x.n;
        evs.push({ at: (base + x.s) * STEP, d: [0x90 | mc, n, x.v * 8 + 7] }, { at: (base + x.s + x.l) * STEP, first: true, d: [0x80 | mc, n, 0] });
      }
      base += t.patterns[o].len;
    }
    chunks.push(chunk(evs));
  }
  return Uint8Array.from([...text('MThd'), ...be(6, 4), ...be(1, 2), ...be(chunks.length, 2), ...be(PPQ, 2)].concat(...chunks));
}

interface Raw { at: number; end: number; n: number; v: number; ch: number; part: number }
interface Song { ppq: number; bpm: number; notes: Raw[]; title: string }
function read(b: Uint8Array): Song {
  if (b.length > MIDI_LIMITS.bytes) throw new Error('That MIDI file is larger than 2 MB.');
  let p = 0;
  const u = (w: number) => { if (p + w > b.length) throw new Error('That MIDI file is cut short.'); let n = 0; while (w--) n = n * 256 + b[p++]; return n; };
  const tag = () => String.fromCharCode(u(1), u(1), u(1), u(1));
  if (b.length < 14 || tag() !== 'MThd') throw new Error('That is not a MIDI file.');
  const head = u(4), format = u(2), tracks = u(2), div = u(2);
  if (format > 1) throw new Error('That kind of MIDI file (format 2) holds separate songs. Save it as format 0 or 1 first.');
  if (div & 0x8000 || !div) throw new Error('That MIDI file counts time in film frames, not beats, so it cannot be read here.');
  p = 8 + head;
  const notes: Raw[] = []; let bpm = 0, title = '', count = 0;
  for (let part = 0; part < Math.min(tracks, MIDI_LIMITS.tracks) && p + 8 <= b.length; part++) {
    const name = tag(), size = u(4), stop = Math.min(b.length, p + size);
    if (name !== 'MTrk') { p = stop; part--; continue; }
    const vlq = () => { let n = 0; for (let i = 0; i < 4; i++) { const x = u(1); n = n * 128 + (x & 127); if (!(x & 128)) break; } return n; };
    const open = new Map<number, Raw>(), close = (id: number, at: number) => { const x = open.get(id); if (x) { x.end = Math.max(at, x.at + 1); open.delete(id); } };
    let at = 0, status = 0;
    while (p < stop) {
      if (++count > MIDI_LIMITS.events) throw new Error('That MIDI file has too many events to read here.');
      at += vlq();
      if (b[p] & 128) status = u(1);
      if (status < 0x80) throw new Error('That MIDI file is damaged.');
      const kind = status >> 4, ch = status & 15;
      if (status === 0xff) {
        const type = u(1), len = vlq(), next = p + len;
        if (type === 0x51 && len === 3 && !bpm) bpm = 60_000_000 / Math.max(1, u(3));
        if (type === 3 && !title && next <= b.length) title = new TextDecoder().decode(b.subarray(p, p + Math.min(len, 60)));
        p = next; status = 0;
        if (type === 0x2f) break;
      } else if (status === 0xf0 || status === 0xf7) { const len = vlq(); p += len; status = 0; }
      else if (kind === 9 || kind === 8) {
        const n = u(1) & 127, v = u(1) & 127, id = ch * 128 + n;
        close(id, at);
        if (kind === 9 && v) { const x = { at, end: at + div / 4, n, v, ch, part }; open.set(id, x); notes.push(x); }
      } else if (kind === 0xc || kind === 0xd) u(1); else if (kind < 0xf) u(2); else throw new Error('That MIDI file is damaged.');
    }
    for (const id of [...open.keys()]) close(id, at);
    p = stop;
  }
  if (!notes.length) throw new Error('That MIDI file has no notes in it.');
  return { ppq: div, bpm: bpm || 120, notes, title };
}

const drum = (n: number): number => (n === 35 || n === 36 || n === 41 || n === 43 || n === 45 ? 0 : n === 46 || n === 49 || n === 52 || n === 55 || n === 57 ? 3 : n === 42 || n === 44 || (n >= 51 && n !== 54) || n === 54 ? 2 : 1);
const fold = (n: number) => { while (n < LOW) n += 12; while (n > HIGH) n -= 12; return n; };

export interface Imported { tune: Tune; /** What had to go or change, in plain words. */ notes: string[] }
/** Four channels out of any number: the lowest part becomes the bass, the highest the lead, the rest the harmony. */
export function fromMidi(bytes: Uint8Array): Imported {
  const m = read(bytes), said: string[] = [], tick = m.ppq / 4, max = MAX.order * 64;
  const all = m.notes.map((x) => { const s = Math.round(x.at / tick); return { s, l: Math.max(1, Math.round(x.end / tick) - s), n: x.n, v: Math.max(1, Math.min(15, Math.round((x.v - 7) / 8))), part: x.ch === 9 ? -1 : x.part * 16 + x.ch }; });
  if (all.some((x) => x.s >= max)) said.push('Only the first ' + max + ' steps were kept.');
  const kept = all.filter((x) => x.s < max), parts = new Map<number, typeof all>();
  for (const x of kept) if (x.part >= 0) { const g = parts.get(x.part); if (g) g.push(x); else parts.set(x.part, [x]); }
  type P = (typeof all)[number];
  const mean = (g: P[]) => g.reduce((n, x) => n + x.n, 0) / g.length, sorted = [...parts.values()].sort((a, b) => mean(b) - mean(a));
  /** One note at a time: of notes that start together, the highest (or lowest) wins. */
  const single = (g: P[], low = false): P[] => { const by = new Map<number, P>(); for (const x of g) { const y = by.get(x.s); if (!y || (low ? x.n < y.n : x.n > y.n)) by.set(x.s, x); } return [...by.values()].sort((a, b) => a.s - b.s); };
  let lead: P[] = [], harm: P[] = [], bass: P[] = [];
  if (sorted.length === 1) {
    const g = sorted[0], together = new Map<number, number>(); for (const x of g) together.set(x.s, (together.get(x.s) || 0) + 1);
    if (Math.max(...together.values()) === 1) { if (mean(g) < 52) bass = g; else lead = g; }     // one line on its own
    else { lead = single(g); const rest = g.filter((x) => !lead.includes(x)); bass = single(rest.filter((x) => x.n < 60), true); harm = single(rest.filter((x) => !bass.includes(x))); }
  } else if (sorted.length) {
    // The lead is the highest part that really plays: a few high sparkles are not the melody.
    const busy = Math.max(...sorted.map((g) => g.length)) / 5, top = sorted.find((g) => g.length >= busy) || sorted[0];
    const low = sorted.length > 2 || mean(sorted[sorted.length - 1]) < 55 ? sorted.filter((g) => g !== top).pop()! : null;
    lead = single(top); if (low) bass = single(low, true);
    harm = single(sorted.filter((g) => g !== top && g !== low).flat());
  }
  const drums = kept.filter((x) => x.part < 0).map((x) => ({ ...x, n: drum(x.n), l: 1 })).sort((a, b) => b.n - a.n);   // the kick is put down last, so it wins
  const lost = kept.length - lead.length - harm.length - bass.length - new Set(drums.map((x) => x.s)).size;
  if (parts.size > 3) said.push('It had ' + parts.size + ' parts. The lowest became the bass, the highest the lead, and the others share the harmony.');
  if (lost > 0) said.push(lost + (lost === 1 ? ' note was' : ' notes were') + ' left out, because each channel plays one note at a time.');
  if ([...lead, ...harm, ...bass].some((x) => fold(x.n) !== x.n)) said.push('Notes outside C2 to C7 were moved by whole octaves.');
  const end = Math.max(...kept.map((x) => (x.part < 0 ? x.s + 1 : x.s + x.l))), size = 64, t = newTune(), patterns: Pattern[] = [], order: number[] = [], seen = new Map<string, number>();
  const rows = [lead, harm, bass, drums].map((r, ch) => r.map((x) => ({ s: x.s, n: ch === DRUM_CH ? x.n : fold(x.n), l: x.l, v: x.v })));
  // Whole bars at the end, so the loop comes round on the beat.
  const count = Math.min(MAX.order * size, Math.max(16, Math.ceil(end / 16) * 16));
  const slot = new Map<number, Note[][]>();
  rows.forEach((r, ch) => { for (const x of r) for (let a = Math.floor(x.s / size); a * size < Math.min(count, x.s + x.l); a++) {
    const s = Math.max(x.s, a * size), g = slot.get(a) || [[], [], [], []]; slot.set(a, g);
    g[ch].push({ s: s - a * size, n: x.n, l: Math.min(x.s + x.l, (a + 1) * size) - s, v: x.v });
  } });
  let dropped = false;
  for (let a = 0; a * size < count; a++) {
    const len = Math.min(size, count - a * size), g = slot.get(a) || [[], [], [], []], p: Pattern = { len, tracks: g.map((n, ch) => tidy(n, len, ch)) as Tracks }, id = JSON.stringify(p);
    if (!seen.has(id)) { if (patterns.length >= MAX.patterns) { dropped = true; break; } seen.set(id, patterns.length); patterns.push(p); }
    order.push(seen.get(id)!);
  }
  if (dropped) said.push('It was too long: the first ' + order.length + ' patterns were kept.');
  const bpm = Math.max(40, Math.min(300, m.bpm));
  if (Math.abs(bpm - m.bpm) > 0.5) said.push('The tempo was set to ' + Math.round(bpm) + ', the nearest one this can play.');
  return { tune: prune({ ...t, title: m.title.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 60) || 'Imported tune', bpm: Math.round(bpm * 100) / 100, scale: 'chromatic', order, patterns }), notes: said };
}
