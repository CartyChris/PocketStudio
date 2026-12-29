// Notes, time and files: everything that can be worked out without making a sound.
import { DRUMS, START, KNOBS, SOUNDS } from './config.js';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Notes are numbers, as in MIDI: 60 is C4, 69 is A4 (440 Hz). */
export const noteName = (n) => NAMES[n % 12] + (Math.floor(n / 12) - 1);
export function noteNumber(name) { const m = /^([A-G]#?)(-?\d)$/.exec(name); return m ? NAMES.indexOf(m[1]) + (Number(m[2]) + 1) * 12 : null; }
export const frequency = (n) => 440 * 2 ** ((n - 69) / 12);
export const isBlack = (n) => [1, 3, 6, 8, 10].includes(n % 12);

/** A pattern from the short way of writing it in config.js: hits become 0, 1 or 2 (2 is loud). */
export function readPattern(p) {
  const out = { bpm: p.bpm, swing: p.swing, tune: Array(16).fill(null) };
  for (const d of DRUMS) out[d.id] = Array.from({ length: 16 }, (_, i) => ({ x: 2, o: 1 })[(p[d.id] || '')[i]] || 0);
  (p.tune || '').split(/\s+/).slice(0, 16).forEach((n, i) => { out.tune[i] = noteNumber(n); });
  return out;
}
const num = (v, lo, hi, other) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : other);
/** Saved data may be old or damaged: whatever comes in, a complete state comes out. */
export function clean(s) {
  s = s && typeof s === 'object' ? s : {};
  const patterns = START.map((start, n) => { const base = readPattern(start), p = s.patterns?.[n]; if (!p || typeof p !== 'object') return base; const out = { bpm: Math.round(num(p.bpm, 50, 200, base.bpm)), swing: num(p.swing, 0, 60, 0), tune: Array.from({ length: 16 }, (_, i) => (Number.isInteger(p.tune?.[i]) && p.tune[i] >= 12 && p.tune[i] <= 108 ? p.tune[i] : null)) }; for (const d of DRUMS) out[d.id] = Array.from({ length: 16 }, (_, i) => ([1, 2].includes(p[d.id]?.[i]) ? p[d.id][i] : 0)); return out; });
  const sound = { wave: ['sawtooth', 'square', 'triangle', 'sine'].includes(s.sound?.wave) ? s.sound.wave : SOUNDS.bass.wave }; for (const k of KNOBS) sound[k.id] = num(s.sound?.[k.id], 0, 100, SOUNDS.bass[k.id]);
  return { patterns, sound, slot: Math.round(num(s.slot, 0, 3, 0)), octave: Math.round(num(s.octave, 1, 6, 3)), chain: s.chain === true };
}
export const isEmpty = (p) => !p.tune.some((n) => n !== null) && !DRUMS.some((d) => p[d.id].some(Boolean));
/** Which pattern comes after this one: the same, or with "all in a row" the next that has something in it. */
export function nextSlot(patterns, slot, chain) { if (!chain) return slot; for (let i = 1; i <= patterns.length; i++) { const n = (slot + i) % patterns.length; if (!isEmpty(patterns[n])) return n; } return slot; }

/** Seconds from the start of the bar to a step. Swing moves every second step back a little. */
export const stepTime = (step, bpm, swing) => { const one = 15 / bpm; return step * one + (step % 2 ? (one * swing) / 100 : 0); };
export const barLength = (bpm) => 240 / bpm;

/** What a knob means for the sound: ears hear steps of frequency and time as ratios, so these are curves, not lines. */
export const knob = { cutoff: (v) => 120 * 2 ** (v / 100 * 6.6), sharp: (v) => .5 + (v / 100) ** 2 * 17, release: (v) => .06 * 2 ** (v / 100 * 5.3), echo: (v) => (v / 100) * .55 };

/** Loud parts are bent, not cut off, and everything becomes a 16-bit WAV file. channels: one or two lists of samples. */
export function wav(channels, rate) {
  const n = channels[0].length, c = channels.length, bytes = new Uint8Array(44 + n * c * 2), v = new DataView(bytes.buffer), text = (o, t) => [...t].forEach((ch, i) => { bytes[o + i] = ch.charCodeAt(0); });
  text(0, 'RIFF'); v.setUint32(4, 36 + n * c * 2, true); text(8, 'WAVE'); text(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true); v.setUint32(24, rate, true); v.setUint32(28, rate * c * 2, true); v.setUint16(32, c * 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, n * c * 2, true);
  let o = 44; for (let i = 0; i < n; i++) for (let k = 0; k < c; k++, o += 2) { const x = channels[k][i], y = Math.abs(x) <= .8 ? x : Math.sign(x) * (.8 + .2 * Math.tanh((Math.abs(x) - .8) / .2)); v.setInt16(o, Math.round(y * 32767), true); }
  return bytes;
}
export const joined = (parts) => { const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
export const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
