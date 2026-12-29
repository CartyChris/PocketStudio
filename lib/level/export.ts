/* Turns a level into the files other tools and consoles read: CSV, a C header, assembler tables and a picture. */
import type { Sprite } from '../pixel/sprite';
import { KINDS, KIND_LABEL, OBJECT_TYPES, TILE_LAYERS, tileRect, type Level, type TileLayer } from './model';

/** A name every C compiler and assembler accepts, such as lvl_cave_2. */
export const levelIdent = (name: string): string => 'lvl_' + (name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'level');

export function toCsv(l: Level, layer: TileLayer): string {
  const c = l.cells[layer], rows: string[] = [];
  for (let y = 0; y < l.height; y++) rows.push(Array.from(c.subarray(y * l.width, (y + 1) * l.width)).join(','));
  return rows.join('\n') + '\n';
}

/** Run-length pairs: how many times, then the value, runs of 255 at most, and a zero count at the end. */
export function rle(cells: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < cells.length;) { let k = 1; while (k < 255 && i + k < cells.length && cells[i + k] === cells[i]) k++; out.push(k, cells[i]); i += k; }
  out.push(0, 0); return out;
}
export function unrle(d: ArrayLike<number>): number[] { const out: number[] = []; for (let i = 0; d[i]; i += 2) for (let k = 0; k < d[i]; k++) out.push(d[i + 1]); return out; }

const highest = (l: Level): number => TILE_LAYERS.reduce((m, k) => l.cells[k].reduce((a, b) => Math.max(a, b), m), 0);
const used = (l: Level): TileLayer[] => TILE_LAYERS.filter((k) => k === 'main' || l.cells[k].some((v) => v));
const kindTable = (l: Level): number[] => Array.from({ length: highest(l) + 1 }, (_, n) => Math.max(0, KINDS.indexOf(l.kinds[n] || 'none')));
const objectRows = (l: Level): number[][] => l.objects.map((o) => [OBJECT_TYPES.indexOf(o.type), o.x, o.y]);
const wrap = (v: number[], per: number, pad: string): string => { const out: string[] = []; for (let i = 0; i < v.length; i += per) out.push(pad + v.slice(i, i + per).join(', ')); return out.join(',\n'); };
const safe = (s: string): string => s.replace(/[^\x20-\x7e]/g, '?').replace(/\*\//g, '* /').replace(/\\/g, '/');

/** Plain C with no includes: `unsigned char` is the uint8_t and u8 of every console kit here, and `unsigned short` their uint16_t and u16. */
export function toCHeader(l: Level): string {
  const n = levelIdent(l.name), N = n.toUpperCase(), wide = highest(l) > 255, T = wide ? 'unsigned short' : 'unsigned char', size = l.width * l.height, L: string[] = [], layers = used(l);
  L.push(`/* ${safe(l.name)}: ${l.width}x${l.height} tiles of ${l.tileSize}x${l.tileSize} pixels, made with Level Studio.`,
    '   0 is an empty cell; n is tile n of the sheet, counted from 1. Cell (x, y) is at [y * WIDTH + x].',
    `   Write "#define ${N}_PACKED" before including this file to get the maps run-length packed, which saves space:`,
    `   ${n}_unpack(${n}_main, map) fills an array of ${N}_WIDTH * ${N}_HEIGHT cells. */`,
    `#ifndef ${N}_H`, `#define ${N}_H`, '', `#define ${N}_WIDTH ${l.width}`, `#define ${N}_HEIGHT ${l.height}`, `#define ${N}_TILE ${l.tileSize}`, `#define ${N}_OBJECTS ${l.objects.length}`);
  L.push('', `/* What a tile does: ${KINDS.map((k, i) => i + ' ' + KIND_LABEL[k].toLowerCase()).join(', ')}. Look it up with ${n}_kind[tile]. */`, `static const unsigned char ${n}_kind[${highest(l) + 1}] = {`, wrap(kindTable(l), 24, '  '), '};');
  L.push('', `#ifdef ${N}_PACKED`, '/* How many times, then the tile; a count of 0 ends the map. */');
  for (const k of layers) { const v = rle(l.cells[k]); L.push(`static const ${T} ${n}_${k}[${v.length}] = {`, wrap(v, 24, '  '), '};'); }
  L.push(`static void ${n}_unpack(const ${T} *from, ${T} *to) {`, `  ${T} count, tile;`, '  while ((count = *from++) != 0) {', '    tile = *from++;', '    while (count--) *to++ = tile;', '  }', '}');
  L.push('#else');
  for (const k of layers) L.push(`static const ${T} ${n}_${k}[${size}] = {`, wrap(Array.from(l.cells[k]), l.width, '  '), '};');
  L.push('#endif', '', `/* Type, x, y in tiles; 255 ends the list. Types: ${OBJECT_TYPES.map((t, i) => i + ' ' + t).join(', ')}. */`,
    `static const unsigned char ${n}_objects[${l.objects.length * 3 + 1}] = {`, ...objectRows(l).map((r, i) => '  ' + r.join(', ') + ',' + (l.objects[i].name ? ' /* ' + safe(l.objects[i].name) + ' */' : '')), '  255', '};', '', '#endif');
  return L.join('\n') + '\n';
}

/** Tables for the studio's own assemblers, ca65 (6502) and sdasz80 (Z80 and Game Boy). */
export function toAsm(l: Level, cpu: '6502' | 'z80'): string {
  const n = levelIdent(l.name), wide = highest(l) > 255, z = cpu === 'z80', L: string[] = [];
  const hex = (v: number, d = 2) => (z ? '0x' : '$') + v.toString(16).toUpperCase().padStart(d, '0');
  const byte = z ? '  .db ' : '  .byte ', word = z ? '  .dw ' : '  .word ';
  const table = (label: string, v: number[], per: number, w = false) => { L.push(label + ':'); for (let i = 0; i < v.length; i += per) L.push((w ? word : byte) + v.slice(i, i + per).map((x) => hex(x, w ? 4 : 2)).join(',')); };
  L.push(`; ${safe(l.name)}: ${l.width}x${l.height} tiles, made with Level Studio (${z ? 'Z80 or Game Boy' : '6502'}).`, '; 0 is an empty cell, n is tile n of the sheet counted from 1. Rows run left to right, top to bottom.', `; Kinds: ${KINDS.map((k, i) => i + ' ' + k).join(', ')}.`, `; Objects: type, x, y; 255 ends the list. Types: ${OBJECT_TYPES.map((t, i) => i + ' ' + t).join(', ')}.`, '; The _rle tables hold the same maps packed: how many times, then the tile; a count of 0 ends the map.', '');
  L.push(`${n}_size:`, byte + hex(l.width & 255) + ',' + hex(l.height & 255) + (l.width > 255 || l.height > 255 ? '   ; 0 stands for 256' : ''));
  table(n + '_kind', kindTable(l), 16);
  for (const k of used(l)) { table(`${n}_${k}`, Array.from(l.cells[k]), 16, wide); table(`${n}_${k}_rle`, rle(l.cells[k]), 16, wide); }
  L.push(n + '_objects:', ...objectRows(l).map((r) => byte + r.map((v) => hex(v)).join(',')), byte + hex(255));
  return L.join('\n') + '\n';
}

/** The whole level as one picture, one pixel a pixel. */
export function toPicture(l: Level, sheet: Sprite): Sprite {
  const T = l.tileSize, out: Sprite = { w: l.width * T, h: l.height * T, px: new Uint32Array(l.width * T * l.height * T) };
  out.px.fill(((parseInt(l.background.slice(1), 16) << 8) | 255) >>> 0);
  for (const k of TILE_LAYERS) {
    const op = l.view[k].opacity; if (!l.view[k].visible || !op) continue;
    for (let y = 0; y < l.height; y++) for (let x = 0; x < l.width; x++) {
      const n = l.cells[k][y * l.width + x]; if (!n) continue;
      const r = tileRect(l.sheet, T, n);
      for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
        const sx = r.x + i, sy = r.y + j; if (sx >= sheet.w || sy >= sheet.h) continue;
        const c = sheet.px[sy * sheet.w + sx], a = ((c & 255) / 255) * op; if (!a) continue;
        const o = (y * T + j) * out.w + x * T + i, u = out.px[o], mix = (s: number) => Math.round(((c >>> s) & 255) * a + ((u >>> s) & 255) * (1 - a));
        out.px[o] = ((mix(24) << 24) | (mix(16) << 16) | (mix(8) << 8) | 255) >>> 0;
      }
    }
  }
  return out;
}
/** The largest whole-level picture browsers on phones can hold. */
export const pictureFits = (l: Level): boolean => l.width * l.tileSize * l.height * l.tileSize <= 16_777_216;
