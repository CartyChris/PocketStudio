/* Sound Lab engine: sfxr-style retro sound effects synthesised in code, plus a 16-bit PCM WAV encoder.
   Pure and DOM-free so it can be unit-tested; the same seed always gives the same sound. */

export type Wave = 'square' | 'saw' | 'sine' | 'noise';
export interface SfxParams {
  wave: Wave;
  freq: number;      // start pitch, Hz
  slide: number;     // pitch change, octaves per second (negative falls)
  attack: number;    // seconds
  sustain: number;   // seconds
  decay: number;     // seconds
  punch: number;     // 0..1 extra loudness at the start of sustain
  vibDepth: number;  // 0..1
  vibSpeed: number;  // Hz
  arpMul: number;    // pitch jump multiplier (1 = none)
  arpAt: number;     // 0..1 of the sound's length where the jump happens
  duty: number;      // square wave duty cycle
  lowpass: number;   // 0..1 (1 = off)
  volume: number;    // 0..1
  seed: number;      // noise seed
}

export const PRESETS = ['coin', 'laser', 'explosion', 'powerup', 'hit', 'jump', 'blip', 'random'] as const;
export type Preset = typeof PRESETS[number];
export const PRESET_LABEL: Record<Preset, string> = { coin: 'Coin', laser: 'Laser', explosion: 'Explosion', powerup: 'Power-up', hit: 'Hit', jump: 'Jump', blip: 'Blip', random: 'Random' };

/** Allowed range of every numeric parameter (mutate and the sliders stay inside these). */
export const BOUNDS: Record<Exclude<keyof SfxParams, 'wave' | 'seed'>, [number, number]> = {
  freq: [40, 3000], slide: [-8, 8], attack: [0, 0.4], sustain: [0.01, 1], decay: [0.02, 1.4], punch: [0, 1],
  vibDepth: [0, 0.6], vibSpeed: [0, 30], arpMul: [0.5, 2.5], arpAt: [0.05, 0.95], duty: [0.1, 0.9], lowpass: [0.05, 1], volume: [0.05, 1]
};
export const MAX_SECONDS = 3;

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export function clampParams(p: SfxParams): SfxParams {
  const out = { ...p };
  for (const k of Object.keys(BOUNDS) as (keyof typeof BOUNDS)[]) out[k] = clamp(Number.isFinite(p[k]) ? p[k] : BOUNDS[k][0], BOUNDS[k][0], BOUNDS[k][1]);
  return out;
}

const BASE: SfxParams = { wave: 'square', freq: 440, slide: 0, attack: 0, sustain: 0.1, decay: 0.2, punch: 0, vibDepth: 0, vibSpeed: 0, arpMul: 1, arpAt: 0.5, duty: 0.5, lowpass: 1, volume: 0.6, seed: 1 };

export function preset(name: Preset, seed: number): SfxParams {
  const r = rng(seed * 7919 + PRESETS.indexOf(name) + 1);
  const u = (a: number, b: number) => a + (b - a) * r();
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length) % xs.length];
  const p: SfxParams = { ...BASE, seed };
  switch (name) {
    case 'coin': Object.assign(p, { wave: pick<Wave>(['square', 'sine']), freq: u(800, 1500), arpMul: u(1.3, 1.7), arpAt: u(0.2, 0.45), sustain: u(0.04, 0.1), decay: u(0.15, 0.35), punch: u(0.3, 0.6), duty: u(0.3, 0.5) }); break;
    case 'laser': Object.assign(p, { wave: pick<Wave>(['square', 'saw']), freq: u(900, 2200), slide: u(-6, -3), sustain: u(0.05, 0.15), decay: u(0.08, 0.2), duty: u(0.2, 0.5) }); break;
    case 'explosion': Object.assign(p, { wave: 'noise', freq: u(60, 260), slide: u(-2, -0.6), sustain: u(0.1, 0.3), decay: u(0.4, 0.9), punch: u(0.4, 0.8), lowpass: u(0.25, 0.7) }); break;
    case 'powerup': Object.assign(p, { wave: pick<Wave>(['square', 'saw']), freq: u(280, 600), slide: u(1.5, 3.2), vibDepth: u(0.08, 0.3), vibSpeed: u(8, 16), sustain: u(0.2, 0.35), decay: u(0.15, 0.3) }); break;
    case 'hit': Object.assign(p, { wave: pick<Wave>(['noise', 'square']), freq: u(250, 700), slide: u(-4, -2), sustain: u(0.02, 0.06), decay: u(0.08, 0.2), punch: u(0.2, 0.5), lowpass: u(0.4, 1) }); break;
    case 'jump': Object.assign(p, { wave: 'square', freq: u(240, 480), slide: u(1.8, 3.8), sustain: u(0.08, 0.15), decay: u(0.08, 0.18), duty: u(0.3, 0.5) }); break;
    case 'blip': Object.assign(p, { wave: pick<Wave>(['square', 'sine']), freq: u(600, 1400), sustain: u(0.03, 0.08), decay: u(0.03, 0.08), duty: u(0.4, 0.6) }); break;
    case 'random': {
      p.wave = pick<Wave>(['square', 'saw', 'sine', 'noise']);
      for (const k of Object.keys(BOUNDS) as (keyof typeof BOUNDS)[]) p[k] = u(BOUNDS[k][0], BOUNDS[k][1]);
      p.sustain = u(0.05, 0.4); p.decay = u(0.1, 0.6); p.attack = u(0, 0.08); p.volume = 0.6; p.arpMul = r() < 0.5 ? 1 : p.arpMul;
      break;
    }
  }
  return clampParams(p);
}

/** A small random nudge of every numeric parameter, staying inside BOUNDS. */
export function mutate(p: SfxParams, seed: number): SfxParams {
  const r = rng(seed * 104729 + 17);
  const out: SfxParams = { ...p, seed: (p.seed * 31 + seed) >>> 0 };
  for (const k of Object.keys(BOUNDS) as (keyof typeof BOUNDS)[]) {
    if (k === 'volume') continue;
    const [lo, hi] = BOUNDS[k];
    out[k] = p[k] + (r() - 0.5) * (hi - lo) * 0.12;
  }
  return clampParams(out);
}

export function duration(p: SfxParams): number { return Math.min(MAX_SECONDS, p.attack + p.sustain + p.decay); }

/** Synthesises the effect as mono float samples in [-1, 1]. */
export function synth(input: SfxParams, sampleRate = 44100): Float32Array<ArrayBuffer> {
  const p = clampParams(input);
  const n = Math.max(1, Math.round(duration(p) * sampleRate));
  const out = new Float32Array(n);
  const r = rng(p.seed);
  const dur = n / sampleRate;
  let phase = 0, noise = r() * 2 - 1, lp = 0;
  const lpk = p.lowpass >= 0.999 ? 1 : p.lowpass * p.lowpass;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    let f = p.freq * Math.pow(2, p.slide * t);
    if (p.arpMul !== 1 && t >= p.arpAt * dur) f *= p.arpMul;
    if (p.vibDepth > 0) f *= 1 + p.vibDepth * 0.5 * Math.sin(2 * Math.PI * p.vibSpeed * t);
    f = clamp(f, 20, 20000);
    phase += f / sampleRate;
    if (phase >= 1) { phase -= Math.floor(phase); noise = r() * 2 - 1; }
    let x: number;
    switch (p.wave) {
      case 'square': x = phase < p.duty ? 1 : -1; break;
      case 'saw': x = 2 * phase - 1; break;
      case 'sine': x = Math.sin(2 * Math.PI * phase); break;
      default: x = noise;
    }
    let env: number;
    if (t < p.attack) env = t / p.attack;
    else if (t < p.attack + p.sustain) env = 1 + p.punch * (1 - (t - p.attack) / p.sustain);
    else env = Math.max(0, 1 - (t - p.attack - p.sustain) / p.decay);
    lp += lpk * (x - lp);
    const v = (lpk === 1 ? x : lp) * env * p.volume * 0.55;
    out[i] = clamp(v, -1, 1);
  }
  return out;
}

/** 16-bit PCM mono WAV. */
export function encodeWav(samples: Float32Array, sampleRate = 44100): Uint8Array {
  const data = samples.length * 2;
  const buf = new ArrayBuffer(44 + data), v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + data, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, data, true);
  for (let i = 0; i < samples.length; i++) { const s = clamp(samples[i], -1, 1); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Uint8Array(buf);
}

/** A file-name-safe version of the user's name. */
export function safeName(s: string, fallback = 'sound'): string {
  const t = s.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return t || fallback;
}
