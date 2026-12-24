// The ROM tools an AI agent calls. Each answer gives file offsets and console addresses, and names a useful next call.
import { lastBuild } from '../agent/tools-project';
import type { Tool, ToolContext, ToolResult } from '../agent/types';
import type { Machine } from '../pocketcore/runtime';
import type { CoreSystem } from '../pocketcore/systems';
import { modPathFor, offset as parseOffset, overlapping, parseMod, withAdditions, type ModOp } from '../emu/mods';
import { header, scanStrings, type SysId } from '../wasm/romlab';
import { cheatToOps, decodeCheat, encodeGameGenie } from './cheats';
import { disassemble, listing, type DisCpu } from './disasm/index';
import { findGraphics, formatFor, tileBytes, tileSheet, TILE_FORMATS, type TileFormat } from './gfx';
import { romMap, showAddress, systemOf } from './map';
import { freezeTest, parseScript, play, RamSearch, watch, type Filter, type Size } from './ramsearch';
import { decodeText, diffRoms, findBytes, findPointers, freeSpace, relativeSearch, where } from './search';

type Args = Record<string, unknown>;
const str = (a: Args, k: string) => (a[k] === undefined || a[k] === null ? '' : String(a[k]).trim());
const int = (a: Args, k: string, d: number) => { const v = Number(a[k]); return a[k] === undefined || a[k] === '' || !Number.isFinite(v) ? d : Math.trunc(v); };
const hex = (v: number, n = 2) => v.toString(16).toUpperCase().padStart(n, '0');
const hexs = (b: Uint8Array, max = 24) => Array.from(b.subarray(0, max), (x) => hex(x)).join(' ') + (b.length > max ? ' …' : '');
const wrap = (f: (a: Args, c: ToolContext) => Promise<ToolResult>) => async (a: Args, c: ToolContext): Promise<ToolResult> => { try { return { ok: true, ...(await f(a, c)) }; } catch (e) { return { ok: false, text: 'Failed: ' + (e as Error).message }; } };

async function open(a: Args, ctx: ToolContext, key = 'rom'): Promise<{ path: string; rom: Uint8Array; sys: CoreSystem }> {
  const games = ctx.list().filter((p) => !p.startsWith('exports/') && systemOf(new Uint8Array(0), p)), built = lastBuild(ctx);
  // Without a path: the only game here, else the ROM that project.build made last.
  let path = str(a, key), rom = path ? await ctx.readBytes(path) : null;
  if (!rom && key === 'rom' && built && (!path ? games.length !== 1 : path === built.file)) { path = built.file; rom = built.rom; }
  else if (!path && key === 'rom' && games.length === 1) { path = games[0]; rom = await ctx.readBytes(path); }
  if (!rom) throw new Error((path ? 'no file ' + path : '"' + key + '" is required') + (games.length ? '; games here: ' + games.slice(0, 10).join(', ') : ''));
  const sys = systemOf(rom, path);
  if (!sys) throw new Error('these tools do not know the system of ' + path);
  return { path, rom, sys };
}
/** "0x1A3" is a file offset; "$C1A3", "03:$41A3" and "$C0:1234" are console addresses. */
function place(sys: CoreSystem, rom: Uint8Array, text: string): number {
  const m = /^(?:([0-9a-f]{1,3}):)?\$([0-9a-f]{1,8})(?::([0-9a-f]{4}))?$/i.exec(text), out = m ? romMap(sys.id, rom).toFile(m[3] ? parseInt(m[2] + m[3], 16) : parseInt(m[2], 16), m[1] ? parseInt(m[1], 16) : undefined) : parseOffset(text);
  if (out === null) throw new Error(text + ' is not in the ROM (it may be RAM or hardware)');
  if (out >= rom.length) throw new Error(text + ' is past the end of the ROM (0x' + rom.length.toString(16) + ' bytes)');
  return out;
}
const number = (t: string) => { const m = /^(?:\$|0x)([0-9a-f]+)$/i.exec(t); const v = m ? parseInt(m[1], 16) : Number(t); if (!t || !Number.isFinite(v)) throw new Error('"' + t + '" is not a number'); return v; };

/** The cartridge header: its text (the internal name) is never shown by the game. */
function inHeader(sys: CoreSystem, rom: Uint8Array, at: number): boolean {
  const base = romMap(sys.id, rom).header, o = at - base;
  if (at < base) return true;
  if (sys.id === 'gb' || (sys.id as string) === 'gbc') return o >= 0x100 && o < 0x150;
  if (sys.id === 'gba') return o >= 0xa0 && o < 0xc0;
  if (sys.id === 'segaMD') return o >= 0x100 && o < 0x200;
  if (sys.id === 'snes') return (o >= 0x7fb0 && o < 0x7fe0) || (o >= 0xffb0 && o < 0xffe0);
  if (sys.id === 'segaMS' || sys.id === 'segaGG') return o >= 0x7ff0 && o < 0x8000;
  return false;
}
interface Session { machine: Machine; sys: CoreSystem; search: RamSearch }
/** One running game per project (its context object is what stays alive between calls) and file. */
const sessions = new WeakMap<ToolContext, Map<string, Session>>();
const ROM = 'string? — path of the game file (default: the only game here, or the last build)';
const AT = 'string — file offset "0x1A3" or console address "$C1A3" (banked: "03:$41A3")';

export const romTools: Tool[] = [
  { name: 'rom.info', summary: 'What a game file is: system, header, memory layout, first text. Start here.', args: { rom: ROM }, run: wrap(async (a, c) => {
    const { rom, sys } = await open(a, c), m = romMap(sys.id, rom), head = header(sys.id as SysId, rom).filter(([, v]) => v).map(([k, v]) => k + ' ' + v).join(', ');
    const text = scanStrings(rom, 5, 400).slice(0, 12).map(([o, n]) => where(sys.id, rom, o) + '  "' + String.fromCharCode(...rom.subarray(o, o + Math.min(n, 40))) + '"');
    return { text: [sys.name + ', ' + rom.length + ' bytes, CPU ' + sys.cpu, 'Header: ' + head, 'Layout: ' + m.layout + (m.header ? '; ' + m.header + '-byte file header' : ''), text.length ? 'Readable text:\n' + text.join('\n') : 'No plain ASCII text; try rom.find_text with a word you see on screen.', 'Next: rom.tiles for graphics, ram.search to find lives or position, rom.disassemble for code.'].join('\n') };
  }) },
  { name: 'rom.find_text', summary: 'Finds a word in the ROM even when the game uses its own letter codes, and gives its character table.', args: { rom: ROM, text: 'string — a word with 3+ different letters, as seen on screen', max: 'number? — most results (20)' }, run: wrap(async (a, c) => {
    const { rom, sys } = await open(a, c), all = relativeSearch(rom, str(a, 'text'), int(a, 'max', 20)), hits = [...all.filter((h) => !inHeader(sys, rom, h.offset)), ...all.filter((h) => inHeader(sys, rom, h.offset))], n = str(a, 'text').length;
    if (!hits.length) return { ok: false, text: 'Not found, with plain or shifted letters. The text may be compressed or drawn as pictures: try the other letter case, another word, or rom.tiles.' };
    return { text: hits.map((h) => where(sys.id, rom, h.offset) + '  ' + (h.ascii ? 'ASCII' : [h.upper !== undefined ? 'A=' + hex(h.upper) : '', h.lower !== undefined ? 'a=' + hex(h.lower) : ''].filter(Boolean).join(' ') + (h.step === 2 ? ', 2 bytes per letter' : '')) + '  "' + decodeText(rom, h.offset, n + 16, h.table, h.step) + '"' + (inHeader(sys, rom, h.offset) ? '  (cartridge header: the internal name, not shown on screen)' : '')).join('\n') + '\nNext: rom.make_mod_op with the offset and new text or bytes; rom.find_pointers to move it.' };
  }) },
  { name: 'rom.find_bytes', summary: 'Finds a byte pattern; ?? matches any byte.', args: { rom: ROM, pattern: 'string — hex pairs, e.g. "A9 ?? 8D 00 20"', max: 'number? — most results (40)' }, run: wrap(async (a, c) => {
    const { rom, sys } = await open(a, c), hits = findBytes(rom, str(a, 'pattern'), int(a, 'max', 40));
    return { text: hits.length ? hits.map((o) => where(sys.id, rom, o) + '  ' + hexs(rom.subarray(o, o + 16))).join('\n') + '\nNext: rom.disassemble at a hit.' : 'No match. Use more ?? wildcards or a shorter pattern.' };
  }) },
  { name: 'rom.find_pointers', summary: 'Finds places that hold the address of some data, needed before moving it.', args: { rom: ROM, at: AT }, run: wrap(async (a, c) => {
    const { rom, sys } = await open(a, c), o = place(sys, rom, str(a, 'at')), hits = findPointers(rom, sys.id, o);
    return { text: hits.length ? 'Possible pointers to ' + where(sys.id, rom, o) + ':\n' + hits.map((h) => where(sys.id, rom, h.offset) + '  ' + h.format).join('\n') + '\nShort pointers can match by chance: check each with rom.disassemble.' : 'No pointer to ' + where(sys.id, rom, o) + '. The game may point to the start of a table before it, or build the address in code.' };
  }) },
  { name: 'rom.free_space', summary: 'Long runs of 00 or FF where new data or code could go.', args: { rom: ROM, min: 'number? — shortest run in bytes (64)' }, run: wrap(async (a, c) => {
    const { rom, sys } = await open(a, c), runs = freeSpace(rom, int(a, 'min', 64), 20);
    return { text: runs.length ? runs.map((r) => where(sys.id, rom, r.offset) + '  ' + r.length + ' bytes of ' + hex(r.fill)).join('\n') + '\nProbably unused, not certain: leave the first 16 bytes and test the game after using it.' : 'No long empty runs.' };
  }) },
  { name: 'rom.disassemble', summary: 'Shows machine code as instructions, from an offset or console address.', args: { rom: ROM, at: AT, count: 'number? — instructions (32)', mode: 'string? — GBA: arm or thumb; SNES: m16, x16 or m16x16 for wide registers' }, run: wrap(async (a, c) => {
    const { rom, sys } = await open(a, c), o = place(sys, rom, str(a, 'at')), mode = str(a, 'mode').toLowerCase(), p = romMap(sys.id, rom).toCpu(o);
    if (!p) throw new Error('that is the file header, not code');
    const cpu: DisCpu = sys.cpu === 'arm' ? (mode === 'arm' || (!mode && o < 0x200) ? 'arm' : 'thumb') : sys.cpu, code = disassemble(cpu, rom.subarray(o, o + 1200), p.address, Math.min(200, int(a, 'count', 32)), { m8: !/m16/.test(mode), x8: !/x16/.test(mode) }), odd = code.filter((i) => !i.valid).length;
    return { text: where(sys.id, rom, o) + ' (' + cpu + ')\n' + listing(code, p.address > 0xffffff ? 8 : p.address > 0xffff ? 6 : 4) + (odd > code.length / 8 ? '\n' + odd + ' lines are not instructions: this may be data' + (sys.cpu === 'arm' ? ', or try mode ' + (cpu === 'arm' ? 'thumb' : 'arm') : '') + '.' : '') + '\nNext: rom.make_mod_op to change bytes here.' };
  }) },
  { name: 'rom.tiles', summary: 'Shows 8x8 graphics tiles as a picture. Without "at" it finds likely graphics first.', args: { rom: ROM, at: AT.replace('string', 'string?'), count: 'number? — tiles (256)', format: 'string? — ' + TILE_FORMATS.join(', ') }, run: wrap(async (a, c) => {
    const { rom, sys } = await open(a, c), f = (str(a, 'format') || formatFor(sys.id)) as TileFormat;
    if (!TILE_FORMATS.includes(f)) throw new Error('format must be one of ' + TILE_FORMATS.join(', '));
    const found = str(a, 'at') ? [] : findGraphics(rom, f, { from: romMap(sys.id, rom).header, max: 8 });
    if (!str(a, 'at') && !found.length) return { ok: false, text: 'Nothing looks like ' + f + ' tiles; the graphics may be compressed. Try another format, or "at".' };
    const o = found.length ? found[0].offset : place(sys, rom, str(a, 'at')), s = tileSheet(rom, o, Math.min(1024, int(a, 'count', 256)), f);
    return { images: [await c.png(s.data, s.w, s.h, 3)], text: s.tiles + ' ' + f + ' tiles from ' + where(sys.id, rom, o) + ', 16 per row, ' + tileBytes(f) + ' bytes each (row n starts at 0x' + o.toString(16) + ' + n*0x' + (tileBytes(f) * 16).toString(16) + ').' + (found.length > 1 ? '\nOther likely places: ' + found.slice(1).map((g) => '0x' + g.offset.toString(16) + ' (' + g.tiles + ' tiles)').join(', ') : '') };
  }) },
  { name: 'rom.diff', summary: 'Compares two versions of a game and lists changed ranges.', args: { rom: ROM, other: 'string — path of the second file' }, run: wrap(async (a, c) => {
    const { rom, sys } = await open(a, c), two = await open(a, c, 'other'), d = diffRoms(rom, two.rom);
    return { text: d.ranges.length || d.lengths[0] !== d.lengths[1] ? d.bytes + ' bytes differ in ' + d.ranges.length + ' ranges; sizes ' + d.lengths.join(' and ') + '\n' + d.ranges.slice(0, 40).map((r) => where(sys.id, rom, r.offset) + '  ' + hexs(r.from, 12) + ' → ' + hexs(r.to, 12)).join('\n') : 'The files are identical.' };
  }) },
  { name: 'rom.cheat', summary: 'Explains a Game Genie or address:value code; ROM codes come back as mod edits.', args: { rom: ROM, code: 'string — e.g. SXIOPO or 0075:09' }, run: wrap(async (a, c) => {
    const { rom, sys } = await open(a, c), k = decodeCheat(sys.id, str(a, 'code')), line = k.format + ': writes ' + hex(k.value, k.size * 2) + ' to ' + (k.kind === 'rom' ? 'ROM' : 'RAM') + ' $' + hex(k.address, 4) + (k.compare !== undefined ? ' where it holds ' + hex(k.compare) : '');
    if (k.kind === 'ram') return { text: line + '\nThis holds a RAM value, so it stays a cheat. Check it with ram.search step freeze.' };
    let gg = ''; try { gg = '\nGame Genie: ' + encodeGameGenie(sys.id, k.address, k.value, k.compare); } catch { /* no such format here */ }
    return { text: line + gg + '\nAs mod edits:\n' + cheatToOps(sys.id, rom, k).map((o) => JSON.stringify(o)).join('\n') + '\nNext: rom.make_mod_op with one of these places.' };
  }) },
  { name: 'ram.search', summary: 'Plays the game and narrows down which RAM address holds a value (lives, position, health). Steps: start, filter, list, watch, freeze.', args: {
    rom: ROM, step: 'string — start | filter | list | watch | freeze', script: 'json? — buttons to play first: the same steps as game.play, or short: "right:30, 10, a:5" (button:frames, a bare number waits)', op: 'string? — filter: eq ne gt lt changed unchanged increased decreased changed_by',
    value: 'number? — for eq, ne, gt, lt, changed_by and freeze', size: 'number? — bytes per value: 1, 2 or 4 (start; default 1)', address: 'string? — for watch and freeze, e.g. "$0075"' }, run: wrap(async (a, c) => {
    const step = str(a, 'step') || 'list', all = sessions.get(c) || new Map<string, Session>(), steps = parseScript(a.script), { path, rom } = await open(a, c); sessions.set(c, all);
    const size = ([1, 2, 4].includes(int(a, 'size', 0)) ? int(a, 'size', 1) : all.get(path)?.search.size || 1) as Size, show = (v: number) => '$' + hex(v, v > 0xffff ? 6 : 4);
    if (step === 'start') {
      const { machine, system } = await c.machine(rom, path);
      play(machine, steps.length ? steps : [{ buttons: [], frames: 60 }]);
      const search = new RamSearch(machine, system, size); all.set(path, { machine, sys: system, search });
      return { text: 'Running, frame ' + machine.frames + '. ' + search.count + ' candidates in ' + search.regions.map((r) => show(r.start) + '-' + show(r.start + r.size - 1)).join(', ') + '.\nNext: step filter with a script that changes the value, e.g. {"script":"right:10","op":"increased"}.' };
    }
    const s = all.get(path); if (!s) throw new Error('nothing is running for ' + path + '; call step start first');
    const list = () => { const n = s.search.count, l = s.search.list(20); return n + ' candidate' + (n === 1 ? '' : 's') + (n ? ':\n' + l.map((h) => show(h.address) + ' = ' + h.value + ' (0x' + hex(h.value) + '), was ' + h.previous).join('\n') + (n > 20 ? '\n…' : '') : '. The last filter ruled out everything: start again.'); };
    if (step === 'filter') {
      const op = str(a, 'op'); if (!/^(eq|ne|gt|lt|changed|unchanged|increased|decreased|changed_by)$/.test(op)) throw new Error('op must be eq, ne, gt, lt, changed, unchanged, increased, decreased or changed_by');
      const needs = /^(eq|ne|gt|lt|changed_by)$/.test(op); if (needs && a.value === undefined) throw new Error(op + ' needs "value"');
      play(s.machine, steps); s.search.filter((needs ? { op, value: number(str(a, 'value')) } : { op }) as Filter);
      return { text: list() + '\nNext: ' + (s.search.count > 8 ? 'filter again; "unchanged" after waiting removes timers.' : 'step freeze on an address to prove what it does.') };
    }
    if (step === 'watch') { const at = number(str(a, 'address')), w = watch(s.machine, s.sys, [at], size, steps.length ? steps : [{ buttons: [], frames: 60 }], 1), v = w.series[0], every = Math.max(1, Math.ceil(v.length / 40)); return { text: show(at) + ' over ' + w.frames + ' frames' + (every > 1 ? ' (every ' + every + ')' : '') + ': ' + v.filter((_, i) => i % every === 0).join(' ') }; }
    if (step === 'freeze') {
      const at = number(str(a, 'address')); if (a.value === undefined) throw new Error('freeze needs "value"');
      const r = freezeTest(s.machine, s.sys, at, size, number(str(a, 'value')), steps.length ? steps : [{ buttons: [], frames: 60 }]);
      return { images: [await c.png(r.normalPicture, r.w, r.h), await c.png(r.heldPicture, r.w, r.h)], text: show(at) + ' was ' + r.before + '. After the script it is ' + r.normal + ' normally and ' + r.held + ' when held; ' + r.pixels + ' of ' + r.total + ' pixels differ (first picture normal, second held). ' + (r.pixels ? 'It affects what is shown.' : 'Nothing visible changed: probably a copy or unrelated value.') + '\nThe game is back where it was. To keep it: a cheat ' + hex(at, 4) + ':' + hex(number(str(a, 'value')) & 255) + '.' };
    }
    if (step === 'list') return { text: list() };
    throw new Error('step must be start, filter, list, watch or freeze');
  }) },
  { name: 'rom.make_mod_op', summary: 'Adds one safe edit (bytes or text) to the game\'s mod file, quoting the bytes that are there now.', args: { rom: ROM, at: AT, to: 'string? — new bytes as hex, e.g. "EA EA"', text: 'string? — new ASCII text instead of bytes', length: 'number? — with text: how many characters it replaces', note: 'string? — why' }, writes: true, run: wrap(async (a, c) => {
    const { path, rom, sys } = await open(a, c); if (!c.list().includes(path)) throw new Error('this ROM is built from source: change the code instead of patching it');
    const o = place(sys, rom, str(a, 'at')), note = str(a, 'note') || undefined; let op: ModOp;
    if (a.text !== undefined) { const t = String(a.text), n = int(a, 'length', t.length); op = { type: 'text', at: '0x' + o.toString(16), from: String.fromCharCode(...rom.subarray(o, o + n)), to: t, note }; if (/[^\x20-\x7e]/.test(op.from || '')) throw new Error('the bytes there are not ASCII; use "to" with hex from the table rom.find_text gives'); if (t.length > n) throw new Error('the new text is longer than the space (' + n + ')'); }
    else { const h = str(a, 'to').replace(/[\s,]/g, ''); if (!/^([0-9a-f]{2})+$/i.test(h)) throw new Error('"to" must be hex pairs'); if (o + h.length / 2 > rom.length) throw new Error('past the end of the ROM'); op = { type: 'bytes', at: '0x' + o.toString(16), from: Array.from(rom.subarray(o, o + h.length / 2), (x) => hex(x)).join(''), to: h.toUpperCase(), note }; }
    const file = modPathFor(path), before = c.readText(file), old = overlapping(rom, (before && parseMod(before).mod?.ops) || [], op); await c.write(file, withAdditions(before, path, [op], [], rom));
    return { changed: [file], text: (old.length ? 'Replaced ' + old.length + ' earlier edit' + (old.length > 1 ? 's' : '') + ' of the same bytes: ' + old.map((x) => JSON.stringify(x)).join(', ').slice(0, 300) + '\n' : '') + 'Added to ' + file + ': ' + JSON.stringify(op) + ' at ' + where(sys.id, rom, o) + '.\nNext: run the game and check the change.' };
  }) }
];
