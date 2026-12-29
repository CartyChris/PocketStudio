/* The .level.json file. The format is described for people and for the AI in kb/level-format.md: change both together.
   A map row is one line of numbers with runs shortened ("0*12 5 6*3" is twelve empty, one 5, three 6), so a change to one row
   changes one line of the file. Files may come from anywhere: parseLevel checks everything and copies only what it knows. */
import { KINDS, LAYERS, MAX_OBJECTS, MAX_PROPS, MAX_SIDE, MAX_TILES, OBJECT_TYPES, TILE_LAYERS, inMap, newCells, newViews, type Kind, type LayerId, type Level, type LevelObject, type Mood, type PropValue } from './model';
import { cleanPath } from '../core/paths';

export const FORMAT = 'pocketstudio-level', VERSION = 1, MAX_FILE = 4 * 1024 * 1024;
export const isLevelPath = (p: string): boolean => /\.level\.json$/i.test(p);
const MOODS: Mood[] = ['meadow', 'cave', 'city'];

export function packRow(cells: ArrayLike<number>, from = 0, n = cells.length): string {
  const out: string[] = [];
  for (let i = 0; i < n;) { const v = cells[from + i]; let k = 1; while (i + k < n && cells[from + i + k] === v) k++; out.push(k > 1 ? v + '*' + k : String(v)); i += k; }
  return out.join(' ');
}

export function serializeLevel(l: Level): string {
  const s = JSON.stringify, L: string[] = [];
  const kinds = KINDS.filter((k) => k !== 'none').map((k) => [k, Object.keys(l.kinds).map(Number).filter((n) => l.kinds[n] === k).sort((a, b) => a - b)] as const).filter(([, v]) => v.length);
  L.push('{', `  "format": ${s(FORMAT)},`, `  "version": ${VERSION},`, `  "name": ${s(l.name)},`, `  "mode": ${s(l.mode)},`,
    `  "width": ${l.width},`, `  "height": ${l.height},`, `  "tileSize": ${l.tileSize},`, `  "background": ${s(l.background)},`,
    `  "sheet": { "image": ${s(l.sheet.image)}, "builtin": ${s(l.sheet.builtin)}, "columns": ${l.sheet.columns}, "count": ${l.sheet.count}, "margin": ${l.sheet.margin}, "spacing": ${l.sheet.spacing}, "ground": ${l.sheet.ground} },`,
    '  "kinds": {' + (kinds.length ? '\n' + kinds.map(([k, v]) => `    "${k}": [${v.join(', ')}]`).join(',\n') + '\n  ' : '') + '},');
  L.push('  "layers": {');
  for (const k of LAYERS) {
    const v = l.view[k], head = `    "${k}": { "visible": ${v.visible}, "locked": ${v.locked}, "opacity": ${v.opacity}`, end = k === 'objects' ? '' : ',';
    if (k === 'objects') { L.push(head + ' }' + end); continue; }
    L.push(head + ', "rows": [');
    for (let y = 0; y < l.height; y++) L.push('      ' + s(packRow(l.cells[k], y * l.width, l.width)) + (y < l.height - 1 ? ',' : ''));
    L.push('    ] }' + end);
  }
  L.push('  },');
  const obj = l.objects.map((o) => '    { ' + [`"type": ${s(o.type)}`, ...(o.name ? [`"name": ${s(o.name)}`] : []), `"x": ${o.x}`, `"y": ${o.y}`,
    ...(Object.keys(o.props).length ? ['"props": { ' + Object.keys(o.props).sort().map((k) => s(k) + ': ' + s(o.props[k])).join(', ') + ' }'] : [])].join(', ') + ' }');
  L.push(obj.length ? '  "objects": [\n' + obj.join(',\n') + '\n  ]' : '  "objects": []', '}');
  return L.join('\n') + '\n';
}

type Bag = Record<string, unknown>;
const bag = (v: unknown, what: string): Bag => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(what + ' is missing or is not a group of settings.'); return v as Bag; };
const own = (b: Bag, k: string): unknown => (Object.prototype.hasOwnProperty.call(b, k) ? b[k] : undefined);
function whole(b: Bag, k: string, min: number, max: number, fallback?: number): number {
  const v = own(b, k); if (v === undefined && fallback !== undefined) return fallback;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Error(`"${k}" must be a whole number from ${min} to ${max}.`);
  return v;
}
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max) : '');
/** Names a game reads with a dot, and never one that JavaScript treats specially. */
export const goodKey = (k: string): boolean => /^[A-Za-z][\w-]{0,31}$/.test(k) && !['constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty'].includes(k);

function readRow(v: unknown, width: number, count: number, where: string): Uint16Array {
  const out = new Uint16Array(width);
  if (typeof v !== 'string' || v.length > width * 12) throw new Error(where + ' must be a line of tile numbers.');
  let x = 0;
  for (const part of v.trim().split(/[\s,]+/)) {
    if (!part) continue;
    const m = /^(\d{1,5})(?:\*(\d{1,3}))?$/.exec(part); if (!m) throw new Error(`${where} has "${part.slice(0, 20)}", which is not a tile number.`);
    const t = Number(m[1]), n = m[2] === undefined ? 1 : Number(m[2]);
    if (t > count) throw new Error(`${where} uses tile ${t}, but the sheet has ${count}.`);
    if (x + n > width) throw new Error(`${where} is longer than the map (${width}).`);
    out.fill(t, x, x + n); x += n;
  }
  return out;       // a short row ends in empty cells
}

/** Reads a level file. Throws an Error with a plain message when something is wrong. */
export function parseLevel(src: string): Level {
  if (src.length > MAX_FILE) throw new Error('This level file is too large.');
  let raw: unknown; try { raw = JSON.parse(src); } catch { throw new Error('This file is not valid JSON.'); }
  const b = bag(raw, 'The level');
  if (own(b, 'format') !== FORMAT) throw new Error('This is not a Level Studio file.');
  const version = whole(b, 'version', 1, 9999);
  if (version > VERSION) throw new Error('This level was made with a newer version of Level Studio.');
  const width = whole(b, 'width', 1, MAX_SIDE), height = whole(b, 'height', 1, MAX_SIDE), tileSize = whole(b, 'tileSize', 4, 128, 16);
  const s = bag(own(b, 'sheet'), 'The sheet'), builtin = MOODS.find((m) => m === own(s, 'builtin')) || null;
  const count = whole(s, 'count', 0, MAX_TILES);
  const sheet = { image: cleanPath(own(s, 'image')), builtin, columns: whole(s, 'columns', 1, MAX_TILES), count, margin: whole(s, 'margin', 0, 256, 0), spacing: whole(s, 'spacing', 0, 256, 0), ground: whole(s, 'ground', 0, MAX_TILES, 0) };
  if (sheet.ground && sheet.ground + 15 > count) sheet.ground = 0;
  const kinds: Record<number, Kind> = {}, k0 = own(b, 'kinds') === undefined ? {} : bag(own(b, 'kinds'), 'The list of tile kinds');
  for (const k of KINDS) { const v = own(k0, k); if (k !== 'none' && Array.isArray(v)) for (const n of v) if (Number.isInteger(n) && n > 0 && n <= count) kinds[n as number] = k; }
  const layers = bag(own(b, 'layers'), 'The list of layers'), view = newViews(), cells = newCells(width, height);
  for (const id of LAYERS as LayerId[]) {
    const v = own(layers, id); if (v === undefined) continue;
    const g = bag(v, `Layer "${id}"`), op = own(g, 'opacity');
    view[id] = { visible: own(g, 'visible') !== false, locked: own(g, 'locked') === true, opacity: typeof op === 'number' && op >= 0 && op <= 1 ? op : 1 };
    const tl = TILE_LAYERS.find((t) => t === id); if (!tl) continue;
    const rows = own(g, 'rows') ?? []; if (!Array.isArray(rows) || rows.length > height) throw new Error(`Layer "${id}" has more rows than the map (${height}).`);
    rows.forEach((r, y) => cells[tl].set(readRow(r, width, count, `Layer "${id}", row ${y + 1}`), y * width));
  }
  const mode = own(b, 'mode') === 'topdown' ? 'topdown' : 'platformer', bg = own(b, 'background');
  const l: Level = { name: text(own(b, 'name'), 60) || 'level', mode, width, height, tileSize, background: typeof bg === 'string' && /^#[0-9a-f]{6}$/i.test(bg) ? bg.toLowerCase() : '#8fd0f5', sheet, kinds, view, objects: [], cells };
  const objs = own(b, 'objects') ?? []; if (!Array.isArray(objs) || objs.length > MAX_OBJECTS) throw new Error(`A level can have up to ${MAX_OBJECTS} objects.`);
  objs.forEach((v, i) => {
    const o = bag(v, `Object ${i + 1}`), type = OBJECT_TYPES.find((t) => t === own(o, 'type')); if (!type) throw new Error(`Object ${i + 1} has an unknown type. Use one of: ${OBJECT_TYPES.join(', ')}.`);
    const x = whole(o, 'x', 0, MAX_SIDE), y = whole(o, 'y', 0, MAX_SIDE); if (!inMap(l, x, y)) throw new Error(`Object ${i + 1} is outside the map.`);
    if (type === 'start' && l.objects.some((p) => p.type === 'start')) throw new Error('A level can have one player start.');
    const props: Record<string, PropValue> = {}, p = own(o, 'props');
    if (p && typeof p === 'object' && !Array.isArray(p)) for (const [k, val] of Object.entries(p).slice(0, MAX_PROPS)) if (goodKey(k)) { if (typeof val === 'string') props[k] = text(val, 200); else if (typeof val === 'boolean' || (typeof val === 'number' && Number.isFinite(val))) props[k] = val; }
    const made: LevelObject = { type, name: text(own(o, 'name'), 40), x, y, props }; l.objects.push(made);
  });
  return l;
}
