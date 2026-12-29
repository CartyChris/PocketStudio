// Who presses what: keyboard and gamepad bindings, players and turbo for the exported player. Pure tables and maths.
import { maskOf, PAD, type Button } from '../pocketcore/runtime';

export type Hotkey = 'rewind' | 'fast' | 'pause' | 'step' | 'menu';
export type Action = Button | Hotkey;
/** Which keys or gamepad inputs do what. Keys are KeyboardEvent.code; gamepad inputs are "b3" (button) or "a1-" (stick axis). */
export type Binds = Partial<Record<Action, string[]>>;
/** auto: keyboard and first gamepad are player 1, the second gamepad is player 2. split: two people on one keyboard. mixed: keyboard against gamepad. */
export type Players = 'auto' | 'split' | 'mixed';
export type SetId = 'solo' | 'left' | 'right' | 'pad';
export interface Controls { players: Players; sets: Record<SetId, Binds>; turbo: Button[] }

export const HOTKEYS: Hotkey[] = ['rewind', 'fast', 'pause', 'step', 'menu'];
/** Systems whose second controller the emulator reads. The others are handhelds with one set of buttons. */
export const TWO_PLAYERS = ['nes', 'snes', 'segaMD', 'segaMS', 'atari2600', 'atari7800', 'pce', 'psx'];

const HOT: Binds = { rewind: ['Backspace'], fast: ['Space'], pause: ['KeyP'], step: ['KeyN'], menu: ['Escape'] };
const DEFAULTS: Record<SetId, Binds> = {
  solo: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], b: ['KeyZ'], a: ['KeyX'], y: ['KeyA'], x: ['KeyS'], l: ['KeyQ'], r: ['KeyW'], start: ['Enter'], select: ['ShiftLeft', 'ShiftRight'], ...HOT },
  left: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], b: ['KeyF'], a: ['KeyG'], y: ['KeyR'], x: ['KeyT'], l: ['KeyQ'], r: ['KeyE'], start: ['Digit2'], select: ['Digit1'], ...HOT },
  right: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], b: ['Comma'], a: ['Period'], y: ['KeyL'], x: ['Semicolon'], l: ['KeyK'], r: ['Quote'], start: ['Enter'], select: ['ShiftRight'] },
  pad: { b: ['b0'], a: ['b1'], y: ['b2'], x: ['b3'], l: ['b4'], r: ['b5'], l2: ['b6'], r2: ['b7'], select: ['b8'], start: ['b9'], l3: ['b10'], r3: ['b11'], up: ['b12', 'a1-'], down: ['b13', 'a1+'], left: ['b14', 'a0-'], right: ['b15', 'a0+'], menu: ['b16'] }
};
export const defaultSet = (id: SetId): Binds => structuredCloneSafe(DEFAULTS[id]);
export const defaultControls = (): Controls => ({ players: 'auto', sets: { solo: defaultSet('solo'), left: defaultSet('left'), right: defaultSet('right'), pad: defaultSet('pad') }, turbo: [] });
/** structuredClone is missing in Safari before 15.4. */
function structuredCloneSafe<T>(v: T): T { return JSON.parse(JSON.stringify(v)) as T; }

const isAction = (a: string): a is Action => a in PAD || (HOTKEYS as string[]).includes(a);
/** Reads what storage gave back; anything odd falls back to the defaults, so a bad entry can never lock someone out. */
export function readControls(v: unknown, twoPlayers = true): Controls {
  const out = defaultControls(); if (!v || typeof v !== 'object') return out;
  const o = v as { players?: unknown; sets?: Record<string, unknown>; turbo?: unknown };
  if (twoPlayers && (o.players === 'split' || o.players === 'mixed')) out.players = o.players;
  if (Array.isArray(o.turbo)) out.turbo = o.turbo.filter((b): b is Button => typeof b === 'string' && b in PAD);
  for (const id of ['solo', 'left', 'right', 'pad'] as const) {
    const s = o.sets && typeof o.sets === 'object' ? o.sets[id] : null; if (!s || typeof s !== 'object') continue;
    for (const [a, list] of Object.entries(s)) if (isAction(a) && Array.isArray(list)) out.sets[id][a] = list.filter((c): c is string => typeof c === 'string' && (id === 'pad' ? /^(b\d{1,2}|a\d{1,2}[+-])$/ : /^\w{1,24}$/).test(c)).slice(0, 4);
  }
  if (!out.sets.solo.menu?.length) out.sets.solo.menu = ['Escape'];
  return out;
}

/** The keyboard sets in use, with the player each belongs to. */
export const keyboardSets = (c: Controls): [SetId, 0 | 1][] => (c.players === 'split' ? [['left', 0], ['right', 1]] : [['solo', 0]]);
/** Everything a key does right now: usually one thing, more when two actions share it. */
export function actionsFor(c: Controls, code: string): [0 | 1, Action][] {
  const out: [0 | 1, Action][] = [];
  for (const [id, player] of keyboardSets(c)) for (const [a, list] of Object.entries(c.sets[id])) if (list!.includes(code)) out.push([player, a as Action]);
  return out;
}
/** The player a gamepad belongs to, by its place among the connected ones. */
export const padPlayer = (c: Controls, nth: number, twoPlayers: boolean): 0 | 1 => (twoPlayers && (c.players === 'mixed' || (c.players === 'auto' && nth === 1)) ? 1 : 0);

/** Other actions that already use this key or gamepad input, among the sets used at the same time. */
export function conflicts(c: Controls, set: SetId, action: Action, code: string): { set: SetId; action: Action }[] {
  const sets: SetId[] = set === 'left' || set === 'right' ? ['left', 'right'] : [set], out: { set: SetId; action: Action }[] = [];
  for (const id of sets) for (const [a, list] of Object.entries(c.sets[id])) if (list!.includes(code) && !(id === set && a === action)) out.push({ set: id, action: a as Action });
  return out;
}
export function bind(c: Controls, set: SetId, action: Action, code: string): Controls { return { ...c, sets: { ...c.sets, [set]: { ...c.sets[set], [action]: [code] } } }; }

export interface PadLike { buttons: readonly { pressed: boolean; value?: number }[]; axes: readonly number[] }
/** What is held on a gamepad, as binding names. */
export function padInputs(g: PadLike): string[] {
  const out: string[] = []; g.buttons.forEach((b, i) => { if (b.pressed) out.push('b' + i); });
  g.axes.forEach((v, i) => { if (v < -0.5) out.push('a' + i + '-'); else if (v > 0.5) out.push('a' + i + '+'); }); return out;
}
export function readPad(binds: Binds, held: string[]): { mask: number; hot: Hotkey[] } {
  const on = (Object.keys(binds) as Action[]).filter((a) => binds[a]!.some((c) => held.includes(c)));
  return { mask: maskOf(on), hot: HOTKEYS.filter((h) => on.includes(h)) };
}

/** Turbo: buttons with it go down for 3 frames and up for 3 while they are held (10 presses a second at 60 frames). */
export const turboMask = (mask: number, turbo: number, frame: number): number => (frame % 6 < 3 ? mask : mask & ~turbo);

const WORDS: Record<string, string> = { ArrowUp: 'Up arrow', ArrowDown: 'Down arrow', ArrowLeft: 'Left arrow', ArrowRight: 'Right arrow', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt', Comma: ',', Period: '.', Semicolon: ';', Quote: "'", Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`' };
const PADWORDS = ['Bottom button', 'Right button', 'Left button', 'Top button', 'Left shoulder', 'Right shoulder', 'Left trigger', 'Right trigger', 'Select', 'Start', 'Left stick press', 'Right stick press', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Home'];
/** A key or gamepad input in words. */
export function inputName(code: string): string {
  let m: RegExpExecArray | null;
  if ((m = /^b(\d+)$/.exec(code))) return PADWORDS[+m[1]] || 'Button ' + (+m[1] + 1);
  if ((m = /^a(\d+)([+-])$/.exec(code))) return (+m[1] < 4 ? (+m[1] < 2 ? 'Left stick ' : 'Right stick ') + (+m[1] % 2 ? (m[2] === '-' ? 'up' : 'down') : m[2] === '-' ? 'left' : 'right') : 'Axis ' + (+m[1] + 1) + ' ' + m[2]);
  return WORDS[code] || code.replace(/^(Key|Digit)(?=.$)/, '').replace(/^Numpad(?=.)/, 'Numpad ');
}
/** A gamepad's own name without the numbers browsers add. */
export const padName = (id: string): string => id.replace(/\((?:STANDARD GAMEPAD|Vendor).*$/i, '').replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Gamepad';
