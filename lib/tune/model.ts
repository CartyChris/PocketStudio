/* Tune Lab songs: four chiptune channels, patterns and an arrangement. Everything here is pure: every edit returns a new
   tune and leaves the old one alone, so undo only has to keep the old value.
   Saved as music/<name>.tune.json. The text song format in lib/assets/music.ts has no room for loudness, instruments,
   patterns or an arrangement, so it stays the format for consoles (toSong in export.ts makes one) and this is the source. */
import { isScale, shift, snap, type ScaleId } from './theory';

export const CHANNELS = ['Lead', 'Harmony', 'Bass', 'Drums'] as const;
export const DRUMS = ['Kick', 'Snare', 'Hat', 'Open hat'] as const;
export const DRUM_CH = 3;
export const LOW = 36, HIGH = 96;                       // C2 to C7: what every console in lib/assets/music.ts can play
export const LENGTHS = [16, 24, 32, 48, 64];
export const MAX = { patterns: 64, order: 128, bytes: 600_000 };

/** s: start step. n: MIDI pitch, or the drum (0 to 3) on the drum channel. l: length in steps. v: loudness, 1 to 15. */
export interface Note { s: number; n: number; l: number; v: number }
export type Tracks = [Note[], Note[], Note[], Note[]];
export interface Pattern { len: number; tracks: Tracks }
export interface Instrument {
  name: string;
  /** Pulse width, 0.125 to 0.5. */ duty: number;
  /** Seconds to full loudness. */ attack: number;
  /** Seconds to fall to the held level. */ decay: number;
  /** Held level, 0 to 1. */ sustain: number;
  /** Vibrato depth in semitones, and its speed in Hz. */ vib: number; vibHz: number;
  /** Semitones the note starts away from its pitch, before it slides in. */ slide: number;
  /** Semitone offsets played one after the other, 30 a second. */ arp: number[];
  /** Loudness of the repeat three steps later, 0 to 0.6. */ echo: number;
}
export interface Tune {
  format: 'pocket-tune'; version: 1; title: string;
  /** Steps are sixteenth notes: a beat is four of them. */ bpm: number;
  /** 0 to 0.6: how late every second step is. */ swing: number;
  key: number; scale: ScaleId;
  /** Place in `order` to go back to at the end, or -1 to play once. */ loop: number;
  order: number[]; patterns: Pattern[];
  inst: [Instrument, Instrument, Instrument, Instrument];
  /** Channel loudness, 0 to 1. */ vol: [number, number, number, number];
}

const I = (name: string, o: Partial<Instrument> = {}): Instrument => ({ name, duty: 0.5, attack: 0.003, decay: 0.3, sustain: 0.5, vib: 0, vibHz: 6, slide: 0, arp: [], echo: 0, ...o });
/** Sixteen instruments made for Tune Lab: `for` says which channels they suit. */
export const PRESETS: { for: 'pulse' | 'bass' | 'drums'; inst: Instrument }[] = [
  { for: 'pulse', inst: I('Clear lead', { decay: 0.25, sustain: 0.6, vib: 0.18 }) },
  { for: 'pulse', inst: I('Thin reed', { duty: 0.125, decay: 0.4, sustain: 0.7, vib: 0.25, vibHz: 5.5 }) },
  { for: 'pulse', inst: I('Hollow', { duty: 0.25, decay: 0.5, sustain: 0.6, vib: 0.12, vibHz: 5 }) },
  { for: 'pulse', inst: I('Pluck', { duty: 0.25, decay: 0.12, sustain: 0.08 }) },
  { for: 'pulse', inst: I('Glass bell', { duty: 0.125, decay: 0.55, sustain: 0, echo: 0.35 }) },
  { for: 'pulse', inst: I('Far horn', { attack: 0.06, decay: 0.4, sustain: 0.7, vib: 0.2, vibHz: 5, echo: 0.25 }) },
  { for: 'pulse', inst: I('Scoop', { decay: 0.3, sustain: 0.55, slide: -2, vib: 0.2 }) },
  { for: 'pulse', inst: I('Octave shimmer', { duty: 0.25, decay: 0.35, sustain: 0.35, arp: [0, 12] }) },
  { for: 'pulse', inst: I('Echo hall', { duty: 0.25, decay: 0.2, sustain: 0.25, echo: 0.5 }) },
  { for: 'pulse', inst: I('Soft pad', { attack: 0.12, decay: 0.6, sustain: 0.6, vib: 0.1, vibHz: 4 }) },
  { for: 'bass', inst: I('Round bass', { decay: 0.4, sustain: 0.85 }) },
  { for: 'bass', inst: I('Short bass', { decay: 0.14, sustain: 0.1 }) },
  { for: 'bass', inst: I('Drop bass', { decay: 0.3, sustain: 0.7, slide: 5 }) },
  { for: 'drums', inst: I('Arcade kit', { decay: 0.3, sustain: 0 }) },
  { for: 'drums', inst: I('Tight kit', { decay: 0.16, sustain: 0 }) },
  { for: 'drums', inst: I('Cavern kit', { decay: 0.5, sustain: 0, echo: 0.3 }) }
];
export const preset = (name: string): Instrument => ({ ...(PRESETS.find((p) => p.inst.name === name) || PRESETS[0]).inst });

export const emptyPattern = (len = 32): Pattern => ({ len, tracks: [[], [], [], []] });
export const newTune = (): Tune => ({
  format: 'pocket-tune', version: 1, title: 'New tune', bpm: 150, swing: 0, key: 0, scale: 'major', loop: 0, order: [0], patterns: [emptyPattern()],
  inst: [preset('Clear lead'), preset('Pluck'), preset('Round bass'), preset('Arcade kit')], vol: [0.9, 0.7, 1, 0.9]
});

/* ----- notes on one channel: one note at a time, sorted by start, so its start step names a note ----- */
const fit = (n: number, ch: number) => (ch === DRUM_CH ? Math.max(0, Math.min(3, Math.round(n))) : Math.max(LOW, Math.min(HIGH, Math.round(n))));
/** Sorted, inside the pattern, never overlapping (a later note cuts an earlier one short, as on the consoles). */
export function tidy(notes: Note[], len: number, ch: number): Note[] {
  const byStart = new Map<number, Note>();
  for (const x of notes) if (x.s >= 0 && x.s < len) byStart.set(x.s, x);
  const out = [...byStart.values()].sort((a, b) => a.s - b.s);
  return out.map((x, i) => ({ s: x.s, n: fit(x.n, ch), l: ch === DRUM_CH ? 1 : Math.max(1, Math.min(x.l, (out[i + 1]?.s ?? len) - x.s)), v: Math.max(1, Math.min(15, Math.round(x.v))) }));
}
export const noteAt = (notes: Note[], step: number): Note | undefined => notes.find((x) => step >= x.s && step < x.s + x.l);
/** Puts notes down; whatever they cover makes way. */
export function put(notes: Note[], add: Note[], len: number, ch: number): Note[] {
  let rest = notes;
  for (const a of add) rest = rest.filter((x) => x.s < a.s || x.s >= a.s + a.l);
  return tidy([...rest, ...add], len, ch);
}
export const remove = (notes: Note[], starts: number[]): Note[] => notes.filter((x) => !starts.includes(x.s));
/** Clears steps a to b (b not included): notes starting there go, a note running into it is cut. */
export const eraseRange = (notes: Note[], a: number, b: number): Note[] => notes.filter((x) => x.s < a || x.s >= b).map((x) => (x.s < a && x.s + x.l > a ? { ...x, l: a - x.s } : x));
/** Moves notes in time and pitch (by semitones, or by a rule). They stop at the edges together, so the shape is kept. */
export function move(notes: Note[], starts: number[], ds: number, dn: number | ((n: number) => number), len: number, ch: number): Note[] {
  const sel = notes.filter((x) => starts.includes(x.s)); if (!sel.length) return notes;
  const s = Math.max(-Math.min(...sel.map((x) => x.s)), Math.min(len - 1 - Math.max(...sel.map((x) => x.s)), ds));
  return put(remove(notes, starts), sel.map((x) => ({ ...x, s: x.s + s, n: fit(typeof dn === 'number' ? x.n + dn : dn(x.n), ch) })), len, ch);
}
export interface Clip { len: number; ch: number; notes: Note[] }
export const copyRange = (notes: Note[], a: number, b: number, ch: number): Clip => ({ len: b - a, ch, notes: notes.filter((x) => x.s >= a && x.s < b).map((x) => ({ ...x, s: x.s - a, l: Math.min(x.l, b - x.s) })) });
/** Pastes over everything in the clip's range. Drums and melodies do not mix, so the wrong kind changes nothing. */
export function paste(notes: Note[], clip: Clip, at: number, len: number, ch: number): Note[] {
  if ((clip.ch === DRUM_CH) !== (ch === DRUM_CH)) return notes;
  return tidy([...eraseRange(notes, at, at + clip.len), ...clip.notes.map((x) => ({ ...x, s: x.s + at }))], len, ch);
}
/** Up or down: by scale steps when the scale is locked, by semitones otherwise. Notes at the edge of the range stay there. */
export function transpose(notes: Note[], starts: number[], by: number, lock: { key: number; scale: ScaleId } | null): Note[] {
  const go = (n: number) => { const p = lock ? (Math.abs(by) === 12 ? snap(n + by, lock.key, lock.scale) : shift(n, by, lock.key, lock.scale)) : n + by; return p < LOW || p > HIGH ? n : p; };
  return notes.map((x) => (starts.includes(x.s) ? { ...x, n: go(x.n) } : x));
}

/* ----- tunes ----- */
export const setTrack = (t: Tune, pat: number, ch: number, notes: Note[]): Tune => ({ ...t, patterns: t.patterns.map((p, i) => (i === pat ? { ...p, tracks: p.tracks.map((x, c) => (c === ch ? notes : x)) as Tracks } : p)) });
export const setPattern = (t: Tune, pat: number, p: Pattern): Tune => ({ ...t, patterns: t.patterns.map((x, i) => (i === pat ? p : x)) });
export const setLength = (t: Tune, pat: number, len: number): Tune => setPattern(t, pat, { len, tracks: t.patterns[pat].tracks.map((n, c) => tidy(n, len, c)) as Tracks });
/** Drops patterns the arrangement no longer plays, keeping their order. */
export function prune(t: Tune): Tune {
  const used = t.patterns.map((_, i) => i).filter((i) => t.order.includes(i));
  return used.length === t.patterns.length ? t : { ...t, patterns: used.map((i) => t.patterns[i]), order: t.order.map((o) => used.indexOf(o)) };
}
export const steps = (t: Tune): number => t.order.reduce((n, o) => n + t.patterns[o].len, 0);
export const isEmpty = (t: Tune): boolean => t.patterns.every((p) => p.tracks.every((x) => !x.length));
export const patternName = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : 'P' + (i + 1));

/* ----- files ----- */
export const TUNE_FILE = /\.tune\.json$/i;
export const saveTune = (t: Tune): string => {
  // One line a channel keeps the file short and its changes readable in History.
  const p = t.patterns.map((x) => `    {"len":${x.len},"tracks":[\n${x.tracks.map((n) => '      ' + JSON.stringify(n.map((k) => [k.s, k.n, k.l, k.v]))).join(',\n')}\n    ]}`).join(',\n');
  const { patterns: _patterns, ...head } = t;
  return JSON.stringify(head, null, 2).replace(/\n}$/, '') + ',\n  "patterns": [\n' + p + '\n  ]\n}\n';
};
const num = (v: unknown, lo: number, hi: number, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** Reads a tune file. Files come from anywhere, so every value is checked and kept inside its limits. */
export function parseTune(text: string): Tune {
  if (text.length > MAX.bytes) throw new Error('That tune file is too large.');
  let j: Record<string, unknown>;
  try { j = rec(JSON.parse(text)); } catch { throw new Error('That file is not a tune: it is not valid JSON.'); }
  if (j.format !== 'pocket-tune' || !Array.isArray(j.patterns) || !j.patterns.length) throw new Error('That file is not a PocketStudio tune.');
  if (j.version !== 1) throw new Error('That tune was made by a newer version of PocketStudio.');
  const base = newTune();
  const patterns = j.patterns.slice(0, MAX.patterns).map((p): Pattern => {
    const len = Math.round(num(rec(p).len, 16, 64, 32) / 4) * 4, tr = arr(rec(p).tracks);
    return { len, tracks: [0, 1, 2, 3].map((c) => tidy(arr(tr[c]).slice(0, 256).map((x) => arr(x)).filter((x) => x.length >= 3 && x.every((v) => typeof v === 'number' && Number.isFinite(v)))
      .map((x) => ({ s: Math.round(x[0] as number), n: x[1] as number, l: Math.round(x[2] as number), v: num(x[3], 1, 15, 12) })), len, c)) as Tracks };
  });
  const order = arr(j.order).slice(0, MAX.order).filter((o): o is number => Number.isInteger(o) && (o as number) >= 0 && (o as number) < patterns.length);
  const inst = base.inst.map((d, c): Instrument => {
    const x = rec(arr(j.inst)[c]);
    return { name: String(x.name || d.name).slice(0, 30), duty: num(x.duty, 0.125, 0.5, d.duty), attack: num(x.attack, 0.002, 0.5, d.attack), decay: num(x.decay, 0.02, 2, d.decay), sustain: num(x.sustain, 0, 1, d.sustain),
      vib: num(x.vib, 0, 1, d.vib), vibHz: num(x.vibHz, 1, 12, d.vibHz), slide: num(x.slide, -12, 12, d.slide), arp: arr(x.arp).filter((v): v is number => Number.isInteger(v) && Math.abs(v as number) <= 24).slice(0, 4), echo: num(x.echo, 0, 0.6, d.echo) };
  }) as Tune['inst'];
  const o = order.length ? order : [0];
  return { format: 'pocket-tune', version: 1, title: String(j.title || 'Tune').replace(/[\u0000-\u001f]+/g, ' ').slice(0, 60), bpm: num(j.bpm, 40, 300, 150), swing: num(j.swing, 0, 0.6, 0), key: Math.round(num(j.key, 0, 11, 0)), scale: isScale(j.scale) ? j.scale : 'chromatic',
    loop: Math.round(num(j.loop, -1, o.length - 1, 0)), order: o, patterns, inst, vol: base.vol.map((d, c) => num(arr(j.vol)[c], 0, 1, d)) as Tune['vol'] };
}

/** Undo and redo over whole values; tunes share what did not change, so this is cheap. */
export class History<T> {
  private past: T[] = []; private next: T[] = [];
  constructor(public now: T, private max = 200) {}
  /** `join`: one continuous gesture (a drag, a slider) becomes one step back. */
  set(v: T, join = false): void { if (v === this.now) return; if (!join) { this.past.push(this.now); if (this.past.length > this.max) this.past.shift(); } this.now = v; this.next = []; }
  undo(): T { const p = this.past.pop(); if (p !== undefined) { this.next.push(this.now); this.now = p; } return this.now; }
  redo(): T { const n = this.next.pop(); if (n !== undefined) { this.past.push(this.now); this.now = n; } return this.now; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.next.length > 0; }
}
