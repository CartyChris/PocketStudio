// A small random generator that always gives the same numbers for the same seed.
// The state is one number kept on the object you pass in, so a saved game goes on exactly where it was.

export function random(s) {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** A whole number from a to b, both included. */
export const between = (s, a, b) => a + Math.floor(random(s) * (b - a + 1));
export const pick = (s, list) => list[Math.floor(random(s) * list.length)];

export function hash(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}
/** The same words for everyone on the same day. */
export const dailySeed = (d = new Date()) => 'daily ' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const WORDS = ['amber', 'badger', 'cellar', 'dusty', 'ember', 'fern', 'gravel', 'hollow', 'iron', 'jackdaw', 'kettle', 'lantern', 'mossy', 'nettle', 'onyx', 'pebble', 'quiet', 'rusty', 'sable', 'thistle'];
export const newSeed = () => [0, 0].map(() => WORDS[Math.floor(Math.random() * WORDS.length)]).join(' ') + ' ' + Math.floor(Math.random() * 1000);
