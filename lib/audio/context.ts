/* The browser's sound output, for the labs. Both are for a tap or a key press: browsers keep sound off until then. */
export function makeAudio(): AudioContext {
  // On iPhone the ring switch also silences sound made in code, unless the page says that it plays media.
  try { const s = (navigator as { audioSession?: { type: string } }).audioSession; if (s) s.type = 'playback'; } catch { /* older */ }
  return new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
}
/** Safari has a state of its own, "interrupted", after a phone call or a locked screen. It may refuse for now: the next tap tries again. */
export function wakeAudio(c: AudioContext): void { if (c.state !== 'running') void c.resume().catch(() => {}); }
