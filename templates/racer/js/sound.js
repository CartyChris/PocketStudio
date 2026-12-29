// The engine is two humming tones that rise with the speed. Everything else is a short note.
let ctx = null, engine = null;
export const sound = { on: true };
export function wake() {   // called from a tap or a key: phones allow sound only then
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume();
    if (engine) return;
    const out = ctx.createGain(), low = ctx.createBiquadFilter(), a = ctx.createOscillator(), b = ctx.createOscillator();
    out.gain.value = 0; low.type = 'lowpass'; low.frequency.value = 500; a.type = 'sawtooth'; b.type = 'square'; a.connect(low); b.connect(low); low.connect(out).connect(ctx.destination); a.start(); b.start(); engine = { out, low, a, b };
  } catch { ctx = null; }
}
/** speed 0..1; quiet stops it. Seven gears: the tone climbs and drops back. */
export function hum(speed, quiet) {
  if (!engine) return; const t = ctx.currentTime, gear = speed * 6, f = 45 + (gear % 1) * 45 + Math.floor(gear) * 9;
  engine.a.frequency.setTargetAtTime(f, t, .05); engine.b.frequency.setTargetAtTime(f / 2, t, .05); engine.low.frequency.setTargetAtTime(300 + speed * 900, t, .1); engine.out.gain.setTargetAtTime(quiet || !sound.on ? 0 : .035 + speed * .02, t, .08);
}
export function note(from, to, len = .15, type = 'triangle', vol = .08) {
  if (!ctx || !sound.on) return; const t = ctx.currentTime, o = ctx.createOscillator(), v = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len); v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(.0001, t + len); o.connect(v).connect(ctx.destination); o.start(t); o.stop(t + len);
}
