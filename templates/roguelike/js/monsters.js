// What each kind of monster does with its turn. One function per kind: read them, copy one, invent your own.
// g is the game (js/game.js); m the monster; to.x / to.y the hero; w a few helpers.
import { random, pick } from './random.js';
import { SIDES } from './map.js';

export const brains = {
  /** Walks the shortest way to you and bites. */
  rat(g, m, w) { if (!w.bite(m)) w.chase(m); },

  /** Two quick moves, and half of the time it flutters off to the side. */
  bat(g, m, w) {
    for (let i = 0; i < 2 && !g.over; i++) {
      if (random(g) < 0.5) { const [dx, dy] = pick(g, SIDES); w.step(m, m.x + dx, m.y + dy); }
      else if (w.bite(m)) return;
      else w.chase(m);
    }
  },

  /** Slow-witted: rests one turn in four. The splitting happens when it is hit, see "hurt" in game.js. */
  slime(g, m, w) { if (random(g) < 0.25) return; if (!w.bite(m)) w.chase(m); },

  /** Lines up with you, shows where it aims for one turn, then shoots along that line and needs a turn to load again: that is
   *  your chance to come closer. Backs off when you are near but not in line. */
  spitter(g, m, w) {
    if (m.aim) { const a = m.aim; m.aim = null; w.shoot(m, a[0], a[1]); m.tired = true; return; }
    if (m.tired) { m.tired = false; return; }
    const line = w.lineToHero(m, 7);
    if (line) { m.aim = line; return; }
    if (w.distance(m) <= 2) w.flee(m); else w.chase(m);
  },

  /** Wakes only when you are near, and takes one turn to lift its feet. */
  guard(g, m, w) {
    m.tired = !m.tired;
    if (m.tired) return;
    if (!w.bite(m)) w.chase(m);
  }
};
export const wakeAt = { guard: 4 };   // steps; the others wake as soon as you can see them
