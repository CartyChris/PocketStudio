/* What Level Studio is working on. It lives outside React so closing the sheet, or playing the level, keeps everything:
   the level, its undo steps, the view and the pictures. Browser only. */
import type { Sprite } from '../pixel/sprite';
import { encodePng } from '../pixel/sprite';
import { toBase64 } from '../porter/single';
import { baseName, cleanPath, isBin, type FileMap } from '../core/paths';
import { Store, uid } from '../core/store';
import { get } from '../studio/state';
import { checkpoint, confirm, openFile, replaceFiles, setView, toast } from '../studio/actions';
import { safeName } from '../audio/sfx';
import { LevelHistory, TILE_LAYERS, createLevel, type LayerId, type Level } from './model';
import { GROUND, addObject, drawLine, fillRect, type Clip, type Rect } from './tools';
import { builtinKinds, builtinSheet, drawSheet, fromBytes, tileNo, toBytes } from './tiles';
import { isLevelPath, parseLevel, serializeLevel } from './format';
import type { View } from './view';

export type Tool = 'pen' | 'line' | 'rect' | 'fill' | 'erase' | 'pick' | 'select' | 'object' | 'hand';
export interface SheetPicture { canvas: HTMLCanvasElement; missing: boolean }
export interface Session {
  level: Level; hist: LevelHistory; path: string; project: string | null; /** The file's text as last read or written. */ text: string; dirty: boolean;
  view: View | null; tool: Tool; brush: number; layer: LayerId; picked: number; selection: Rect | null; clip: Clip | null; grid: boolean; kinds: boolean;
  sheets: Map<string, SheetPicture>;
}

/** A first level that can be played at once. */
export function firstLevel(): Level {
  const l = createLevel('My level', 48, 15, builtinSheet('meadow'), builtinKinds());
  fillRect(l, 'main', { x: 0, y: 12, w: 20, h: 3 }, GROUND); fillRect(l, 'main', { x: 23, y: 11, w: 25, h: 4 }, GROUND); fillRect(l, 'main', { x: 32, y: 9, w: 6, h: 2 }, GROUND);
  for (const [n, x, y] of [['platform left', 14, 9], ['platform middle', 15, 9], ['platform right', 16, 9], ['coin', 14, 8], ['coin', 15, 8], ['coin', 16, 8]] as const) drawLine(l, 'main', x, y, x, y, tileNo(n));
  for (const [n, x, y] of [['cloud left', 6, 3], ['cloud middle', 7, 3], ['cloud right', 8, 3], ['bush', 9, 11], ['door top', 45, 9], ['door bottom', 45, 10]] as const) drawLine(l, 'background', x, y, x, y, tileNo(n));
  addObject(l, 'start', 2, 11); addObject(l, 'enemy', 28, 10); addObject(l, 'door', 45, 10);
  return l;
}
export const S: Session = {
  level: null as unknown as Level, hist: new LevelHistory(), path: '', project: null, text: '', dirty: false, view: null, tool: 'pen', brush: GROUND, layer: 'main', picked: -1, selection: null, clip: null, grid: true, kinds: false, sheets: new Map()
};
export function takeLevel(level: Level, path: string, text: string): void {
  S.level = level; S.path = path; S.text = text; S.dirty = false; S.project = get().project?.id ?? null; S.hist.clear(); S.view = null; S.picked = -1; S.selection = null; S.layer = 'main'; S.brush = level.sheet.ground ? GROUND : 1; S.tool = 'pen';
}

/* ----- pictures of tiles ----- */
export const sheetKey = (l: Level): string => (l.sheet.builtin ? 'built-in ' + l.sheet.builtin : l.sheet.image + '#' + l.sheet.count);
export function pictureOf(s: Sprite): HTMLCanvasElement { const c = document.createElement('canvas'); c.width = s.w; c.height = s.h; c.getContext('2d')?.putImageData(new ImageData(toBytes(s), s.w, s.h), 0, 0); return c; }
export function spriteOf(c: HTMLCanvasElement): Sprite { const d = c.getContext('2d')?.getImageData(0, 0, c.width, c.height); return d ? fromBytes(c.width, c.height, d.data) : { w: 1, h: 1, px: new Uint32Array(1) }; }
export async function readPicture(path: string): Promise<HTMLCanvasElement> {
  const e = get().project?.files[path]; if (!isBin(e)) throw new Error('There is no picture ' + (path || 'for this level') + ' in this project.');
  const blob = await Store.getBlob(e.id); if (!blob) throw new Error(path + ' could not be read.');
  const url = URL.createObjectURL(blob);
  try {
    const i = new Image(); i.src = url; await i.decode();
    if (i.naturalWidth > 4096 || i.naturalHeight > 4096) throw new Error(path + ' is larger than 4096 pixels.');
    const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d')?.drawImage(i, 0, 0); return c;
  } catch (x) { throw new Error(x instanceof Error && x.message.startsWith(path) ? x.message : path + ' is not a picture this browser can read.'); } finally { URL.revokeObjectURL(url); }
}
/** The picture for the level, from memory. A file that is not loaded yet comes from loadSheet. */
export function sheetNow(l: Level): SheetPicture | undefined {
  const k = sheetKey(l), hit = S.sheets.get(k); if (hit) return hit;
  if (!l.sheet.builtin) return undefined;
  const made = { canvas: pictureOf(drawSheet(l.sheet.builtin)), missing: false }; S.sheets.set(k, made); return made;
}
export async function loadSheet(l: Level): Promise<void> {
  if (sheetNow(l)) return;
  const k = sheetKey(l), T = l.tileSize, s = l.sheet;
  try { S.sheets.set(k, { canvas: await readPicture(s.image), missing: false }); }
  catch (e) {
    // Numbered boxes stand in for the picture, so the level can still be edited.
    const c = document.createElement('canvas'); c.width = Math.min(4096, s.margin * 2 + s.columns * (T + s.spacing)); c.height = Math.min(4096, s.margin * 2 + Math.ceil(s.count / s.columns) * (T + s.spacing)); const g = c.getContext('2d');
    if (g) { g.font = `${Math.floor(T * 0.5)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; for (let n = 0; n < s.count; n++) { const x = s.margin + (n % s.columns) * (T + s.spacing), y = s.margin + Math.floor(n / s.columns) * (T + s.spacing); g.fillStyle = `hsl(${(n * 47) % 360} 45% 45%)`; g.fillRect(x, y, T, T); g.fillStyle = '#fff'; g.fillText(String(n + 1), x + T / 2, y + T / 2, T); } }
    S.sheets.set(k, { canvas: c, missing: true }); toast((e as Error).message + ' The tiles show their numbers instead.', 'bad');
  }
}
export const forgetMissing = (): void => { for (const [k, v] of S.sheets) if (v.missing) S.sheets.delete(k); };
export const sheetPng = (l: Level): Uint8Array => encodePng(spriteOf((sheetNow(l) as SheetPicture).canvas));
export const sheetBase64 = (l: Level): string => toBase64(sheetPng(l));

/* ----- files ----- */
export const fileBase = (l: Level): string => safeName(l.name, 'level').toLowerCase();
/** Writes files into the open project. Pictures become stored blobs, as everywhere in the studio. */
export async function putFiles(files: { path: string; data: string | Uint8Array }[]): Promise<void> {
  const add: FileMap = {};
  for (const f of files) {
    if (typeof f.data === 'string') { add[f.path] = f.data; continue; }
    const id = uid(); await Store.putBlob(id, new Blob([f.data as BlobPart], { type: 'image/png' })); add[f.path] = { bin: true, id, size: f.data.length, mime: 'image/png' };
  }
  const p = get().project; if (p) replaceFiles({ ...p.files, ...add });
}
/** Opens a level file of the project. Returns false, with a message, when it cannot be read. */
export function openLevel(path: string): boolean {
  const src = get().project?.files[path]; if (typeof src !== 'string') { toast(path + ' is not in this project.', 'bad'); return false; }
  try { const l = parseLevel(src); forgetMissing(); takeLevel(l, path, src); return true; } catch (e) { toast(baseName(path) + ': ' + (e as Error).message, 'bad', { label: 'Open as text', run: () => showText(path) }); return false; }
}
/** Shows a level file in the code editor. */
export function showText(path: string): void { openFile(path); setView('code'); }
let marked = '';      // the project that already has a checkpoint from this visit
export async function saveLevel(): Promise<boolean> {
  const p = get().project, l = S.level; if (!p) return false;
  if (S.project !== p.id) { S.project = p.id; S.path = ''; }
  const path = S.path || cleanPath('levels/' + fileBase(l) + '.level.json'), old = p.files[path];
  if (!S.path && old !== undefined && !(await confirm('Replace ' + baseName(path) + '?', 'This project already has a level with that name. A checkpoint is saved first, so History can bring it back.', 'Replace', true))) return false;
  if (S.path && typeof old === 'string' && old !== S.text && !(await confirm('Replace the newer file?', baseName(path) + ' was changed outside Level Studio since you opened it. A checkpoint is saved first.', 'Replace', true))) return false;
  if (marked !== p.id || (old !== undefined && old !== S.text)) { await checkpoint('Before Level Studio'); marked = p.id; }
  const sheet = sheetNow(l), files: { path: string; data: string | Uint8Array }[] = [];
  if (l.sheet.image && sheet && !sheet.missing && p.files[l.sheet.image] === undefined) files.push({ path: l.sheet.image, data: sheetPng(l) });
  const text = serializeLevel(l); files.push({ path, data: text });
  S.text = text; S.path = path;      // first, so the studio's "files changed" message is not taken for someone else's edit
  await putFiles(files); if (serializeLevel(S.level) === text) { S.dirty = false; dropDraft(); }
  return true;
}

/* ----- unsaved work survives a reload ----- */
const DRAFT = 'pf.level.draft';
export function keepDraft(): void { try { localStorage.setItem(DRAFT, JSON.stringify({ project: S.project, path: S.path, saved: S.text.length < 400_000 ? S.text : '', text: serializeLevel(S.level) })); } catch { /* storage is full or off: the level is still here until the page closes */ } }
export function dropDraft(): void { try { localStorage.removeItem(DRAFT); } catch { /* storage off */ } }
export function readDraft(): boolean {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) || 'null') as { project: string | null; path: string; saved: string; text: string } | null; if (!d || typeof d.text !== 'string') return false;
    const l = parseLevel(d.text), mine = !!d.project && d.project === get().project?.id && isLevelPath(String(d.path));
    takeLevel(l, mine ? String(d.path) : '', mine ? String(d.saved) : ''); S.dirty = true; return true;
  } catch { return false; }
}

/** Empties cells whose tile the sheet no longer has. */
export function dropMissingTiles(l: Level): void { for (const k of TILE_LAYERS) l.cells[k] = l.cells[k].map((v) => (v > l.sheet.count ? 0 : v)); for (const n of Object.keys(l.kinds)) if (Number(n) > l.sheet.count) delete l.kinds[Number(n)]; }
