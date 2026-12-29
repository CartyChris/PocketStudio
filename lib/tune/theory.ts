/* Notes, scales and chords for Tune Lab. Pitches are MIDI numbers (60 = middle C). */
export const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export const SCALES = {
  major: { label: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  harmonic: { label: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  dorian: { label: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { label: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
  lydian: { label: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
  mixolydian: { label: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] },
  pentatonic: { label: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  minorPentatonic: { label: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  chromatic: { label: 'All notes', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }
} as const;
export type ScaleId = keyof typeof SCALES;
export const isScale = (s: unknown): s is ScaleId => typeof s === 'string' && Object.prototype.hasOwnProperty.call(SCALES, s);

export const noteName = (n: number): string => NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
export const hz = (n: number): number => 440 * 2 ** ((n - 69) / 12);
const steps = (scale: ScaleId): readonly number[] => SCALES[scale].steps;
export const inScale = (n: number, key: number, scale: ScaleId): boolean => steps(scale).includes((((n - key) % 12) + 12) % 12);
/** The nearest pitch in the scale; a tie goes down. */
export function snap(n: number, key: number, scale: ScaleId): number {
  for (let d = 0; d < 12; d++) { if (inScale(n - d, key, scale)) return n - d; if (inScale(n + d, key, scale)) return n + d; }
  return n;
}
/** Scale degree (0 = the key note) counted from the key note at or above `base`; degrees run on through the octaves, down too. */
export function degree(d: number, key: number, scale: ScaleId, base = 60): number {
  const s = steps(scale), root = base + ((((key - base) % 12) + 12) % 12);
  return root + s[((d % s.length) + s.length) % s.length] + 12 * Math.floor(d / s.length);
}
/** The same pitch moved by scale steps, so tunes stay in key when they move. */
export function shift(n: number, by: number, key: number, scale: ScaleId): number {
  let p = snap(n, key, scale);
  for (let i = 0; i < Math.abs(by); i++) { do p += Math.sign(by); while (!inScale(p, key, scale)); }
  return p;
}
/** Chords are built on seven-note scales; five-note scales and "All notes" borrow the one they come from. */
const PARENT: Partial<Record<ScaleId, ScaleId>> = { pentatonic: 'major', minorPentatonic: 'minor', chromatic: 'major' };
export const chordScale = (scale: ScaleId): ScaleId => PARENT[scale] || scale;
/** Pitch classes of the triad on a degree (0 to 6). */
export const triad = (d: number, key: number, scale: ScaleId): number[] => [0, 2, 4].map((k) => degree(d + k, key, chordScale(scale)) % 12);
/** "Am", "F", "Bdim": the triad's everyday name. */
export function chordName(d: number, key: number, scale: ScaleId): string {
  const [r, t, f] = triad(d, key, scale), third = (t - r + 12) % 12, fifth = (f - r + 12) % 12;
  return NAMES[r] + (third === 3 ? (fifth === 6 ? 'dim' : 'm') : fifth === 8 ? 'aug' : fifth === 6 ? 'b5' : '');
}
