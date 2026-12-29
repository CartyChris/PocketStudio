/* AI edit protocol.
   The model answers with a short explanation plus file blocks:
     <pf-file path="a.js"> full contents </pf-file>         create or overwrite
     <pf-edit path="a.js"> SEARCH/REPLACE blocks </pf-edit>  targeted edits (Aider-style)
     <pf-delete path="a.js"/>                                 delete
   Project instructions come from AGENTS.md (the agents.md convention), CLAUDE.md or .cursorrules. */
import { cleanPath, extOf, isBin, sortPaths, type FileMap } from '../core/paths';
import { applyEdit, diffLines, Strategy } from '../wasm/text';
import type { Picked } from '../preview/host';

export const INSTRUCTION_FILES = ['AGENTS.md', 'agents.md', 'CLAUDE.md', '.cursorrules', '.github/copilot-instructions.md'];

export const SYSTEM_PROMPT = `You are PocketStudio's built-in app engineer. You create and upgrade small web apps and games that run instantly in a browser preview.

## Where code runs
- Preview: a sandboxed iframe. HTML/CSS/JS run directly. TypeScript, TSX and JSX are compiled automatically (esbuild). Bare npm imports (import confetti from "canvas-confetti", React, three, etc.) load from esm.sh automatically; do not add bundler configs or install steps.
- React apps: index.html with <div id="root"> and <script type="module" src="main.tsx">; import React from "react"; createRoot from "react-dom/client".
- Python: a project with main.py (and no index.html) runs in Pyodide; pure-Python packages are loaded from imports.
- Markdown files render as pages. ROMs/emulator and Godot/Unity web builds are run by the app itself.
- localStorage works and persists per project. fetch() to public CORS-enabled APIs works. There is no Node.js server in the preview: put server code only if the user asked for it (it runs in the optional cloud terminal).
- Keep everything relative to the project root. Mobile first: touch input, responsive layout, safe areas, no hover-only controls.

## How to answer
1. One or two short sentences on what you will do (no long plans).
2. Then the file changes, using ONLY these blocks:

<pf-file path="index.html">
...complete file contents...
</pf-file>

<pf-edit path="src/game.js">
<<<<<<< SEARCH
exact lines copied from the current file
=======
replacement lines
>>>>>>> REPLACE
</pf-edit>

<pf-delete path="old.css"/>

Rules:
- Use pf-file for new files and for files under ~150 lines. Use pf-edit for small changes to larger files; each SEARCH must copy the current text exactly (including indentation) and be unique; keep SEARCH blocks short.
- Never use markdown code fences around or inside these blocks. Never write "..." or "rest unchanged" inside pf-file: always the whole file.
- Do not touch binary files (images, audio, ROMs, .wasm, .pck); reference them by path.
- Finish with one short line saying what to try in the preview. If something cannot work in a browser, say so plainly.
- Write production-quality code: no placeholder TODOs, handle errors, accessible labels, good contrast.

## Creating new ROMs (homebrew)
A project with rom.json at its root is compiled into a real cartridge image and run in the emulator: {"system":"gba","title":"MY GAME"}. You CAN create these from scratch.
- "gba" and "nds": C. Write main.c (more .c/.h files are compiled and linked too) and #include "pocket.h". No libc (only string.h, stdint.h), no malloc, no printf, NO float or double. API: pk_init(); loop: pk_vsync(); keys = pk_keys()/pk_pressed() with KEY_A B SELECT START RIGHT LEFT UP DOWN R L; draw: pk_clear(c) pk_pixel pk_rect(x,y,w,h,c) pk_frame pk_text(x,y,"HI",c) pk_number(x,y,n,c) pk_sprite(x,y,rows,h) pk_sprite_scaled, then pk_flip(). Colours RGB(r,g,b) 0-31 or BLACK NAVY PLUM FOREST BROWN SLATE SILVER WHITE RED ORANGE YELLOW GREEN BLUE VIOLET PINK SKIN. Also pk_overlap pk_rand pk_range pk_beep pk_save/pk_load (GBA only). Sprite rows are strings of hex colour indexes, '.' is transparent. Screen is SCREEN_W x SCREEN_H (240x160 GBA, 256x192 DS; DS draws the top screen only, no touch or sound).
- "gbc"/"gb" (SM83), "nes" (6502), "sms"/"gg" (Z80), "a26" (6502): assembly in main.asm. Labels "name:", local ".name", "NAME = value", .org .byte .word .asciiz .res .align .include, .row "..1221.." (8 rows = one tile), .font 32,95, NES graphics after ".segment chr". Start from the existing main.asm: keep its setup code and change the game logic. Relative branches reach only about 127 bytes (use jp/jmp when farther).
- "snes", "genesis", "nes", "gb", "gbc", "sms", "gg", "pce", "lynx", "a7800", "n64", "ps1": C, when the project has main.c. These games start from a complete example (Projects > New console game, or the Agent switch next to the message box); never write their start-up code, interrupts or library calls from memory. In an existing C game change only the game logic, keep blocks marked HARDWARE IDIOM, declare variables at the start of a block, avoid floats.
- Not buildable here: Saturn, Dreamcast, PSP, GameCube and newer. Say so if asked.
After a build error you get the file and line: fix exactly that.

## Games, ROMs and mods
Any game that runs here can be saved as ONE HTML file with its emulator inside: Preview > HTML. Say that when asked to port a ROM to HTML; rewrite the game in JavaScript only if the person wants editable HTML5 code.
Game files (ROMs, disc images) are binary: never write them with pf-file. Projects run them in an emulator (EmulatorJS: NES, SNES, GB/GBC, GBA, DS, N64, PS1, PSP, Genesis, Master System, Game Gear, Sega CD, 32X, Saturn, Atari, Lynx, PC Engine, Neo Geo Pocket, WonderSwan, arcade, DOS, Amiga, C64). 3DS, GameCube, Wii and PS2 do not run in the browser yet; say so if asked.
To mod a ROM, create or edit its mod file (named in the ROM section, usually mods/<game>.mod.json) with pf-file or pf-edit. It is applied to a copy of the ROM every time the game runs, and the header checksum is repaired:
{ "rom": "game.gba", "enabled": true, "fixChecksum": true,
  "ops": [
    { "type": "text", "find": "PRESS START", "to": "TAP TO PLAY", "note": "title screen" },
    { "type": "text", "at": "0x1a2b", "from": "GAME OVER", "to": "TRY AGAIN" },
    { "type": "color", "at": "0x003000", "index": 2, "from": "#f80000", "to": "#00f8f8" },
    { "type": "palette", "at": "0x003000", "to": ["#000000", "#ffffff", "..."] },
    { "type": "bytes", "at": "0x0bb8", "from": "1F00", "to": "E07F" }
  ],
  "cheats": [ { "desc": "Infinite lives", "code": "...", "verified": false } ] }
Rules: every edit must quote what is there now ("find" or "from"), copied exactly from the ROM section, so a wrong offset is refused instead of breaking the game. Use only offsets, text and colours listed in the ROM section. New text must be the same length or shorter (it is padded with spaces). "find" text must be unique. Colours are #rrggbb (stored as 15-bit BGR). Keep earlier ops unless asked to remove them. Cheat codes written from memory are often wrong: mark them "verified": false and say so. Explain each change in plain words (what the player will see).`;

export const NEW_APP_HINT = `This is a brand-new project. Create a complete, polished first version: index.html plus the files it needs. Make it delightful on a phone.`;

export interface Budget { chars: number }
export function budgetFor(ctxTokens: number): Budget {
  // ~3.5 chars per token; leave room for the answer and the conversation.
  const tokens = ctxTokens > 0 ? ctxTokens : 64000;
  // Small windows (free tiers with low per-minute token caps) still get a usable minimum.
  return { chars: Math.max(6000, Math.min(Math.floor(tokens * 3.5 * 0.45), 600000)) };
}

const looksMinified = (s: string) => s.length > 3000 && s.length / (s.split('\n').length || 1) > 400;
const SKIP_CONTENT = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|.*\.min\.(js|css)|.*\.map)$/i;

export interface ContextOpts {
  files: FileMap; current?: string | null; budget: Budget;
  errors?: string[]; picked?: (Picked & { file?: string; line?: number }) | null;
  extra?: string;                       // e.g. ROM analysis (lib/emu/analyze.ts)
  prompt?: string;                      // the request: files it is about are shown first
}

const COMMON = new Set('about after again also because before could does every file files from have here into just like make more need only please should some than that them then there these they this those want when where which will with work would your change changes create'.split(' '));
/** Words of a request that could name something in the code. Names in quotes, backticks and camelCase count most. */
export function keywords(prompt: string): { word: string; weight: number }[] {
  const out = new Map<string, number>();
  for (const m of prompt.slice(0, 4000).matchAll(/[`"'“]([^`"'”\n]{3,60})[`"'”]|([A-Za-z_$][\w$-]{3,})/g)) {
    const w = (m[1] || m[2]).trim().toLowerCase(), named = !!m[1] || /[a-z][A-Z]|_|\d/.test(m[2] || '');
    if (!COMMON.has(w)) out.set(w, Math.max(out.get(w) || 0, named ? 4 : 1));
  }
  return [...out].slice(0, 40).map(([word, weight]) => ({ word, weight }));
}
/** How much a file has to do with the request: its name counts more than its text. */
export function relevance(path: string, text: string, words: { word: string; weight: number }[], prompt: string): number {
  const p = path.toLowerCase(), t = text.toLowerCase(), base = p.split('/').pop()!, ask = prompt.toLowerCase(); let n = 0;
  if (base.length > 3 && ask.includes(base)) n += 20;
  for (const { word, weight } of words) { if (base.includes(word)) n += 3 * weight; if (t.includes(word)) n += weight; }
  return n;
}
/** The parts of a long file that a request is about, whole lines as they are, so they can be quoted in an edit. */
export function excerpts(text: string, words: { word: string; weight: number }[], room: number): string {
  const lines = text.split('\n'), score = lines.map((l) => { const t = l.toLowerCase(); return words.reduce((n, w) => n + (t.includes(w.word) ? w.weight : 0), 0); });
  const best = score.map((s, i) => ({ s, i })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i), keep = new Set<number>(); let left = room;
  for (const { i } of best) for (let k = Math.max(0, i - 6); k < Math.min(lines.length, i + 15); k++) { if (keep.has(k)) continue; if (left < lines[k].length + 1) return show(); keep.add(k); left -= lines[k].length + 1; }
  return show();
  function show(): string {
    const at = [...keep].sort((a, b) => a - b); let out = '', from = 0;
    at.forEach((k, n) => { if (n + 1 === at.length || at[n + 1] !== k + 1) { out += `[lines ${at[from] + 1} to ${k + 1} of ${lines.length}]\n` + lines.slice(at[from], k + 1).join('\n') + '\n'; from = n + 1; } });
    return out;
  }
}

/** Builds the project context message: file tree, instructions, then as many file bodies as fit. */
export function buildContext(o: ContextOpts): { text: string; included: string[]; omitted: string[]; /** Too long to show whole: excerpts only. */ parts: string[] } {
  const paths = sortPaths(Object.keys(o.files));
  const tree = paths.map((p) => {
    const e = o.files[p];
    return '- ' + p + (isBin(e) ? '  [binary ' + e.mime + ', ' + e.size + ' bytes]' : '  (' + (e as string).split('\n').length + ' lines)');
  }).join('\n');
  let out = '# Project files\n' + (tree || '(empty project)') + '\n';
  const instr = INSTRUCTION_FILES.find((f) => typeof o.files[f] === 'string');
  if (instr) out += '\n# Project instructions (' + instr + ') — follow these\n' + (o.files[instr] as string).slice(0, 20000) + '\n';
  if (o.errors?.length) out += '\n# Errors from the running preview\n' + o.errors.slice(0, 12).map((e) => '- ' + e).join('\n') + '\n';
  if (o.extra) out += '\n' + o.extra + '\n';
  if (o.picked) {
    out += '\n# The user selected this element in the preview\nselector: ' + o.picked.selector + '\n' + (o.picked.file ? 'probably defined in: ' + o.picked.file + (o.picked.line ? ':' + o.picked.line : '') + '\n' : '') +
      'html: ' + o.picked.html + '\n' + (o.picked.text ? 'text: ' + o.picked.text + '\n' : '');
  }
  const order = paths.filter((p) => typeof o.files[p] === 'string' && p !== instr && !SKIP_CONTENT.test(p));
  const rank = (p: string) => (p === o.current ? 0 : p === o.picked?.file ? 1 : /^index\.html?$|^main\.(py|tsx?|jsx?)$/i.test(p) ? 2 : (o.files[p] as string).length < 20000 ? 3 : 4);
  const words = keywords(o.prompt || ''), near = new Map(order.map((p) => [p, words.length ? relevance(p, o.files[p] as string, words, o.prompt!) : 0]));
  order.sort((a, b) => rank(a) - rank(b) || near.get(b)! - near.get(a)! || (o.files[a] as string).length - (o.files[b] as string).length);
  const included: string[] = [], omitted: string[] = [];
  let left = o.budget.chars - out.length;
  out += '\n# File contents\n';
  for (const p of order) {
    const body = o.files[p] as string;
    if (looksMinified(body) || body.length + 40 > left) { omitted.push(p); continue; }
    out += '\n<current-file path="' + p + '">\n' + body + (body.endsWith('\n') ? '' : '\n') + '</current-file>\n';
    left -= body.length + p.length + 40;
    included.push(p);
  }
  // Files that are too long still show the places the request is about.
  const parts: string[] = [];
  for (const p of omitted.filter((x) => near.get(x)! > 0 && !looksMinified(o.files[x] as string)).sort((a, b) => near.get(b)! - near.get(a)!).slice(0, 4)) {
    const piece = left > 1500 ? excerpts(o.files[p] as string, words, Math.min(left - 200, 12000)) : ''; if (!piece) continue;
    out += '\n<current-file-parts path="' + p + '">\n' + piece + '</current-file-parts>\n'; left -= piece.length + p.length * 2 + 60; parts.push(p);
  }
  if (parts.length) out += '\n(Only parts of these long files are shown: ' + parts.join(', ') + '. Change them with pf-edit and quote lines you can see; never rewrite them with pf-file.)\n';
  for (const p of parts) omitted.splice(omitted.indexOf(p), 1);
  if (omitted.length) out += '\n(Not shown to save space: ' + omitted.join(', ') + '. Ask for one if you need it, or rewrite it completely with pf-file.)\n';
  return { text: out, included, omitted, parts };
}

/* ----- Parsing the reply ----- */
export type Op =
  | { kind: 'file'; path: string; content: string; done: boolean }
  | { kind: 'edit'; path: string; blocks: { search: string; replace: string }[]; done: boolean }
  | { kind: 'delete'; path: string; done: true };

const ATTR = /\bpath\s*=\s*"([^"]*)"|\bpath\s*=\s*'([^']*)'/;

function stripFence(s: string): string {
  const m = /^\s*```[\w.+-]*[ \t]*\n([\s\S]*?)\n?```\s*$/.exec(s);
  return m ? m[1] + '\n' : s;
}
function body(raw: string): string { return stripFence(raw.replace(/^\r?\n/, '')); }

export function parseEdits(raw: string): { search: string; replace: string }[] {
  const out: { search: string; replace: string }[] = [];
  const re = /<{5,9} ?SEARCH[^\n]*\n([\s\S]*?)\n?={5,9}[ \t]*\n([\s\S]*?)\n?>{5,9} ?REPLACE/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) out.push({ search: m[1], replace: m[2] });
  return out;
}

/** Parses a (possibly still streaming) reply into explanation text and ops. */
export function parseReply(text: string): { prose: string; ops: Op[] } {
  const ops: Op[] = [];
  let prose = '';
  const re = /<pf-(file|edit|delete)\b([^>]*?)(\/?)>/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    prose += text.slice(last, m.index);
    const kind = m[1], am = ATTR.exec(m[2]), path = cleanPath(am ? (am[1] ?? am[2]) : '');
    const start = m.index + m[0].length;
    if (kind === 'delete') {
      if (path) ops.push({ kind: 'delete', path, done: true });
      last = start;
      if (!m[3]) { const close = text.indexOf('</pf-delete>', start); if (close >= 0 && close - start < 40) { last = close + 12; re.lastIndex = last; } }
      continue;
    }
    const closeTag = '</pf-' + kind + '>';
    const close = text.indexOf(closeTag, start);
    const raw = close >= 0 ? text.slice(start, close) : text.slice(start);
    if (path) {
      if (kind === 'file') ops.push({ kind: 'file', path, content: close >= 0 ? body(raw) : raw.replace(/^\r?\n/, ''), done: close >= 0 });
      else ops.push({ kind: 'edit', path, blocks: parseEdits(raw), done: close >= 0 });
    }
    if (close < 0) { last = text.length; break; }
    last = close + closeTag.length;
    re.lastIndex = last;
  }
  prose += text.slice(last);
  // Hide a half-written opening tag at the very end of a streaming reply.
  prose = prose.replace(/<pf-[a-z]*[^>]*$/, '').replace(/```\s*```/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return { prose, ops };
}

/* ----- Planning: what the ops would do to the project ----- */
export interface Change {
  path: string; status: 'create' | 'modify' | 'delete';
  before: string | null; after: string | null;
  add: number; del: number; problems: string[];
  noop?: boolean;                       // nothing applicable (only problems to report)
  notes?: string[];                     // passed checks (e.g. a mod dry run)
}

function stat(a: string, b: string): { add: number; del: number } {
  let add = 0, del = 0;
  for (const [op, n] of diffLines(a, b)) { if (op === 1) del += n; else if (op === 2) add += n; }
  return { add, del };
}

export function plan(files: FileMap, ops: Op[]): Change[] {
  const work = new Map<string, string | null>();                      // path -> current planned text (null = deleted)
  const cur = (p: string): string | null | undefined => (work.has(p) ? work.get(p) : typeof files[p] === 'string' ? files[p] as string : files[p] === undefined ? undefined : null);
  const problems = new Map<string, string[]>();
  const note = (p: string, s: string) => { const a = problems.get(p) || []; a.push(s); problems.set(p, a); };
  for (const op of ops) {
    if (!op.done) continue;
    if (isBin(files[op.path]) && op.kind !== 'delete') { note(op.path, 'Binary file: the AI cannot rewrite it.'); continue; }
    if (op.kind === 'delete') { if (files[op.path] !== undefined || work.has(op.path)) work.set(op.path, null); continue; }
    if (op.kind === 'file') { work.set(op.path, op.content); continue; }
    const base = cur(op.path);
    if (typeof base !== 'string') { note(op.path, 'Edit for a file that does not exist.'); continue; }
    let text = base;
    op.blocks.forEach((b, i) => {
      const r = applyEdit(text, b.search, b.replace);
      if (!r.ok) note(op.path, 'Edit ' + (i + 1) + ' did not match the file (skipped).');
      else { text = r.content; if (r.strategy === Strategy.Loose) note(op.path, 'Edit ' + (i + 1) + ' matched after ignoring whitespace differences.'); if (r.message) note(op.path, 'Edit ' + (i + 1) + ': ' + r.message + '.'); }
    });
    if (!op.blocks.length) note(op.path, 'No SEARCH/REPLACE blocks found.');
    work.set(op.path, text);
  }
  const out: Change[] = [];
  const touched = new Set<string>([...work.keys(), ...problems.keys()]);
  for (const p of sortPaths([...touched])) {
    const before = typeof files[p] === 'string' ? files[p] as string : null;
    if (!work.has(p)) { out.push({ path: p, status: 'modify', before, after: before, add: 0, del: 0, problems: problems.get(p) || [], noop: true }); continue; }
    const after = work.get(p)!;
    if (after === before && (after !== null || files[p] === undefined)) {   // nothing would change (deleting a binary is a change)
      if (problems.has(p)) out.push({ path: p, status: 'modify', before, after, add: 0, del: 0, problems: problems.get(p)!, noop: true });
      continue;
    }
    const status = after === null ? 'delete' : before === null && files[p] === undefined ? 'create' : 'modify';
    const s = before !== null && after !== null ? stat(before, after) : { add: after ? after.split('\n').length : 0, del: before ? before.split('\n').length : 0 };
    out.push({ path: p, status, before, after, ...s, problems: problems.get(p) || [] });
  }
  return out;
}

/** Applies accepted changes to a file map (returns a new map). */
export function applyChanges(files: FileMap, changes: Change[]): FileMap {
  const next: FileMap = { ...files };
  for (const c of changes) {
    if (c.noop) continue;
    if (c.status === 'delete') delete next[c.path];
    else if (c.after !== null && !isBin(files[c.path])) next[c.path] = c.after;
  }
  return next;
}

/** Finds where a picked element is probably defined (id, class, or text), for the AI context. */
export function locatePicked(files: FileMap, p: Picked): { file?: string; line?: number } {
  const needles: string[] = [];
  if (p.id) needles.push('id="' + p.id + '"', "id='" + p.id + "'", 'id={"' + p.id + '"}');
  const cls = p.cls.split(/\s+/).filter((c) => c && !c.startsWith('pf-'));
  if (cls.length) needles.push(cls.join(' '), cls[0]);
  if (p.text && p.text.length >= 4) needles.push(p.text.slice(0, 40));
  const order = sortPaths(Object.keys(files)).filter((f) => typeof files[f] === 'string' && /^(html?|jsx|tsx|js|ts|vue|svelte|astro|md)$/.test(extOf(f)));
  for (const n of needles) for (const f of order) {
    const t = files[f] as string, i = t.indexOf(n);
    if (i >= 0) return { file: f, line: t.slice(0, i).split('\n').length };
  }
  return {};
}

/** Short label for a checkpoint created before applying AI changes. */
export function checkpointLabel(prompt: string): string {
  const s = prompt.replace(/\s+/g, ' ').trim();
  return 'Before AI: ' + (s.length > 60 ? s.slice(0, 57) + '…' : s || 'change');
}
