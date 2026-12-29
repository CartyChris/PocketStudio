/* Live playback: draws each note with voice.ts just before it is due and hands it to Web Audio with its exact time, so the
   beat never depends on how busy the page is. Edits are heard from the next step on. */
import { wakeAudio } from '../audio/context';
import { CHANNELS, DRUM_CH, type Tune } from './model';
import { after, eventsAt, stepSeconds, type Place } from './render';
import { LEVEL, RELEASE, draw, noteSeconds } from './voice';

const AHEAD = 0.15, TICK = 25;
interface Bus { out: GainNode; ch: GainNode[]; on: Set<AudioBufferSourceNode> }
interface Mark extends Place { t: number }

export class Live {
  private ctx: AudioContext | null = null;
  private bus: Bus | null = null; private keys: Bus | null = null;
  private meters: AnalyserNode[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private at: Place | null = null; private next = 0; private pattern = false; private quiet = 0;
  private marks: Mark[] = []; private cache = new Map<string, AudioBuffer>();
  private held = new Map<string, { src: AudioBufferSourceNode; g: GainNode }>();
  mute = [false, false, false, false]; solo = [false, false, false, false];
  /** Called when a tune that plays once is over. */ onEnd: () => void = () => {};
  constructor(private tune: Tune, private make: () => AudioContext) {}

  get playing(): boolean { return !!this.timer; }
  get time(): number { return this.ctx?.currentTime ?? 0; }
  /** Call from a tap or key press: browsers keep sound off until then. */
  private wake(): AudioContext {
    const c = this.ctx || (this.ctx = this.make());
    wakeAudio(c);
    if (!this.meters.length) this.meters = CHANNELS.map(() => { const m = c.createAnalyser(); m.fftSize = 512; return m; });
    return c;
  }
  private newBus(c: AudioContext): Bus {
    const out = c.createGain(); out.connect(c.destination);
    const ch = CHANNELS.map((_, i) => { const g = c.createGain(); g.gain.value = this.level(i); g.connect(this.meters[i]); g.connect(out); return g; });
    return { out, ch, on: new Set() };
  }
  /** Quick fade, then silence: cutting a wave off in the middle clicks. */
  private drop(b: Bus): void {
    const t = this.time; b.out.gain.setTargetAtTime(0, t, 0.008);
    b.on.forEach((s) => { try { s.stop(t + 0.06); } catch { /* already over */ } });
    setTimeout(() => { b.out.disconnect(); b.ch.forEach((g) => g.disconnect()); }, 120);
  }
  private level(ch: number): number { const s = this.solo.some(Boolean); return (s ? this.solo[ch] : !this.mute[ch]) ? LEVEL[ch] * this.tune.vol[ch] : 0; }
  /** Applies mute, solo and volume. */
  mix(): void { const t = this.time; for (const b of [this.bus, this.keys]) b?.ch.forEach((g, i) => g.gain.setTargetAtTime(b === this.keys ? LEVEL[i] * this.tune.vol[i] : this.level(i), t, 0.008)); }
  set(t: Tune): void { if (t.inst !== this.tune.inst) this.cache.clear(); this.tune = t; this.mix(); }

  private note(c: AudioContext, ch: number, n: number, d: number, g: number): AudioBuffer {
    const id = ch + ':' + n + ':' + (ch === DRUM_CH ? 0 : d.toFixed(4)) + ':' + g.toFixed(3), had = this.cache.get(id); if (had) return had;
    const ins = this.tune.inst[ch], b = c.createBuffer(1, Math.ceil(noteSeconds(ins, ch, n, d) * c.sampleRate) + 1, c.sampleRate);
    draw(b.getChannelData(0), 0, ins, ch, n, d, g, c.sampleRate);
    if (this.cache.size > 500) this.cache.clear();
    this.cache.set(id, b); return b;
  }
  private send(c: AudioContext, bus: Bus, to: AudioNode, b: AudioBuffer, t: number): AudioBufferSourceNode {
    const s = c.createBufferSource(); s.buffer = b; s.connect(to); bus.on.add(s); s.onended = () => { bus.on.delete(s); s.disconnect(); };
    s.start(Math.round(t * c.sampleRate) / c.sampleRate); return s;                       // on the sample grid, as in the WAV
  }

  play(from: Place, pattern: boolean): void {
    this.stop();
    const c = this.wake(); this.bus = this.newBus(c); this.pattern = pattern; this.at = from; this.marks = []; this.next = c.currentTime + 0.06;
    this.pump(); this.timer = setInterval(() => this.pump(), TICK);
  }
  /** Schedules everything due in the next moment. */
  pump(): void {
    const c = this.ctx, bus = this.bus; if (!c || !bus) return;
    // After a phone call the tune goes on by itself where the browser allows it: asked about once a second.
    if (c.state === 'running') this.quiet = 0; else if (++this.quiet % 40 === 0) wakeAudio(c);
    // A page that was asleep does not play what it missed all at once.
    if (this.at && this.next < c.currentTime - 0.05) this.next = c.currentTime + 0.03;
    while (this.at && this.next < c.currentTime + AHEAD) {
      const t = this.tune; let p = this.at;
      if (p.at >= t.order.length) p = { at: 0, step: 0 };
      if (p.step >= t.patterns[t.order[p.at]].len) p = { at: p.at, step: 0 };
      for (const e of eventsAt(t, t.order[p.at], p.step, this.next)) this.send(c, bus, bus.ch[e.ch], this.note(c, e.ch, e.n, e.d, e.g), e.t);
      this.marks.push({ ...p, t: this.next }); if (this.marks.length > 200) this.marks.splice(0, 100);
      this.next += stepSeconds(t); this.at = after(t, p, this.pattern);
    }
    if (!this.at && c.currentTime > this.next + 1.2) { this.stop(); this.onEnd(); }
  }
  stop(): void {
    clearInterval(this.timer); this.timer = undefined; this.at = null; this.marks = [];
    if (this.bus) { this.drop(this.bus); this.bus = null; }
  }
  /** Where the tune is now; null when it is not playing. */
  where(): Place | null { const m = lastBefore(this.marks, this.time); return this.playing && m ? { at: m.at, step: m.step } : null; }
  /** The step nearest to a moment, for playing notes in along with the tune. */
  nearest(time = this.time): Place | null { return this.playing ? quantise(this.marks, time, stepSeconds(this.tune), (at) => this.tune.patterns[this.tune.order[at]]?.len ?? 16) : null; }
  /** 0 to 1 for each channel. */
  levels(): number[] {
    const b = new Float32Array(512);
    return this.meters.map((m, i) => { m.getFloatTimeDomainData(b); let top = 0; for (const v of b) top = Math.max(top, Math.abs(v)); return Math.min(1, top / LEVEL[i]); });
  }

  /** A note from a key: sounds until `release`, two seconds at most. */
  press(id: string, ch: number, n: number, v = 12): void {
    const c = this.wake(); this.release(id);
    if (!this.keys) this.keys = this.newBus(c);
    this.mix();
    const g = c.createGain(); g.connect(this.keys.ch[ch]);
    const src = this.send(c, this.keys, g, this.note(c, ch, n, 2, v / 15), c.currentTime);
    if (ch !== DRUM_CH) this.held.set(id, { src, g });
  }
  release(id: string): void {
    const h = this.held.get(id); if (!h) return; this.held.delete(id);
    const t = this.time; h.g.gain.setTargetAtTime(0, t, RELEASE / 3); try { h.src.stop(t + 0.06); } catch { /* already over */ }
  }
  /** One short note, to hear an edit. */
  tap(ch: number, n: number, v = 12): void { this.press('tap', ch, n, v); setTimeout(() => this.release('tap'), 180); }
  /** Everything off, for good. */
  close(): void {
    this.stop(); [...this.held.keys()].forEach((k) => this.release(k));
    if (this.keys) { this.drop(this.keys); this.keys = null; }
    const c = this.ctx; this.ctx = null; this.meters = []; this.cache.clear();
    if (c) setTimeout(() => { void c.close().catch(() => {}); }, 200);
  }
}
const lastBefore = (marks: Mark[], t: number): Mark | undefined => { for (let i = marks.length - 1; i >= 0; i--) if (marks[i].t <= t) return marks[i]; return undefined; };
export function quantise(marks: Mark[], time: number, step: number, len: (at: number) => number): Place | null {
  const m = lastBefore(marks, time); if (!m) return null;
  if ((time - m.t) / step <= 0.5) return { at: m.at, step: m.step };
  const n = marks[marks.indexOf(m) + 1]; if (n) return { at: n.at, step: n.step };
  return m.step + 1 < len(m.at) ? { at: m.at, step: m.step + 1 } : { at: m.at, step: 0 };
}
