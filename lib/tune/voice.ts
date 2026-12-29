/* The sound of one note, as samples. Live playback, WAV files and the JavaScript player (whose copy in export.ts is tested
   to match this one) all draw notes with the same sums, so a tune sounds the same everywhere. */
import { hz } from './theory';
import { DRUM_CH, type Instrument } from './model';

/** Every note fades out over this long after its end, so nothing clicks. */
export const RELEASE = 0.012;
/** How loud each channel sits in the mix at full volume. */
export const LEVEL = [0.17, 0.17, 0.3, 0.32];
const ARP_HZ = 30, GLIDE = 0.07, BLOCK = 32;
/** Drums: tone from Hz, to Hz, tone level, tone fade (s), noise level, noise fade (s), noise clock (Hz), thin (1 = highs only). */
export const DRUM: number[][] = [
  [165, 44, 1, 0.09, 0.2, 0.008, 6000, 0], [210, 150, 0.45, 0.045, 0.6, 0.06, 9000, 0],
  [0, 0, 0, 0.01, 0.42, 0.016, 15000, 1], [0, 0, 0, 0.01, 0.4, 0.08, 15000, 1]
];
/** Rounds the corners of a square wave, which is what keeps high notes from sounding harsh. */
const corner = (p: number, dt: number): number => (p < dt ? (p /= dt, p + p - p * p - 1) : p > 1 - dt ? (p = (p - 1) / dt, p * p + p + p + 1) : 0);

/** Seconds a note takes including its fade. A drum rings for as long as its kit says, whatever the note's length. */
export const noteSeconds = (ins: Instrument, ch: number, n: number, d: number): number => (ch === DRUM_CH ? 6 * Math.max(DRUM[n][3], DRUM[n][5]) * (ins.decay / 0.3) : d + RELEASE);

/** Adds one note to `out`, starting at sample `at`. */
export function draw(out: Float32Array, at: number, ins: Instrument, ch: number, n: number, d: number, gain: number, rate: number): void {
  const total = noteSeconds(ins, ch, n, d), len = Math.min(out.length - at, Math.ceil(total * rate));
  if (ch === DRUM_CH) {
    const [f0, f1, ta, tt, na, nt, clock, thin] = DRUM[n], k = ins.decay / 0.3;
    let p = 0, c = 0, r = 1, last = 0;
    for (let i = 0; i < len; i++) {
      const t = i / rate, end = Math.min(1, i / (0.001 * rate), (len - i) / (0.005 * rate));
      p += (f1 + (f0 - f1) * Math.exp(-t / 0.03)) / rate;
      c += clock / rate;
      while (c >= 1) { c--; r = (r >> 1) | (((r ^ (r >> 1)) & 1) << 14); }
      const x = r & 1 ? 1 : -1, z = thin ? (x - last) / 2 : x; last = x;
      out[at + i] += (Math.sin(2 * Math.PI * p) * ta * Math.exp(-t / (tt * k)) + z * na * Math.exp(-t / (nt * k))) * gain * end;
    }
    return;
  }
  const dc = 2 * ins.duty - 1, amp = gain / (1 + Math.abs(dc) / 2), base = hz(n);
  let p = ch === 2 ? 0.25 : 0, dt = 0;                                       // the triangle starts at zero, not at its peak
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    if (i % BLOCK === 0) {
      const semis = (t < GLIDE ? ins.slide * (1 - t / GLIDE) : 0) + (t > 0.15 ? ins.vib * Math.sin(2 * Math.PI * ins.vibHz * (t - 0.15)) : 0) + (ins.arp.length ? ins.arp[Math.floor(t * ARP_HZ) % ins.arp.length] : 0);
      dt = Math.min(0.45, (base * 2 ** (semis / 12)) / rate);
    }
    const env = (t < ins.attack ? t / ins.attack : ins.sustain + (1 - ins.sustain) * Math.exp((-3 * (t - ins.attack)) / ins.decay)) * (t > d ? Math.max(0, 1 - (t - d) / RELEASE) : 1);
    let x: number;
    if (ch === 2) x = 1 - 4 * Math.abs(p - 0.5);
    else { const q = p - ins.duty; x = ((p < ins.duty ? 1 : -1) - dc + corner(p, dt) - corner(q < 0 ? q + 1 : q, dt)); }
    out[at + i] += x * env * (ch === 2 ? gain : amp);
    p += dt; if (p >= 1) p -= 1;
  }
}
