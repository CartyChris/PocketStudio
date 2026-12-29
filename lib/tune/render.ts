/* When each note of a tune sounds, and whole tunes as samples. The live player asks for the same events. */
import { CHANNELS, noteAt, type Tune } from './model';
import { LEVEL, draw, noteSeconds } from './voice';

/** t: seconds. d: how long it is held. g: loudness, 0 to 1, before the channel's own volume. */
export interface Event { t: number; ch: number; n: number; d: number; g: number }
export interface Place { at: number; step: number }

const GATE = 0.96, ECHO_STEPS = 3;
export const stepSeconds = (t: Tune): number => 15 / t.bpm;
/** Every second step comes late when the tune swings. */
const late = (t: Tune, step: number): number => (step % 2 ? t.swing * stepSeconds(t) * 0.66 : 0);
/** The notes that start on one step. `t0` is when that step would start without swing. */
export function eventsAt(t: Tune, pat: number, step: number, t0: number): Event[] {
  const p = t.patterns[pat], out: Event[] = [], S = stepSeconds(t);
  for (let ch = 0; ch < CHANNELS.length; ch++) {
    const x = noteAt(p.tracks[ch], step); if (!x || x.s !== step) continue;
    const e = { t: t0 + late(t, step), ch, n: x.n, d: (x.l * S + late(t, step + x.l) - late(t, step)) * GATE, g: x.v / 15 }, echo = t.inst[ch].echo;
    out.push(e);
    if (echo > 0.01) out.push({ ...e, t: e.t + ECHO_STEPS * S, g: e.g * echo }, { ...e, t: e.t + 2 * ECHO_STEPS * S, g: e.g * echo * echo });
  }
  return out;
}
/** Where to go after a step; null at the end of a tune that plays once. `pattern`: go round one pattern instead. */
export function after(t: Tune, p: Place, pattern: boolean): Place | null {
  if (p.step + 1 < t.patterns[t.order[p.at]].len) return { at: p.at, step: p.step + 1 };
  if (pattern) return { at: p.at, step: 0 };
  if (p.at + 1 < t.order.length) return { at: p.at + 1, step: 0 };
  return t.loop < 0 ? null : { at: Math.min(t.loop, t.order.length - 1), step: 0 };
}
export const seconds = (t: Tune, from = 0): number => t.order.slice(from).reduce((n, o) => n + t.patterns[o].len, 0) * stepSeconds(t);

export interface RenderOptions { rate?: number; /** Only the part that loops, with the ring of its end already in its start. */ seamless?: boolean; /** Channels to leave out. */ mute?: boolean[]; maxSeconds?: number }
/** The tune as mono samples, -1 to 1. Played once it gets time to ring out; seamless it is exactly as long as the loop. */
export function render(t: Tune, o: RenderOptions = {}): Float32Array<ArrayBuffer> {
  const rate = o.rate || 44100, from = o.seamless ? Math.max(0, t.loop) : 0, S = stepSeconds(t), body = seconds(t, from);
  if (body > (o.maxSeconds ?? 600)) throw new Error('This tune is longer than ten minutes. Make the arrangement shorter first.');
  const evs: Event[] = [];
  let n = 0;
  for (let i = from; i < t.order.length; i++) for (let s = 0; s < t.patterns[t.order[i]].len; s++) evs.push(...eventsAt(t, t.order[i], s, n++ * S));
  const end = evs.reduce((m, e) => Math.max(m, e.t + noteSeconds(t.inst[e.ch], e.ch, e.n, e.d)), body);
  const out = new Float32Array(Math.round((o.seamless ? body : Math.max(body, Math.min(end, body + 3))) * rate)), chan = new Float32Array(Math.ceil(end * rate) + 2);
  for (let ch = 0; ch < 4; ch++) {
    if (o.mute?.[ch] || !t.vol[ch]) continue;
    chan.fill(0);
    for (const e of evs) if (e.ch === ch) draw(chan, Math.round(e.t * rate), t.inst[ch], ch, e.n, e.d, e.g, rate);
    const k = LEVEL[ch] * t.vol[ch];
    // What rings past the end of a loop is heard at its start.
    if (o.seamless) for (let i = 0; i < chan.length; i++) out[i % out.length] += chan[i] * k;
    else for (let i = 0; i < out.length; i++) out[i] += chan[i] * k;
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i]));
  return out;
}
