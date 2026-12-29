/* Original tunes from a mood and a number. The same mood, number, key and scale always give the same tune.
   How it writes: a four-bar phrase over four chords, said again with an ending that comes home, a contrasting phrase, and
   the ending again. Strong beats land on chord notes, the notes between move by step, and bar three answers bar one with
   the same rhythm, which is what makes it sound like a tune rather than a walk around the scale. */
import { rng } from '../audio/sfx';
import { DRUM_CH, HIGH, LOW, emptyPattern, noteAt, preset, tidy, type Note, type Pattern, type Tracks, type Tune } from './model';
import { chordScale, degree, shift, snap, triad, type ScaleId } from './theory';

export const MOODS = ['adventure', 'battle', 'calm', 'spooky', 'victory', 'menu'] as const;
export type Mood = typeof MOODS[number];
export const MOOD_LABEL: Record<Mood, string> = { adventure: 'Adventure', battle: 'Battle', calm: 'Calm', spooky: 'Spooky', victory: 'Victory', menu: 'Menu' };

type Bass = 'walk' | 'pump' | 'long' | 'push';
interface Style {
  scales: ScaleId[];
  /** Console frames a step: whole numbers, so the consoles keep the exact tempo. */ speed: number[];
  swing: number[]; prog: number[][]; bridge: number[][]; rhythm: 0 | 1 | 2;
  lead: string[]; harmony: string[]; bass: string[]; kit: string; bassline: Bass[]; drums: string[]; arpStep: number; words: [string[], string[]];
}
const STYLE: Record<Mood, Style> = {
  adventure: { scales: ['major', 'mixolydian', 'major'], speed: [6, 7], swing: [0], prog: [[0, 4, 5, 3], [0, 3, 0, 4], [0, 5, 3, 4]], bridge: [[3, 4, 5, 4], [5, 3, 0, 4]], rhythm: 2, lead: ['Clear lead', 'Scoop'], harmony: ['Pluck', 'Hollow'], bass: ['Round bass'], kit: 'Arcade kit', bassline: ['walk', 'push'], drums: ['k.h.s.h.k.k.s.h.', 'k.h.s.hhk.h.s.h.'], arpStep: 2, words: [['Windward', 'Distant', 'Copper', 'Open', 'Rising'], ['Road', 'Harbour', 'Ridge', 'Map', 'Crossing']] },
  battle: { scales: ['minor', 'harmonic', 'phrygian'], speed: [5, 5, 6], swing: [0], prog: [[0, 0, 5, 6], [0, 5, 3, 4], [0, 3, 5, 4]], bridge: [[5, 6, 0, 0], [3, 3, 4, 4]], rhythm: 2, lead: ['Clear lead', 'Thin reed'], harmony: ['Octave shimmer', 'Pluck'], bass: ['Round bass', 'Drop bass'], kit: 'Tight kit', bassline: ['pump', 'push'], drums: ['k.hks.h.k.hks.hh', 'k.k.s.hkk.k.s.hs'], arpStep: 2, words: [['Iron', 'Broken', 'Red', 'Last', 'Falling'], ['Gate', 'Hammer', 'Signal', 'Tower', 'Oath']] },
  calm: { scales: ['major', 'lydian', 'major'], speed: [10, 11, 12], swing: [0], prog: [[0, 3, 0, 4], [0, 5, 3, 0], [0, 2, 3, 4]], bridge: [[3, 0, 3, 4], [5, 3, 0, 4]], rhythm: 0, lead: ['Hollow', 'Far horn'], harmony: ['Glass bell', 'Pluck'], bass: ['Round bass'], kit: 'Tight kit', bassline: ['long'], drums: ['................', 'h.......h.......'], arpStep: 4, words: [['Quiet', 'Morning', 'Slow', 'Paper', 'Silver'], ['Pond', 'Window', 'Meadow', 'Rain', 'Lantern']] },
  spooky: { scales: ['harmonic', 'phrygian', 'harmonic'], speed: [9, 10, 11], swing: [0, 0.2], prog: [[0, 0, 3, 4], [0, 5, 0, 4], [0, 1, 0, 4]], bridge: [[3, 0, 4, 4], [5, 5, 4, 4]], rhythm: 0, lead: ['Thin reed', 'Glass bell'], harmony: ['Echo hall', 'Glass bell'], bass: ['Short bass', 'Round bass'], kit: 'Cavern kit', bassline: ['long', 'walk'], drums: ['k.......h.......', 'k.....h.....k...'], arpStep: 4, words: [['Hollow', 'Crooked', 'Midnight', 'Cold', 'Whispering'], ['Stairs', 'Cellar', 'Mirror', 'Attic', 'Bell']] },
  victory: { scales: ['major'], speed: [6, 7], swing: [0], prog: [[0, 3, 4, 0], [0, 5, 4, 0]], bridge: [[3, 4, 0, 0]], rhythm: 2, lead: ['Clear lead'], harmony: ['Hollow', 'Pluck'], bass: ['Round bass'], kit: 'Arcade kit', bassline: ['walk', 'push'], drums: ['k.s.k.s.k.s.kkss', 'k..k..k.s.s.ssss'], arpStep: 2, words: [['Golden', 'Bright', 'Final', 'High'], ['Banner', 'Summit', 'Cheer', 'Medal']] },
  menu: { scales: ['major', 'dorian', 'mixolydian'], speed: [7, 8, 9], swing: [0, 0.25, 0.35], prog: [[0, 5, 3, 4], [0, 3, 4, 3], [0, 2, 3, 4]], bridge: [[3, 4, 2, 5], [5, 4, 3, 4]], rhythm: 1, lead: ['Pluck', 'Hollow', 'Clear lead'], harmony: ['Pluck', 'Echo hall'], bass: ['Short bass', 'Round bass'], kit: 'Tight kit', bassline: ['push', 'walk'], drums: ['k.h.s.h.k.h.s.h.', 'k...h...k.h.s...'], arpStep: 2, words: [['Second', 'Idle', 'Pocket', 'Neon', 'Little'], ['Coffee', 'Clockwork', 'Arcade', 'Shelf', 'Tokens']] }
};
/** One bar of note lengths; a minus is a rest. Sparse, middling, busy. */
const RHYTHM: number[][][] = [
  [[8, 8], [12, 4], [8, 4, 4], [6, 2, 8], [4, 12]],
  [[4, 4, 4, 4], [6, 2, 8], [3, 3, 2, 8], [6, 2, 4, 4], [4, -2, 2, 4, 4]],
  [[2, 2, 4, 2, 2, 4], [3, 3, 2, 4, 4], [2, 2, 2, 2, 8], [4, 2, 2, 3, 3, 2], [6, 2, 4, 2, 2]]
];
const BASSLINE: Record<Bass, [number, number, number][]> = {   // start, chord note (0 root, 1 fifth, 2 octave), length
  walk: [[0, 0, 4], [4, 1, 4], [8, 0, 4], [12, 1, 4]],
  pump: [0, 2, 4, 6, 8, 10, 12, 14].map((s, i) => [s, i % 4 === 3 ? 2 : 0, 2] as [number, number, number]),
  long: [[0, 0, 12], [12, 1, 4]],
  push: [[0, 0, 3], [3, 0, 3], [6, 1, 2], [8, 0, 3], [11, 0, 3], [14, 2, 2]]
};
const HIT: Record<string, [number, number]> = { k: [0, 14], s: [1, 13], h: [2, 9], o: [3, 9] };

type Rand = () => number;
const pick = <T,>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length) % xs.length];
const fold = (n: number, lo = LOW, hi = HIGH) => { while (n > hi) n -= 12; while (n < lo) n += 12; return n; };
interface Key { key: number; scale: ScaleId }

/** Four bars of melody. `home`: the last bar comes to rest on the key note. `up`: scale steps higher, for the contrasting phrase. */
function melody(r: Rand, k: Key, prog: number[], density: 0 | 1 | 2, up: number, home: boolean): Note[] {
  const full = chordScale(k.scale), out: Note[] = [], a = pick(r, RHYTHM[density]), b = pick(r, RHYTHM[density]), arch = pick(r, [[0, 2, 1, 0], [0, 1, 3, 1], [2, 3, 1, 0]]);
  const inChord = (d: number, c: number) => [0, 2, 4].includes((((d - c) % 7) + 7) % 7);
  let pos = up + pick(r, [0, 2, 4]), first: number[] = [], same = 0;
  prog.forEach((c, bar) => {
    const last = bar === prog.length - 1, rhythm = last ? (home ? pick(r, [[4, 4, 8], [2, 2, 4, 8], [4, 12]]) : pick(r, [[4, 4, 8], [6, 2, 4, -4], [4, 4, 4, 4]])) : bar % 2 ? b : a;
    let at = 0; const shape: number[] = [], start = pos;
    rhythm.forEach((len, i) => {
      const l = Math.abs(len), strong = at % 8 === 0 || l >= 4;
      if (len > 0) {
        // Bar three answers bar one: the same shape, moved to where the tune is now.
        let want = bar === 2 && first[i] !== undefined ? start + first[i] : pos + pick(r, [-1, 1, 1, -1, 2, -2, 0]);
        const centre = up + 2 + arch[bar % arch.length];
        if (Math.abs(want - centre) > 4) want += want > centre ? -2 : 2;
        if (strong) { const dir = r() < 0.5 ? 1 : -1; for (const o of [0, dir, -dir, 2 * dir]) if (inChord(want + o, c)) { want += o; break; } }
        // Saying a note twice is fine; a third time, or often a second, it moves on, back towards the middle.
        if (want === pos && (same > 0 || r() < 0.55)) { const way = pos > centre || (pos === centre && r() < 0.5) ? -1 : 1; want = pos + way; if (strong) while (!inChord(want, c)) want += way; }
        same = want === pos ? same + 1 : 0;
        if (last && home && i === rhythm.length - 1) want = 7 * Math.round((want - 0.01) / 7);
        pos = Math.max(-3, Math.min(up + 9, want)); shape.push(pos - start);
        out.push({ s: bar * 16 + at, n: snap(fold(degree(pos, k.key, full, 62), 55, 91), k.key, k.scale), l: Math.max(1, l === 8 && r() < 0.3 ? 6 : l), v: at === 0 ? 14 : strong ? 12 : 10 });
      }
      at += l;
    });
    if (bar === 0) first = shape;
  });
  return out;
}
function harmony(r: Rand, k: Key, prog: number[], every: number): Note[] {
  const full = chordScale(k.scale), idx = pick(r, [[0, 1, 2, 1], [0, 2, 1, 2], [0, 1, 2, 3], [3, 2, 1, 2]]), out: Note[] = [];
  prog.forEach((c, bar) => { for (let s = 0, i = 0; s < 16; s += every, i++) { const j = idx[i % 4]; out.push({ s: bar * 16 + s, n: snap(fold(degree(c + 2 * (j % 3) + (j > 2 ? 7 : 0), k.key, full, 50), 48, 84), k.key, k.scale), l: every, v: s % 8 ? 9 : 11 }); } });
  return out;
}
function bass(k: Key, prog: number[], line: Bass, home = false): Note[] {
  const full = chordScale(k.scale), out: Note[] = [];
  prog.forEach((c, bar) => {
    if (home && bar === prog.length - 1) { out.push({ s: bar * 16, n: snap(fold(degree(0, k.key, full, 36), 36, 59), k.key, k.scale), l: 12, v: 13 }); return; }
    const root = fold(degree(c, k.key, full, 36), 36, 47);
    for (const [s, tone, l] of BASSLINE[line]) {
      const fifth = root + ((triad(c, k.key, k.scale)[2] - (root % 12) + 12) % 12);
      out.push({ s: bar * 16 + s, n: snap(tone === 1 ? fifth : tone === 2 ? root + 12 : root, k.key, k.scale), l, v: s % 8 ? 11 : 13 });
    }
  });
  return out;
}
/** Drums for a pattern of any length, with a small fill at the end. */
export function drums(mood: Mood, len: number, seed: number): Note[] {
  const r = rng(seed * 6151 + 5), bar = pick(r, STYLE[mood].drums), out: Note[] = [], fill = mood === 'calm' || mood === 'spooky' ? '' : pick(r, ['s.ss', 'ssss', 'k.ss', 's.so']);
  for (let s = 0; s < len; s++) { const c = fill && s >= len - 4 ? fill[s - len + 4] : bar[s % 16], h = HIT[c]; if (h) out.push({ s, n: h[0], l: 1, v: h[1] }); }
  return out;
}

export interface Made { tune: Tune; mood: Mood; seed: number }
export function makeTune(mood: Mood, seed: number, want: Partial<Key> = {}): Tune {
  const st = STYLE[mood], r = rng(seed * 7919 + MOODS.indexOf(mood) * 101 + 11);
  const k: Key = { key: Math.floor(r() * 12), scale: pick(r, st.scales) };
  if (want.key !== undefined) k.key = want.key; if (want.scale) k.scale = want.scale;
  const speed = pick(r, st.speed), swing = pick(r, st.swing), prog = pick(r, st.prog), bridge = pick(r, st.bridge), line = pick(r, st.bassline), ending = [...prog.slice(0, 3), 0];
  const lead = melody(r, k, prog, st.rhythm, 0, false), closing = melody(r, k, ending, st.rhythm, 0, true), other = melody(r, k, bridge, pick(r, [st.rhythm, 1, st.rhythm]) as 0 | 1 | 2, 2, false);
  // The ending phrase opens like the first one, so the ear knows where it is.
  const again = [...lead.filter((x) => x.s < 32), ...closing.filter((x) => x.s >= 32)];
  const part = (top: Note[], p: number[], home: boolean, n: number): Pattern => {
    const tracks = [top, harmony(r, k, p, st.arpStep), bass(k, p, line, home && mood === 'victory'), drums(mood, 64, seed + n)];
    return { len: 64, tracks: tracks.map((x, c) => tidy(x, 64, c)) as Tracks };
  };
  const A = part(lead, prog, false, 0), B = part(again, ending, true, 0), C = part(other, bridge, false, 1), win = mood === 'victory';
  return {
    format: 'pocket-tune', version: 1, title: pick(r, st.words[0]) + ' ' + pick(r, st.words[1]), bpm: Math.round(900 / speed), swing, key: k.key, scale: k.scale,
    loop: win ? -1 : 0, order: win ? [0] : [0, 1, 2, 1], patterns: win ? [B] : [A, B, C],
    inst: [preset(pick(r, st.lead)), preset(pick(r, st.harmony)), preset(pick(r, st.bass)), preset(st.kit)], vol: [0.9, 0.6, 1, mood === 'calm' ? 0.5 : 0.85]
  };
}

/** The chord (0 to 6) that fits the notes sounding in each bar best. */
export function chordsFor(p: Pattern, k: Key): number[] {
  const bars = Math.ceil(p.len / 16), pitched = p.tracks[0].length ? p.tracks[0] : p.tracks[1];
  return Array.from({ length: bars }, (_, bar) => {
    const heard = new Array<number>(12).fill(0);
    for (let s = bar * 16; s < Math.min(p.len, bar * 16 + 16); s++) { const x = noteAt(pitched, s); if (x) heard[x.n % 12] += s === x.s && s % 8 === 0 ? 3 : 1; }
    let best = 0, top = -1;
    for (let d = 0; d < 7; d++) {
      const t = triad(d, k.key, k.scale), dim = (t[2] - t[0] + 12) % 12 === 6;
      const score = t.reduce((n, x, i) => n + heard[x] * (i ? 1 : 1.2), 0) + (d === 0 ? (bar === 0 || bar === bars - 1 ? 2 : 0.6) : d === 3 || d === 4 ? 0.5 : 0) - (dim ? 4 : 0);
      if (score > top) { top = score; best = d; }
    }
    return best;
  });
}
export function bassFor(p: Pattern, k: Key, seed: number): Note[] {
  const line = pick(rng(seed * 3571 + 3), ['walk', 'push', 'long', 'pump'] as Bass[]);
  return tidy(bass(k, chordsFor(p, k), line).filter((x) => x.s < p.len), p.len, 2);
}
export function harmonyFor(p: Pattern, k: Key, seed: number): Note[] { return tidy(harmony(rng(seed * 2741 + 9), k, chordsFor(p, k), 2).filter((x) => x.s < p.len), p.len, 1); }

/** A new take on a pattern: the first note of every bar stays, some others step up or down, long notes may split. */
export function vary(p: Pattern, k: Key, seed: number): Pattern {
  const r = rng(seed * 9973 + 21);
  const tracks = p.tracks.map((notes, ch) => {
    if (ch === DRUM_CH) {
      if (!notes.length) return notes;
      const out = notes.filter((x) => x.s % 8 === 0 || r() > 0.15);
      for (let s = 2; s < p.len; s += 2) if (r() < 0.1 && !out.some((x) => x.s === s)) out.push({ s, n: s % 8 === 6 ? 3 : 2, l: 1, v: 7 });
      return tidy(out, p.len, ch);
    }
    if (ch === 2) return notes;                                                 // the bass holds the harmony together
    let moved = false;
    const out = notes.flatMap((x): Note[] => {
      if (x.s % 16 === 0) return [x];
      if (x.l >= 4 && r() < 0.25) { moved = true; const l = x.l >> 1; return [{ ...x, l }, { ...x, s: x.s + l, l: x.l - l, n: fold(shift(x.n, r() < 0.5 ? 1 : -1, k.key, k.scale)), v: Math.max(1, x.v - 2) }]; }
      if (r() < 0.35) { moved = true; return [{ ...x, n: fold(shift(x.n, r() < 0.5 ? 1 : -1, k.key, k.scale)) }]; }
      return [x];
    });
    // A short pattern can come through all that unchanged: then its last note moves.
    if (!moved && out.length) { const x = out[out.length - 1]; out[out.length - 1] = { ...x, n: fold(shift(x.n, seed % 2 ? 1 : -1, k.key, k.scale)) }; }
    return tidy(out, p.len, ch);
  }) as Tracks;
  return { len: p.len, tracks };
}
/** A chord as a run of notes on one channel, the way chiptunes play chords. */
export function chordRun(d: number, k: Key, near: number, at: number, len: number, v = 12): Note[] {
  const pcs = triad(d, k.key, k.scale), root = Math.round((near - pcs[0]) / 12) * 12 + pcs[0], third = root + ((pcs[1] - pcs[0] + 12) % 12), fifth = root + ((pcs[2] - pcs[0] + 12) % 12);
  return [root, third, fifth, root + 12].map((n, i) => ({ s: at + i * len, n: fold(n), l: len, v }));
}
export const blankLike = (p: Pattern): Pattern => emptyPattern(p.len);
