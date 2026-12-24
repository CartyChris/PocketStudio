// Project tools for the AI: find and read files, build the ROM, play it and look at it, compare two versions.
// Playing is exact: every input step is run twice from the same moment, with and without the buttons, so "the game
// reacted" is a measured fact and not a guess from a moving background.
import { cleanPath, extOf, type FileMap } from '../core/paths';
import { applyMod, findMod, MOD_DIR, parseMod } from '../emu/mods';
import { systemForPath } from '../emu/systems';
import type { SysId } from '../wasm/romlab';
import { hashPicture, maskOf, PAD, type Machine, type Picture } from '../pocketcore/runtime';
import { coreSystem, coreSystemForFile, type CoreSystem } from '../pocketcore/systems';
import type { BuildIssue, BuiltRom } from '../forge/types';
import type { Tool, ToolContext, ToolResult } from './types';

type ForgeCtx = ToolContext & { forge?: (files: Map<string, string | Uint8Array>) => Promise<BuiltRom> };
/** The last ROM built in each project, so game.play needs no file name and the project is not filled with builds. */
const builds = new WeakMap<ToolContext, { file: string; rom: Uint8Array }>();
/** The agent loop wraps the context to add its stop signal; builds belong to the project underneath. */
const owner = (ctx: ToolContext): ToolContext => (ctx as { original?: ToolContext }).original || ctx;
export const lastBuild = (ctx: ToolContext): { file: string; rom: Uint8Array } | undefined => builds.get(owner(ctx));

const no = (text: string): ToolResult => ({ ok: false, text });
const int = (v: unknown, d: number, lo: number, hi: number) => { const n = typeof v === 'string' && v.trim() ? Number(v) : typeof v === 'number' ? v : NaN; return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d; };
const list = (v: unknown): unknown[] => { if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return v ? [v] : []; } } return Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []; };
const lines = (s: string) => { const a = s.split('\n'); if (a.length > 1 && a[a.length - 1] === '') a.pop(); return a.map((l) => l.replace(/\r$/, '')); };
const hex = (n: number, w = 0) => '0x' + n.toString(16).padStart(w, '0');
function missing(ctx: ToolContext, path: string): ToolResult {
  const base = path.split('/').pop()!.toLowerCase(), near = ctx.list().filter((p) => p.toLowerCase().includes(base) || base.includes(p.split('/').pop()!.toLowerCase())).slice(0, 5);
  return no(`There is no file "${path}".` + (near.length ? ' Did you mean ' + near.join(', ') + '?' : ' Use files.list to see what exists.'));
}

const filesList: Tool = {
  name: 'files.list', summary: 'Lists the project files with their length. Start here.', args: { match: 'string? — only paths that contain this text' },
  async run(a, ctx) {
    const q = String(a.match || '').toLowerCase(), all = ctx.list().filter((p) => !q || p.toLowerCase().includes(q)), out: string[] = [];
    for (const p of all.slice(0, 300)) { const t = ctx.readText(p); out.push(t !== null ? `${p}  ${lines(t).length} lines` : `${p}  binary, ${(await ctx.readBytes(p))?.length ?? 0} bytes`); }
    return { ok: true, text: (out.join('\n') || (q ? 'No path contains that.' : 'The project is empty.')) + (all.length > 300 ? `\n… and ${all.length - 300} more; use "match".` : '') };
  }
};
const filesRead: Tool = {
  name: 'files.read', summary: 'Shows a text file with line numbers. Give from/to for a long one.',
  args: { path: 'string — the file', from: 'number? — first line (default 1)', to: 'number? — last line (default from + 399)' },
  async run(a, ctx) {
    const path = cleanPath(a.path), t = ctx.readText(path);
    if (t === null) return ctx.list().includes(path) ? no(`"${path}" is a binary file. Use the rom or game tools for it.`) : missing(ctx, String(a.path || path));
    const l = lines(t), from = int(a.from, 1, 1, l.length), to = int(a.to, from + 399, from, Math.min(l.length, from + 799));
    return { ok: true, text: `${path}, lines ${from}-${to} of ${l.length} (the number and the bar are not part of the file)\n` + l.slice(from - 1, to).map((s, i) => `${from + i}| ${s.length > 400 ? s.slice(0, 400) + '…' : s}`).join('\n') + (to < l.length ? `\n… ${l.length - to} more lines: files.read with "from": ${to + 1}` : '') };
  }
};
const filesSearch: Tool = {
  name: 'files.search', summary: 'Finds text (or a regular expression) in every text file, with the lines around each hit.',
  args: { query: 'string — what to find', regex: 'boolean? — treat the query as a regular expression', path: 'string? — only files whose path contains this', context: 'number? — lines around each hit (default 1)', max: 'number? — most hits to show (default 40)' },
  async run(a, ctx) {
    const q = String(a.query ?? ''); if (!q) return no('Say what to find in "query".');
    let re: RegExp; try { re = new RegExp(a.regex === true || a.regex === 'true' ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); } catch (e) { return no('That regular expression is not valid: ' + (e as Error).message); }
    const around = int(a.context, 1, 0, 8), max = int(a.max, 40, 1, 200), only = String(a.path || '').toLowerCase(), out: string[] = []; let hits = 0;
    for (const p of ctx.list()) {
      const t = only && !p.toLowerCase().includes(only) ? null : ctx.readText(p); if (t === null) continue;
      const l = lines(t); let shown = -1;
      for (let i = 0; i < l.length; i++) {
        if (!re.test(l[i].slice(0, 2000)) || ++hits > max) continue;
        const s = Math.max(shown + 1, i - around), e = Math.min(l.length - 1, i + around);
        if (shown < 0) out.push(p); else if (s > shown + 1) out.push('  …');
        for (let k = s; k <= e; k++) out.push(`  ${k + 1}${re.test(l[k]) ? ':' : ' '} ${l[k].slice(0, 220)}`);
        shown = Math.max(shown, e);
      }
    }
    return { ok: true, text: hits ? `${hits} hit${hits > 1 ? 's' : ''}${hits > max ? `, the first ${max} shown` : ''}\n` + out.join('\n') : `Nothing contains "${q}".` };
  }
};
const KEYWORD = /^(if|for|while|switch|return|else|do|sizeof|catch|function|case)$/;
/** Functions, types and labels with their line numbers. */
export function outline(path: string, text: string): { line: number; what: string }[] {
  const ext = extOf(path), out: { line: number; what: string }[] = [];
  const asm = /^(asm|s|inc|z80|a65)$/.test(ext), c = /^(c|h|cpp|hpp)$/.test(ext), js = /^(m?[jt]sx?|cjs)$/.test(ext);
  lines(text).forEach((l, i) => {
    let m: RegExpExecArray | null = null, what = '';
    if (asm) { if ((m = /^([A-Za-z_][\w]*)::?(?!=)/.exec(l))) what = m[1] + ':'; else if ((m = /^\s*([A-Za-z_]\w*)\s*(?:=|equ)\s*([^;]+)/i.exec(l)) && /^\S/.test(l)) what = m[1] + ' = ' + m[2].trim(); else if ((m = /^\s*\.(segment|macro|org)\s+([^;]+)/i.exec(l))) what = '.' + m[1] + ' ' + m[2].trim(); }
    else if (c) { if ((m = /^#define\s+(\w+(?:\([^)]*\))?)/.exec(l))) what = '#define ' + m[1]; else if ((m = /^(?!\s|return\b|else\b)([\w\s*]+?[\s*])(\w+)\s*\(([^;]*)\)?\s*\{?\s*(?:\/[/*].*)?$/.exec(l)) && !KEYWORD.test(m[2])) what = l.replace(/\s*\{.*$/, '').trim(); else if ((m = /^(?:typedef\s+)?(struct|enum|union)\s+(\w+)?/.exec(l))) what = l.replace(/\s*\{.*$/, '').trim(); }
    else if (js) { if ((m = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(function\*?|class|interface|enum|type)\s+(\w+)/.exec(l)) || (m = /^\s*(?:export\s+)?(const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*(?::[^=]+)?=>/.exec(l))) what = m[1] + ' ' + m[2]; else if ((m = /^\s+(?:static\s+|async\s+|get\s+|set\s+|private\s+|public\s+)*(\w+)\s*\([^)]*\)\s*(?::[^{]+)?\{\s*$/.exec(l)) && !KEYWORD.test(m[1])) what = '  ' + m[1] + '()'; }
    else if ((m = /^(#{1,4}\s.+|\s*(?:def|class|func|fn)\s+\w+)/.exec(l))) what = m[1];
    if (what) out.push({ line: i + 1, what: what.slice(0, 160) });
  });
  return out;
}
const filesOutline: Tool = {
  name: 'files.outline', summary: 'Lists the functions, types and labels of a C, JavaScript/TypeScript or assembly file with line numbers.', args: { path: 'string — the file' },
  async run(a, ctx) {
    const path = cleanPath(a.path), t = ctx.readText(path); if (t === null) return missing(ctx, String(a.path || ''));
    const o = outline(path, t); return { ok: true, text: `${path}, ${lines(t).length} lines\n` + (o.slice(0, 250).map((x) => `${x.line}  ${x.what}`).join('\n') || 'No functions or labels found; use files.read.') };
  }
};

const showIssue = (ctx: ToolContext, i: BuildIssue) => { const src = i.file && i.line ? lines(ctx.readText(i.file) || '')[i.line - 1] : undefined; return `${i.severity}: ${i.file ? i.file + (i.line ? ':' + i.line : '') + ': ' : ''}${i.message}` + (src !== undefined ? `\n    ${i.line}| ${src.trim().slice(0, 200)}` : ''); };
async function build(ctx: ToolContext): Promise<{ built?: BuiltRom; text: string; ok: boolean }> {
  const forge = (ctx as ForgeCtx).forge;
  if (!ctx.list().includes('rom.json')) return { ok: false, text: 'This project has no rom.json, so there is no ROM to build: web projects run directly in the preview. To make a console game, create rom.json, e.g. {"system":"gba","title":"MY GAME"}.' };
  if (!forge) return { ok: false, text: 'The ROM builder is not available here.' };
  const files = new Map<string, string | Uint8Array>();
  for (const p of ctx.list()) { if (p.startsWith('exports/')) continue; const t = ctx.readText(p), v = t ?? (coreSystemForFile(p) ? null : await ctx.readBytes(p)); if (v !== null && v.length < 8 << 20) files.set(p, v); }
  try {
    const b = await forge(files), sys = b.system === 'nds' ? '' : b.name.includes('.') ? b.name : b.name + '.' + b.system;
    builds.set(owner(ctx), { file: sys || b.name, rom: b.rom });
    const warn = b.issues.filter((i) => i.severity === 'warning');
    return { built: b, ok: true, text: `Build succeeded: ${sys || b.name}, ${b.rom.length} bytes, for ${b.system}.` + (coreSystem(b.system) ? '' : (ctx as { studio?: { shot?: unknown } }).studio?.shot ? ' game.play cannot run this system: use preview.look and preview.play, which show it in the full emulator.' : ' game.play cannot run this system: check the code with care and say that it was not played.') + (warn.length ? `\n${warn.length} warning${warn.length > 1 ? 's' : ''}:\n` + warn.slice(0, 8).map((i) => showIssue(ctx, i)).join('\n') : '') };
  } catch (e) {
    const issues = (e as { issues?: BuildIssue[] }).issues;
    return { ok: false, text: issues?.length ? `Build failed, ${issues.length} problem${issues.length > 1 ? 's' : ''}:\n` + issues.slice(0, 12).map((i) => showIssue(ctx, i)).join('\n') + '\nFix the first one first: later ones are often caused by it.' : 'Build failed: ' + (e as Error).message };
  }
}
const projectBuild: Tool = {
  name: 'project.build', summary: 'Builds the ROM of a rom.json project. Reports each error with its file, line and source line. Run it after every code change.', args: {},
  run: async (_a, ctx) => { const r = await build(ctx); return { ok: r.ok, text: r.text }; }
};

/* ----- playing ----- */
interface Watch { address: number; size: number; name: string }
export interface Shot { label: string; frame: number; pic: Picture }
export interface PlayStep { did: string; changed: boolean; reacted: boolean | null; frame: number; pic: Picture }
export interface PlayResult { steps: PlayStep[]; shots: Shot[]; watched: string[]; frames: number; crash: string | null; blank: boolean; frozen: boolean; notes: string[]; system: CoreSystem }
const MAX_FRAMES = 7200, MAX_SHOTS = 6;
const copy = (p: Picture): Picture => ({ w: p.w, h: p.h, data: p.data.slice() });
/** Share of the most common colour, 0…1, and how many colours there are. */
export function colours(p: Picture): { count: number; top: number; main: [string, number][] } {
  const d = new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h), m = new Map<number, number>();
  for (let i = 0; i < d.length; i++) { const c = d[i] & 0xffffff; m.set(c, (m.get(c) || 0) + 1); }
  const s = [...m].sort((a, b) => b[1] - a[1]);
  return { count: s.length, top: s.length ? s[0][1] / d.length : 1, main: s.slice(0, 5).map(([c, n]) => ['#' + [c & 255, (c >> 8) & 255, (c >> 16) & 255].map((x) => x.toString(16).padStart(2, '0')).join(''), n / d.length]) };
}
const flat = (p: Picture): boolean => { const d = new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h), c = d[0] & 0xffffff; for (let i = 1; i < d.length; i++) if ((d[i] & 0xffffff) !== c) return false; return true; };
/** How many pixels differ and the box that holds them. */
export function pictureDiff(a: Picture, b: Picture): { pixels: number; box: string } {
  if (a.w !== b.w || a.h !== b.h) return { pixels: Math.max(a.w * a.h, b.w * b.h), box: `size ${a.w}x${a.h} against ${b.w}x${b.h}` };
  const x = new Uint32Array(a.data.buffer, a.data.byteOffset, a.w * a.h), y = new Uint32Array(b.data.buffer, b.data.byteOffset, a.w * a.h);
  let n = 0, x0 = a.w, y0 = a.h, x1 = -1, y1 = -1;
  for (let i = 0; i < x.length; i++) if ((x[i] ^ y[i]) & 0xffffff) { n++; const px = i % a.w, py = (i / a.w) | 0; if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
  return { pixels: n, box: n ? `x ${x0}-${x1}, y ${y0}-${y1}` : '' };
}
/** The picture as a small grid of letters, one per colour, for models that cannot see. */
export function letterPicture(p: Picture, cols = 48): string {
  const cell = Math.max(1, Math.ceil(p.w / cols)), tall = cell * 2, d = new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h), names = new Map<number, string>(), rows: string[] = [];
  const back = (() => { const m = new Map<number, number>(); for (const v of d) m.set(v & 0xf8f8f8, (m.get(v & 0xf8f8f8) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0; })();
  names.set(back, '.');
  for (let y = 0; y < p.h; y += tall) {
    let row = '';
    for (let x = 0; x < p.w; x += cell) {
      const m = new Map<number, number>(); let other = 0, area = 0;
      for (let j = y; j < Math.min(p.h, y + tall); j++) for (let i = x; i < Math.min(p.w, x + cell); i++) { const c = d[j * p.w + i] & 0xf8f8f8; area++; if (c !== back) { other++; m.set(c, (m.get(c) || 0) + 1); } }
      const c = other > area * 0.06 ? [...m].sort((a, b) => b[1] - a[1])[0][0] : back;   // sprites smaller than a cell must stay visible, single star pixels not
      if (!names.has(c)) names.set(c, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[names.size - 1] || '?');
      row += names.get(c);
    }
    rows.push(row);
  }
  const legend = [...names].slice(0, 12).map(([c, n]) => n + '=#' + [c & 255, (c >> 8) & 255, (c >> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join('')).join(' ');
  return `each letter is ${cell}x${tall} pixels; ${legend}\n` + rows.join('\n');
}

export async function playScript(ctx: ToolContext, rom: Uint8Array, file: string, script: unknown[], watch: Watch[]): Promise<PlayResult> {
  const { machine: m, system } = await ctx.machine(rom, file);
  const r: PlayResult = { steps: [], shots: [], watched: [], frames: 0, crash: null, blank: false, frozen: false, notes: [], system };
  const run = (n: number) => { n = Math.min(n, MAX_FRAMES - r.frames); if (n > 0) { m.run(n, true); r.frames += n; } };
  const peek = (label: string) => { if (!watch.length) return; r.watched.push(`${label}: ` + watch.map((w) => { const b = m.read(w.address, w.size); if (!b) return `${w.name} = not in memory`; let v = 0; for (let i = 0; i < b.length; i++) v += b[system.cpu === '68000' ? b.length - 1 - i : i] * 2 ** (8 * i); return `${w.name} = ${v} (${hex(v, w.size * 2)})`; }).join(', ')); };
  let now: Picture | null = null, moved = false, answered = false, early = false;
  const shoot = (label: string) => { if (!now) { run(1); now = copy(m.picture()); } if (r.shots.length < MAX_SHOTS) r.shots.push({ label, frame: r.frames, pic: now }); else if (r.shots.length === MAX_SHOTS) r.notes.push(`Only the first ${MAX_SHOTS} screenshots were kept.`); peek(label); };
  try {
    for (const raw of script.slice(0, 60)) {
      if (ctx.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, before: Picture | null = now;
      const asked = list(s.press ?? s.hold ?? s.tap ?? []).flatMap((b) => String(b).toLowerCase().split(/[+, ]+/)).filter(Boolean), unknown = asked.filter((b) => !(b in PAD));
      if (unknown.length) r.notes.push(`There is no button "${unknown.join('", "')}". Buttons: ${[...system.face, ...system.shoulder, ...system.small].map((b) => b.pad).join(', ')}, up, down, left, right.`);
      const mask = maskOf(asked), held = 'hold' in s, n = int(s.frames ?? (asked.length ? undefined : s.wait), asked.length ? (held ? 30 : 6) : 0, 0, MAX_FRAMES);
      if (s.reset === true) { m.reset(); run(1); now = copy(m.picture()); }
      if (n > 0 && r.frames < MAX_FRAMES) {
        const tail = mask && !held ? 6 : 0, go = (buttons: number) => { m.pad(buttons); run(n); m.pad(0); if (tail) run(tail); };
        let reacted: boolean | null = null, state: Uint8Array | null = null; const at = r.frames;
        if (mask) try { state = m.saveState(); } catch { /* this core cannot; report only whether the picture changed */ }
        go(mask); now = copy(m.picture());
        if (state) { const after = m.saveState(), end = r.frames; m.loadState(state); r.frames = at; go(0); reacted = hashPicture(m.picture()) !== hashPicture(now); m.loadState(after); r.frames = end; }
        const changed = !before || hashPicture(before) !== hashPicture(now); if (before && changed) moved = true;
        if (reacted) answered = true;
        // The first press did nothing: a game that is still loading its sound or levels ignores buttons. Try the same press later, on a copy.
        if (reacted === false && !answered && !early && state) {
          early = true; const here = m.saveState();
          for (const wait of [90, 180]) { m.run(wait); const s0 = m.saveState(); m.run(n + 60); const without = hashPicture(m.picture()); m.loadState(s0); m.pad(mask); m.run(n); m.pad(0); m.run(60); if (hashPicture(m.picture()) !== without) { r.notes.push(`${asked.join('+')} had no effect at frame ${at}, but works around frame ${r.frames + wait}: the game was still starting. Begin the script with {"wait":${Math.ceil((r.frames + wait) / 30) * 30}}.`); break; } m.loadState(here); }
          m.loadState(here);
        }
        r.steps.push({ did: mask ? `${held ? 'held' : 'pressed'} ${asked.join('+')} for ${n} frames` : `waited ${n} frames`, changed, reacted, frame: r.frames, pic: now });
      }
      if (s.shot !== undefined && s.shot !== false) shoot(typeof s.shot === 'string' && s.shot ? s.shot.slice(0, 60) : 'frame ' + r.frames);
      await Promise.resolve();
    }
    if (!r.shots.length) shoot('end');
    // Still nothing moving? Give it one more second, then try the usual buttons: a title screen that waits is not frozen.
    if (!moved && now) { const last = hashPicture(now); run(60); moved = hashPicture(m.picture()) !== last; }
    for (const name of moved || !now ? [] : ['start', 'a', 'right']) {
      const last = hashPicture(m.picture()); m.pad(maskOf([name])); run(8); m.pad(0); run(40);
      if (hashPicture(m.picture()) !== last) { moved = true; r.notes.push(`The picture stood still until ${name} was pressed (a check after your script). To see the game itself, press ${name} in the script.`); break; }
    }
    r.frozen = !moved;
    // Games switch the screen off between two scenes. If every picture fell into such a gap, wait for the game to draw again.
    for (let i = 0; i < 12 && r.shots.length && r.shots.every((s) => flat(s.pic)); i++) { run(15); const p = m.picture(); if (!flat(p)) { r.shots.push({ label: 'a little later', frame: r.frames, pic: copy(p) }); r.notes.push('Your screenshot fell between two scenes (one flat colour), so one more was taken when the game drew again. Wait longer before the next shot.'); } }
  } catch (e) { if ((e as Error).name === 'AbortError') throw e; r.crash = (e as Error).message; }
  r.blank = r.shots.length ? r.shots.every((s) => flat(s.pic)) : !r.crash;
  if (r.frames >= MAX_FRAMES) r.notes.push(`The run stopped at ${MAX_FRAMES} frames (two minutes of game time).`);
  return r;
}

const SCRIPT = 'json — steps such as [{"wait":60},{"press":["start"],"frames":10},{"hold":["right","a"],"frames":40},{"shot":"after jump"}]; 60 frames are one second; press lets go afterwards';
const watches = (v: unknown): Watch[] => list(v).slice(0, 16).map((x) => { const o = (x && typeof x === 'object' ? x : { address: x }) as Record<string, unknown>, address = Number(o.address); return { address, size: int(o.size, 1, 1, 4), name: String(o.name || o.address) }; }).filter((w) => Number.isFinite(w.address) && w.address >= 0);
/** Mods are data that is applied when the game starts; playing the untouched file would prove nothing about them. */
function withMod(ctx: ToolContext, rom: Uint8Array, file: string): { rom: Uint8Array; note: string; bad: boolean } {
  const files: FileMap = {}; for (const p of ctx.list()) if (p.startsWith(MOD_DIR)) { const t = ctx.readText(p); if (t !== null) files[p] = t; }
  const at = findMod(files, file); if (!at) return { rom, note: '', bad: false };
  const { mod, error } = parseMod(String(files[at]));
  if (!mod) return { rom, note: `${at} was NOT applied: ${error || 'it cannot be read'}`, bad: true };
  if (mod.enabled === false) return { rom, note: `${at} is switched off ("enabled": false), so this is the original game.`, bad: false };
  const r = applyMod(rom, mod, systemForPath(file) as SysId);
  return { rom: r.bytes, note: `${at}: ${r.applied} edit${r.applied === 1 ? '' : 's'} applied` + (r.errors.length ? `, ${r.errors.length} refused:\n` + r.errors.slice(0, 6).map((e) => '- ' + e).join('\n') : '.'), bad: r.errors.length > 0 };
}
async function gameFile(ctx: ToolContext, want: unknown): Promise<{ rom: Uint8Array; file: string } | ToolResult> {
  const path = cleanPath(want), b = lastBuild(ctx);
  if (path && !(b && path === b.file)) { const rom = await ctx.readBytes(path); return rom ? { rom, file: path } : missing(ctx, String(want)); }
  if (b) return { rom: b.rom, file: b.file };
  if (ctx.list().includes('rom.json')) return no('Nothing is built yet. Run project.build first.');
  const games = ctx.list().filter((p) => coreSystemForFile(p));
  if (games.length !== 1) return no(games.length ? 'Say which game in "file": ' + games.slice(0, 10).join(', ') : 'There is no game file in this project.');
  return { rom: (await ctx.readBytes(games[0]))!, file: games[0] };
}
const describe = (p: Picture) => { const c = colours(p); return `${p.w}x${p.h}, ${c.count} colour${c.count === 1 ? '' : 's'}, mostly ${c.main.slice(0, 3).map(([n, s]) => `${n} ${Math.round(s * 100)}%`).join(', ')}`; };
const gamePlay: Tool = {
  name: 'game.play', summary: 'Plays a built ROM or game file with a button script and returns screenshots, whether each input had an effect, crashes, and blank or frozen screens. Run it after every successful build.',
  args: { script: SCRIPT, file: 'string? — a game file (default: the last project.build)', watch: 'json? — memory to print at each shot, e.g. [{"address":"0x03000010","size":2,"name":"score"}]', original: 'boolean? — play a ROM without its mod file', letters: 'boolean? — also draw each shot as a grid of letters; use it when you cannot see pictures' },
  async run(a, ctx) {
    const g = await gameFile(ctx, a.file); if ('text' in g) return g;
    const mod = a.original === true || a.original === 'true' ? { rom: g.rom, note: '', bad: false } : withMod(ctx, g.rom, g.file);
    let script = list(a.script); if (!script.length) script = [{ wait: 90 }, { shot: 'start' }, { press: ['start'], frames: 8 }, { wait: 60 }, { shot: 'after Start' }, { hold: ['right'], frames: 40 }, { shot: 'after Right' }];
    const r = await playScript(ctx, mod.rom, g.file, script, watches(a.watch));
    if (mod.note && !mod.bad) r.notes.unshift(mod.note);
    const bad = [mod.bad && 'MOD: ' + mod.note, r.crash && 'CRASH: ' + r.crash, r.blank && (r.steps.some((s) => !flat(s.pic)) ? 'BLANK: the game was drawing, then the screen went to one flat colour and stayed there for three seconds. It may have crashed in the scene that comes next.' : 'BLANK: every screenshot is one flat colour. The game draws nothing.'), !r.crash && !r.blank && r.frozen && 'FROZEN: the picture never changed, not even after Start, A and Right were pressed.'].filter(Boolean);
    const inputs = r.steps.filter((s) => s.reacted !== null), dead = inputs.filter((s) => !s.reacted);
    const out = [`Played ${g.file} (${r.system.name}) for ${r.frames} frames: ${bad.length ? 'PROBLEM' : 'it runs'}${inputs.length ? `, ${inputs.length - dead.length} of ${inputs.length} inputs had an effect` : ''}.`, ...bad as string[],
      ...r.steps.map((s) => `- ${s.did}: ${s.reacted === null ? (s.changed ? 'picture changed' : 'picture stayed the same') : s.reacted ? 'the buttons changed the picture' : 'NO EFFECT: the picture is the same as without the buttons'}`),
      ...r.shots.map((s, i) => `Screenshot ${i + 1} "${s.label}" at frame ${s.frame}: ${describe(s.pic)}` + (i ? (() => { const d = pictureDiff(r.shots[i - 1].pic, s.pic); return d.pixels ? `; ${d.pixels} pixels differ from the one before (${d.box})` : '; same as the one before'; })() : '') + (a.letters === true || a.letters === 'true' ? '\n' + letterPicture(s.pic) : '')),
      ...r.watched.map((w) => 'Memory at ' + w), ...r.notes];
    return { ok: !bad.length, text: out.join('\n'), images: await Promise.all(r.shots.map((s) => ctx.png(s.pic.data, s.pic.w, s.pic.h, 2))) };
  }
};
const gameCompare: Tool = {
  name: 'game.compare', summary: 'Plays two ROMs with the same script and reports where they differ. Use it to check a mod against the original.',
  args: { a: 'string? — the first game file (default: the only game here)', b: 'string? — the second one (default: the last project.build, or the first file with its mod)', script: SCRIPT },
  async run(a, ctx) {
    const one = await gameFile(ctx, a.a); if ('text' in one) return one;
    let two = a.b || lastBuild(ctx) ? await gameFile(ctx, a.b) : { rom: one.rom, file: one.file }; if ('text' in two) return two;
    const mod = two.file === one.file && two.rom === one.rom ? withMod(ctx, two.rom, two.file) : null;
    if (mod?.bad) return no('MOD: ' + mod.note); if (mod?.note) two = { rom: mod.rom, file: two.file + ' with its mod' };
    const script = list(a.script).length ? list(a.script) : [{ wait: 120 }, { shot: 'start' }, { press: ['start'], frames: 8 }, { wait: 60 }, { shot: 'after Start' }];
    const x = await playScript(ctx, one.rom, one.file, script, []), y = await playScript(ctx, two.rom, two.file.replace(/ with its mod$/, ''), script, []), out: string[] = [], images: string[] = [];
    for (const [n, r] of [[one.file, x], [two.file, y]] as const) if (r.crash || r.blank) out.push(`${n}: ${r.crash ? 'crashed: ' + r.crash : 'blank screen'}`);
    let bytes = Math.abs(one.rom.length - two.rom.length); for (let i = Math.min(one.rom.length, two.rom.length) - 1; i >= 0; i--) if (one.rom[i] !== two.rom[i]) bytes++;
    x.steps.forEach((s, i) => { const t = y.steps[i]; if (!t) return; const d = pictureDiff(s.pic, t.pic); out.push(`- ${s.did}: ${d.pixels ? `${d.pixels} pixels differ (${d.box})` : 'identical'}`); });
    for (let i = 0; i < Math.min(x.shots.length, y.shots.length); i++) { const d = pictureDiff(x.shots[i].pic, y.shots[i].pic); if (d.pixels && images.length < 6) images.push(await ctx.png(x.shots[i].pic.data, x.shots[i].pic.w, x.shots[i].pic.h, 2), await ctx.png(y.shots[i].pic.data, y.shots[i].pic.w, y.shots[i].pic.h, 2)); }
    const differs = x.steps.some((s, i) => y.steps[i] && pictureDiff(s.pic, y.steps[i].pic).pixels);
    return { ok: !y.crash && !y.blank, images, text: `${one.file} and ${two.file}: ${bytes} bytes differ; ${differs ? 'they look different' : 'no visible difference in this script'}.\n` + out.join('\n') + (images.length ? '\nThe pictures come in pairs: first file, then second.' : '') };
  }
};

export const projectTools: Tool[] = [filesList, filesRead, filesSearch, filesOutline, projectBuild, gamePlay, gameCompare];
export type { Machine };
