// Art and music tools for the in-app AI: find a sprite, get it in the format a console needs, convert a picture, add a song.
import type { Tool, ToolContext, ToolResult } from '../agent/types';
import { ART, art, searchArt, type Art } from './sprites';
import { FLIP_BITS, ident, packTile, paletteEntry, quantize, sheet, spriteToBytes, spriteToGba4bpp, spriteToPocket, spriteToTiles, type ColorDepth, type Console } from './convert';
import { C_CONSOLES, pictureToC, spriteToC, type CConsole } from './c-art';
import { SONGS, findSong, toNesAsm, toPocketC, toWebAudio } from './music';
import { TUNE_FILE, parseTune, steps } from '../tune/model';
import { consoleSource, jsName, toPlayerJs } from '../tune/export';

const words = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : String(v ?? '').split(/[\s,]+/)).filter(Boolean);
const line = (a: Art) => `${a.name} ${a.w}x${a.h}${a.frames.length > 1 ? ' ' + a.frames.length + ' frames' : ''}${a.tile ? ' seamless' : ''}`;
const no = (text: string): ToolResult => ({ ok: false, text });
const clip = (s: string) => (s.length > 9000 ? s.slice(0, 9000) + '\n… cut here. Pass "path" to write all of it to a file.' : s);
const bytes = (n: string, d: ArrayLike<number>) => `${n}:\n` + (Array.from({ length: Math.ceil(d.length / 16) }, (_, i) => '  dc.b ' + Array.from({ length: Math.min(16, d.length - i * 16) }, (_v, j) => '$' + d[i * 16 + j].toString(16).toUpperCase().padStart(2, '0')).join(',')).join('\n'));
async function deliver(ctx: ToolContext, path: unknown, body: string | Uint8Array, note: string): Promise<ToolResult> {
  if (typeof path === 'string' && path) { await ctx.write(path, body); return { ok: true, text: `Wrote ${path}. ${note}`, changed: [path] }; }
  return { ok: true, text: note + '\n' + clip(typeof body === 'string' ? body : '(binary: pass "path" to write it)') };
}
const FORMATS = 'pocket, gba, nes, gb, gbc, sms, gg, genesis, snes, pce, ps1, n64, png, html';
/** C or assembly? What was asked for, else what the file name or the project says. */
const wantsC = (args: Record<string, unknown>, ctx: ToolContext): boolean => { const l = String(args.lang || '').toLowerCase(), p = String(args.path || ''); return l ? l === 'c' : /\.[ch]$/i.test(p) ? true : /\.(asm|s|inc)$/i.test(p) ? false : ctx.list().some((f) => /(^|\/)main\.c$/.test(f)); };
export function spriteText(list: Art[], format: string): { text: string; note: string } | null {
  if (format === 'pocket') return { text: list.map(spriteToPocket).join('\n'), note: 'C for pocket.h. Draw frame f with pk_sprite(x, y, NAME[f], NAME_h);' };
  if (format === 'gba') return { text: list.map(spriteToGba4bpp).join('\n'), note: 'GBA 4-bit tiles and palettes. Copy NAME_tiles to 0x06010000 and NAME_pal to 0x05000200 for hardware sprites (tile modes only).' };
  if (['nes', 'gb', 'gbc', 'sms', 'gg'].includes(format)) return { text: list.map((a) => spriteToTiles(a, format as 'nes').asm).join('\n'), note: 'Tiles for our assembler (.row), then the palette. On the NES put the tiles in .segment chr and the palette in code.' };
  if (format === 'genesis' || format === 'snes') return { text: list.map((a) => { const p = spriteToBytes(a, format); return bytes(ident(a.name) + '_tiles', p.tiles) + `\n${ident(a.name)}_palette:\n  dc.w ` + p.palette.map((c) => '$' + c.toString(16).toUpperCase().padStart(4, '0')).join(','); }).join('\n'), note: format + ' 4-bit tile bytes and palette words.' };
  return null;
}
async function spriteHtml(list: Art[], ctx: ToolContext): Promise<string> {
  const s = sheet(list), url = await ctx.png(s.data, s.w, s.h, 1);
  return `// PocketStudio sprites (CC0). drawSprite(ctx, 'hero', x, y, frame, scale, flip)
const SHEET=new Image();SHEET.src=${JSON.stringify(url)};
const FRAMES=${JSON.stringify(s.frames)};
function drawSprite(g,name,x,y,frame=0,scale=1,flip=false){const f=FRAMES[name];if(!f||!SHEET.complete)return;g.save();g.imageSmoothingEnabled=false;g.translate(Math.round(x)+(flip?f.w*scale:0),Math.round(y));g.scale(flip?-scale:scale,scale);g.drawImage(SHEET,f.x+(Math.floor(frame)%f.count)*f.w,f.y,f.w,f.h,0,0,f.w,f.h);g.restore()}
`;
}

export const assetTools: Tool[] = [
  {
    name: 'assets.search', summary: `Finds ready-made original sprites, tiles, UI and effects (${ART.length} in the library, CC0). Use it before drawing anything by hand.`,
    args: { query: 'string — words such as "enemy walk", "water tile" or "ui bar"', limit: 'number? — how many to return, 24 by default' },
    async run(args, ctx) {
      const list = searchArt(String(args.query ?? ''), Math.max(1, Math.min(80, Number(args.limit) || 24)));
      if (!list.length) return no('Nothing matches. Try one of: ' + [...new Set(ART.flatMap((a) => a.tags))].slice(0, 60).join(', '));
      const s = sheet(list, 192);
      return { ok: true, text: list.map(line).join('\n') + '\nGet them with assets.get (names, format).', images: [await ctx.png(s.data, s.w, s.h, 3)] };
    }
  },
  {
    name: 'assets.get', summary: 'Returns sprites in the format a console or an HTML game needs, and can write them to a project file.', writes: true,
    args: { names: 'string — one or more sprite names from assets.search, separated by commas', format: 'string — ' + FORMATS, path: 'string? — project file to write, e.g. art.h, art.asm, art.js or sheet.png', lang: 'string? — c (C games) or asm (our assembler); normally clear from path or the project' },
    async run(args, ctx) {
      const names = words(args.names), missing = names.filter((n) => !art(n)), list = names.map(art).filter((a): a is Art => !!a), format = String(args.format || 'pocket').toLowerCase();
      if (!list.length || missing.length) return no('Unknown sprite: ' + (missing.join(', ') || '(none given)') + '. Close matches: ' + (searchArt(missing.join(' '), 8).map((a) => a.name).join(', ') || 'use assets.search'));
      if (format === 'png') {
        const s = sheet(list), url = await ctx.png(s.data, s.w, s.h, 1), map = JSON.stringify(s.frames);
        if (typeof args.path !== 'string' || !args.path) return { ok: true, text: 'Frame map: ' + map, images: [url] };
        await ctx.write(args.path, Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0)));
        return { ok: true, text: `Wrote ${args.path}. Frame map (frames sit side by side): ${map}`, changed: [args.path], images: [url] };
      }
      if (format === 'html') return deliver(ctx, args.path, await spriteHtml(list, ctx), 'JavaScript with the sheet inside it: no files to load. Call drawSprite(ctx, name, x, y, frame, scale, flip).');
      if ((C_CONSOLES as string[]).includes(format) && (/^(pce|ps1|n64)$/.test(format) || wantsC(args, ctx))) return deliver(ctx, args.path, list.map((a) => spriteToC(a, format as CConsole)).join('\n'), 'C arrays; the comment under each sprite shows how to load and draw it. Include the file once. ' + list.map(line).join('; '));
      const t = spriteText(list, format);
      return t ? deliver(ctx, args.path, t.text, t.note + ' ' + list.map(line).join('; ')) : no('Unknown format "' + format + '". Use one of: ' + FORMATS);
    }
  },
  {
    name: 'assets.convert_image', summary: 'Turns a picture into console-ready 8x8 tiles, a palette and a tile map, with repeated and mirrored tiles removed.', writes: true,
    args: { image: 'string — path of a picture in the project (png, jpg, gif, webp)', size: 'string? — shrink to at most WxH first, e.g. 64x64', system: 'string — nes, gb, gbc, sms, gg, gba, genesis, snes or pce', colors: 'number? — colour limit; the console\'s own limit by default', dither: 'boolean? — smoother gradients, more tiles', path: 'string? — project file to write: .h for C games, .asm for the assembler', lang: 'string? — c or asm; normally clear from path or the project' },
    async run(args, ctx) {
      const decode = (ctx as ToolContext & { image?: (path: string, max?: [number, number]) => Promise<{ w: number; h: number; data: ArrayLike<number> }> }).image, limit = /^(\d+)x(\d+)$/.exec(String(args.size || ''));
      if (typeof args.image === 'string' && !decode) return no('Pictures cannot be decoded here. Pass image as {w, h, data}.');
      const im = (typeof args.image === 'string' ? await decode!(args.image, limit ? [+limit[1], +limit[2]] : undefined) : args.image) as { w?: number; h?: number; data?: ArrayLike<number> } | undefined, asked = String(args.system || 'gba').toLowerCase(), pce = asked === 'pce', sys = (pce ? 'snes' : asked) as Console;
      const spec: Record<Console, [number, ColorDepth]> = { nes: [4, 'nes'], gb: [4, '15bit'], gbc: [4, '15bit'], sms: [16, '6bit'], gg: [16, '12bit'], gba: [16, '15bit'], genesis: [16, '9bit'], snes: [16, '15bit'] };
      if (!im?.data || !im.w || !im.h || im.data.length < im.w * im.h * 4) return no('Pass image as {w, h, data} with w*h*4 RGBA values.');
      if (!spec[sys]) return no('Unknown system. Use nes, gb, gbc, sms, gg, gba, genesis, snes or pce.');
      if (im.w * im.h > 512 * 512) return no('Too large: scale the picture to at most 512x512 first.');
      const [max, depth] = spec[sys], q = quantize(im.data, im.w, im.h, Math.max(2, Math.min(max, Number(args.colors) || max)), args.dither === true || args.dither === 'true', pce ? '9bit' : depth, !pce && FLIP_BITS[sys][0] > 0);
      const [fx, fy] = FLIP_BITS[sys], [db, dw] = sys === 'genesis' ? ['dc.b', 'dc.w'] : ['.byte', '.word'], narrow = sys === 'nes' || sys === 'sms', flat = q.tiles.flatMap((t) => packTile(t, sys)), pal = q.palette.map((c) => paletteEntry(c, sys));
      const cell = (m: (typeof q.map)[0]) => m.tile | (m.flipX ? fx : 0) | (m.flipY ? fy : 0), row = (a: string[]) => Array.from({ length: Math.ceil(a.length / 16) }, (_, i) => a.slice(i * 16, i * 16 + 16).join(','));
      const hex = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, '0');
      const body = pce || (sys !== 'gba' && wantsC(args, ctx)) ? pictureToC(q.tiles, q.palette, q.map.map(cell), q.tilesWide, pce ? 'pce' : sys) : sys === 'gba'
        ? `static const unsigned char image_tiles[${flat.length}] __attribute__((aligned(4))) = {\n${row(flat.map(String)).join(',\n')} };\nstatic const unsigned short image_pal[${pal.length}] = { ${pal.map((p) => '0x' + hex(p, 4)).join(', ')} };\nstatic const unsigned short image_map[${q.map.length}] = {\n${row(q.map.map((m) => '0x' + hex(cell(m), 4))).join(',\n')} };\n`
        : `image_tiles:\n${row(flat.map((b) => '$' + hex(b, 2))).map((l) => '  ' + db + ' ' + l).join('\n')}\nimage_palette:\n  ${narrow ? db : dw} ${pal.map((p) => '$' + hex(p, narrow ? 2 : 4)).join(',')}\n; map: ${fx ? `tile number plus this console's own mirror bits ($${hex(fx, 4)} left-right, $${hex(fy, 4)} up-down)` : 'tile numbers'}\nimage_map:\n${row(q.map.map((m) => '$' + hex(cell(m), 4))).map((l) => '  ' + dw + ' ' + l).join('\n')}\n`;
      const r = await deliver(ctx, args.path, body, `${q.palette.length} colours, ${q.tiles.length} unique tiles of ${q.map.length}, map ${q.tilesWide}x${q.tilesHigh}.${q.tiles.length > 256 ? ' More than 256 tiles: use a smaller or simpler picture for one background.' : ''}`);
      return { ...r, images: [await ctx.png(q.pixels, q.w, q.h, q.w < 160 ? 3 : 1)] };
    }
  },
  {
    name: 'assets.music', summary: `Lists original looping songs and the tunes made in Tune Lab (music/*.tune.json), or returns one for HTML games (js), the GBA (gba), NES (nes), Game Boy (gb) or Master System (sms). ${SONGS.length} songs, CC0.`, writes: true,
    args: { name: 'string? — song name, or the path of a .tune.json file; leave it out for the list', format: 'string? — js, gba or nes; tunes also gb, gbc, sms and gg', path: 'string? — project file to write, e.g. song.js, song.h or song.asm', lang: 'string? — for tunes: c or asm; normally clear from path or the project' },
    async run(args, ctx) {
      const own = ctx.list().filter((p) => TUNE_FILE.test(p)), want = String(args.name || ''), f = String(args.format || 'js').toLowerCase();
      const file = own.find((p) => p === want) || (want && !findSong(want) ? own.find((p) => p.split('/').pop()!.replace(TUNE_FILE, '') === want.replace(TUNE_FILE, '')) : undefined);
      if (file) {
        try {
          const t = parseTune(ctx.readText(file) || '');
          if (f === 'js' || f === 'html') return await deliver(ctx, args.path, toPlayerJs(t), `Call ${jsName(t)}.start() from a tap or key press, .stop(), .volume(0 to 1) or .fade(seconds).`);
          const out = consoleSource(t, f === 'pocket' ? 'gba' : f, wantsC(args, ctx));
          return await deliver(ctx, args.path, out.text, out.how.join(' ').replaceAll(out.path, typeof args.path === 'string' && args.path ? args.path : out.path) + ' ' + out.lost.join(' '));
        } catch (e) { return no(file + ': ' + (e as Error).message); }
      }
      const s = findSong(want);
      if (!s) return { ok: !args.name, text: (args.name ? 'No song called "' + args.name + '". ' : '') + [...own.map((p) => { try { const t = parseTune(ctx.readText(p) || ''); return `${p} — "${t.title}" (made in Tune Lab), ${Math.round(steps(t) * 15 / t.bpm)} s${t.loop < 0 ? ', plays once' : ''}`; } catch { return p + ' — cannot be read'; } }), ...SONGS.map((x) => `${x.name} — "${x.title}" (${x.tags.join(', ')}), ${Math.round(x.pulse1.length * x.speed / 60)} s${x.loop < 0 ? ', plays once' : ''}`)].join('\n') };
      if (f === 'js' || f === 'html') return deliver(ctx, args.path, toWebAudio(s), `Call song_${s.name.replace(/\W+/g, '_')}.start() from a tap or key press and .stop() to end.`);
      if (f === 'gba' || f === 'pocket') return deliver(ctx, args.path, toPocketC(s), 'Include it in main.c, call song_start() after pk_init() and song_update() once per frame. Do not use pk_beep() at the same time.');
      if (f === 'nes') return deliver(ctx, args.path, toNesAsm(s), '.include it after your code, jsr song_init once and jsr song_update in the NMI. It uses zero page $F0-$F1.');
      return no('Unknown format. Use js, gba or nes.');
    }
  }
];
