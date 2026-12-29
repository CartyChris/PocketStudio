// Makes the sound. Works on the speakers and, with an OfflineAudioContext, straight into a file.
import { frequency, knob } from './music.js';

export function makeEngine(ctx, sound) {
  const out = ctx.createDynamicsCompressor(), main = ctx.createGain(), echo = ctx.createDelay(1), back = ctx.createGain(), wet = ctx.createGain();
  main.gain.value = .8; out.threshold.value = -10; out.ratio.value = 6; main.connect(out); out.connect(ctx.destination);
  echo.delayTime.value = .28; back.gain.value = .42; echo.connect(back).connect(echo); wet.connect(echo); echo.connect(main);
  const hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); { const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const gain = (t, from, len) => { const g = ctx.createGain(); g.gain.setValueAtTime(from, t); g.gain.exponentialRampToValueAtTime(.0001, t + len); return g; };
  const noise = (t, len, type, f, vol) => { const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(); s.buffer = hiss; b.type = type; b.frequency.value = f; s.connect(b).connect(gain(t, vol, len)).connect(main); s.start(t, Math.random() * .5, len + .02); };
  const tone = (t, from, to, len, vol, type = 'sine') => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len * .5); o.connect(gain(t, vol, len)).connect(main); o.start(t); o.stop(t + len + .02); };
  const drums = {
    kick: (t, v) => { tone(t, 165, 44, .34, v); noise(t, .012, 'highpass', 1500, v * .3); },
    snare: (t, v) => { noise(t, .19, 'highpass', 1400, v * .55); tone(t, 220, 150, .11, v * .45, 'triangle'); },
    hat: (t, v) => noise(t, .055, 'highpass', 7500, v * .36),
    clap: (t, v) => { for (const d of [0, .011, .024]) noise(t + d, d === .024 ? .16 : .02, 'bandpass', 1300, v * .7); }
  };
  /** Starts a note. Returns a function that lets it go. */
  function note(n, t, vol = .3) {
    const a = ctx.createOscillator(), b = ctx.createOscillator(), low = ctx.createBiquadFilter(), g = ctx.createGain(), send = ctx.createGain(), f = frequency(n), top = Math.min(ctx.sampleRate * .45, knob.cutoff(sound.tone)), tail = knob.release(sound.length);
    a.type = b.type = sound.wave; a.frequency.value = f; b.frequency.value = f; b.detune.value = 7; low.type = 'lowpass'; low.Q.value = knob.sharp(sound.bite);
    low.frequency.setValueAtTime(Math.min(ctx.sampleRate * .45, top * (1 + sound.bite / 30)), t); low.frequency.setTargetAtTime(top, t, .06 + tail * .15);
    const loud = vol * (sound.wave === 'sine' ? 1.5 : sound.wave === 'triangle' ? 1.3 : .7); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + .006); g.gain.setTargetAtTime(loud * .6, t + .01, .15);
    send.gain.value = knob.echo(sound.space); a.connect(low); b.connect(low); low.connect(g); g.connect(main); g.connect(send).connect(wet); a.start(t); b.start(t);
    let gone = false;
    return (at) => { if (gone) return; gone = true; at = Math.max(at, t + .02); g.gain.cancelScheduledValues(at); g.gain.setTargetAtTime(0, at, tail / 4); a.stop(at + tail * 1.6 + .05); b.stop(at + tail * 1.6 + .05); a.onended = () => { g.disconnect(); send.disconnect(); }; };
  }
  /** Plays everything a pattern has on one step. */
  function step(p, i, t) {
    for (const d in drums) if (p[d][i]) drums[d](t, p[d][i] === 2 ? .8 : .32);
    if (p.tune[i] !== null) note(p.tune[i], t, .26)(t + (15 / p.bpm) * .85);
  }
  return { ctx, out, drums, note, step, tempo: (bpm) => echo.delayTime.setTargetAtTime(Math.min(1, 45 / bpm), ctx.currentTime, .05) };
}
