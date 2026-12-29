// Every sound is made here from a few numbers: start and end pitch, length, shape, loudness.
const SOUNDS = {
  step: [110, 90, .03, 'triangle', .03], hit: [240, 120, .08, 'square', .06], kill: [320, 60, .18, 'sawtooth', .06], ouch: [130, 70, .16, 'sawtooth', .09],
  item: [520, 900, .12, 'triangle', .07], heal: [420, 700, .22, 'sine', .09], boom: [120, 30, .45, 'sawtooth', .14], shot: [700, 260, .12, 'square', .04],
  split: [200, 380, .12, 'sine', .07], blink: [300, 1200, .25, 'sine', .07], floor: [260, 130, .4, 'triangle', .1], dead: [220, 40, .9, 'sawtooth', .1], won: [440, 1320, .8, 'triangle', .1]
};
let ctx = null;
export const sound = { on: true };
export function play(name) {
  if (!sound.on || !SOUNDS[name]) return;
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();   // only ever called after a tap or a key
    if (ctx.state === 'suspended') ctx.resume();
    const [from, to, len, type, vol] = SOUNDS[name], t = ctx.currentTime, o = ctx.createOscillator(), v = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
    v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(.0001, t + len);
    o.connect(v).connect(ctx.destination); o.start(t); o.stop(t + len);
  } catch { /* no audio here */ }
}
