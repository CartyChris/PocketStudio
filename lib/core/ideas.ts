/* "Surprise me": rolls a buildable app or game idea for the home prompt. Each roll combines a thing to make,
   a twist, a look and one finishing touch, so ideas stay specific enough for the AI to build in one go. */

const GAMES = [
  'an endless runner', 'a tower defense game', 'a rhythm tapping game', 'a tiny roguelike dungeon crawl', 'a puzzle platformer',
  'a vertical space shooter', 'a falling-block puzzle', 'a one-screen pinball table', 'a top-down racing game', 'a cosy fishing game',
  'a frantic cooking game', 'a monster-collecting card battler', 'a golf game with one-touch shots', 'a breakout clone',
  'a snake game', 'a match-three puzzle', 'a lunar lander', 'a stealth game in a museum', 'a mini city builder', 'a typing shooter'
];
const APPS = [
  'a habit tracker', 'a pocket synthesizer', 'a pixel-art drawing toy', 'a trip budget splitter', 'a flashcard trainer',
  'a plant-watering planner', 'a generative wallpaper maker', 'a focus timer', 'a recipe scaler', 'a mood journal',
  'a bouncing-ball physics toy', 'a colour palette generator', 'a workout interval timer', 'a dice roller for board games'
];
const GAME_TWISTS = [
  'where gravity flips every ten seconds', 'where you can rewind the last three seconds', 'controlled only with swipes',
  'where every coin speeds up the music', 'set inside a snow globe you can shake', 'where the player draws the platforms',
  'with a day and night cycle that changes the enemies', 'starring a cat who cannot stop sneezing', 'played on a tiny planet you run around',
  'where the screen slowly shrinks', 'where enemies copy your last move', 'in which the lights go out between waves',
  'where you control two characters at once', 'with procedurally generated levels from a daily seed'
];
const APP_TWISTS = [
  'that celebrates streaks with confetti', 'that works with one thumb', 'with a dark mode that follows the sunset',
  'that turns your progress into a growing garden', 'that speaks results out loud', 'with drag-and-drop everything',
  'that saves everything offline', 'with a shareable summary card', 'that animates every number change'
];
const LOOKS = [
  'in neon synthwave colours', 'in Game Boy greens', 'with hand-drawn crayon art', 'in soft pastel colours',
  'styled like a glowing CRT arcade cabinet', 'in chunky 8-bit pixel art', 'with paper cut-out shapes and shadows',
  'in a minimal black and white style', 'with a cosy autumn palette', 'with a holographic glassy look'
];
const GAME_EXTRAS = [
  'with a saved high-score table', 'with screen shake and particles', 'with a built-in level editor',
  'with chiptune sound effects made in code', 'with three difficulty levels', 'with achievements to unlock',
  'with touch buttons and keyboard controls', 'with a pause menu and a tutorial screen'
];
const APP_EXTRAS = [
  'with smooth little animations', 'with an export to JSON', 'with keyboard shortcuts', 'with a weekly chart',
  'with undo for every action', 'with big touch-friendly controls', 'with a settings panel'
];

const pick = <T,>(xs: readonly T[], r: () => number): T => xs[Math.min(xs.length - 1, Math.floor(r() * xs.length))];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A deterministic random source (mulberry32) for tests and repeatable rolls. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** One idea, e.g. "A tower defense game where gravity flips every ten seconds, in neon synthwave colours, with a saved high-score table." */
export function rollIdea(r: () => number = Math.random): string {
  const game = r() < 0.7;
  const thing = game ? pick(GAMES, r) : pick(APPS, r);
  const twist = game ? pick(GAME_TWISTS, r) : pick(APP_TWISTS, r);
  const look = pick(LOOKS, r);
  const extra = game ? pick(GAME_EXTRAS, r) : pick(APP_EXTRAS, r);
  return cap(thing) + ' ' + twist + ', ' + look + ', ' + extra + '.';
}

export const IDEA_PARTS = { GAMES, APPS, GAME_TWISTS, APP_TWISTS, LOOKS, GAME_EXTRAS, APP_EXTRAS };

/** Ideas that open right away as a finished project, with no AI and no account: [idea, template folder]. */
export const READY: readonly [string, string][] = [
  ['A platform game with big jumps', 'platformer'], ['A space dodger with a high score', 'arcade'], ['Levels I can repaint', 'leveled'],
  ['A to-do list that remembers', 'todo'], ['A dashboard with charts', 'dashboard']
];
