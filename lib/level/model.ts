/* Level Studio model: a tile map with three tile layers and a list of objects. Pure and DOM-free.
   In a layer 0 is empty and n is tile number n of the sheet, counted from 1, left to right and top to bottom. */

export const KINDS = ['none', 'solid', 'oneway', 'hazard', 'ladder', 'water', 'coin'] as const;
export type Kind = typeof KINDS[number];
export const KIND_LABEL: Record<Kind, string> = { none: 'Nothing', solid: 'Solid', oneway: 'One-way platform', hazard: 'Hurts', ladder: 'Ladder', water: 'Water', coin: 'Coin' };

export const TILE_LAYERS = ['background', 'main', 'foreground'] as const;
export type TileLayer = typeof TILE_LAYERS[number];
export type LayerId = TileLayer | 'objects';
export const LAYERS: LayerId[] = ['background', 'main', 'foreground', 'objects'];
export const LAYER_LABEL: Record<LayerId, string> = { background: 'Background', main: 'Main', foreground: 'Foreground', objects: 'Objects' };

export const OBJECT_TYPES = ['start', 'enemy', 'coin', 'door', 'sign', 'custom'] as const;
export type ObjectType = typeof OBJECT_TYPES[number];
export const OBJECT_LABEL: Record<ObjectType, string> = { start: 'Player start', enemy: 'Enemy', coin: 'Coin', door: 'Door (finish)', sign: 'Sign', custom: 'Custom' };
export type PropValue = string | number | boolean;
/** x and y are tile coordinates. */
export interface LevelObject { type: ObjectType; name: string; x: number; y: number; props: Record<string, PropValue> }

export interface LayerView { visible: boolean; locked: boolean; opacity: number }
export type Mood = 'meadow' | 'cave' | 'city';
export interface SheetSpec {
  /** Project path of the picture. */ image: string;
  /** Set when the picture is one of the built-in sets, which can be drawn without the file. */ builtin: Mood | null;
  columns: number; count: number; margin: number; spacing: number;
  /** Tile number of the first of the 16 ground tiles the ground brush uses (see autotile.ts); 0 means none. */ ground: number;
}
export type Mode = 'platformer' | 'topdown';
/** Everything except the cells; small enough to copy for every undo step. */
export interface LevelMeta { name: string; mode: Mode; width: number; height: number; tileSize: number; background: string; sheet: SheetSpec; kinds: Record<number, Kind>; view: Record<LayerId, LayerView>; objects: LevelObject[] }
export interface Level extends LevelMeta { cells: Record<TileLayer, Uint16Array> }

export const MAX_SIDE = 256, MIN_SIDE = 1, MAX_TILES = 4096, MAX_OBJECTS = 1000, MAX_PROPS = 12;
export const TILE_SIZES = [8, 16, 24, 32, 48, 64];

export const newCells = (w: number, h: number): Record<TileLayer, Uint16Array> => ({ background: new Uint16Array(w * h), main: new Uint16Array(w * h), foreground: new Uint16Array(w * h) });
export const newViews = (): Record<LayerId, LayerView> => ({ background: { visible: true, locked: false, opacity: 1 }, main: { visible: true, locked: false, opacity: 1 }, foreground: { visible: true, locked: false, opacity: 1 }, objects: { visible: true, locked: false, opacity: 1 } });
export function createLevel(name: string, width: number, height: number, sheet: SheetSpec, kinds: Record<number, Kind>, tileSize = 16): Level {
  return { name, mode: 'platformer', width, height, tileSize, background: '#8fd0f5', sheet: { ...sheet }, kinds: { ...kinds }, view: newViews(), objects: [], cells: newCells(width, height) };
}

export function metaOf(l: Level): LevelMeta {
  const { cells: _cells, ...meta } = l;
  return JSON.parse(JSON.stringify(meta)) as LevelMeta;
}
const copyCells = (c: Record<TileLayer, Uint16Array>): Record<TileLayer, Uint16Array> => ({ background: c.background.slice(), main: c.main.slice(), foreground: c.foreground.slice() });
export const cloneLevel = (l: Level): Level => ({ ...metaOf(l), cells: copyCells(l.cells) });
/** Makes `to` equal to `from` without replacing the object. */
export function assignLevel(to: Level, from: Level): void { Object.assign(to, cloneLevel(from)); }

export const inMap = (l: Level, x: number, y: number): boolean => x >= 0 && y >= 0 && x < l.width && y < l.height;
export const tileAt = (l: Level, layer: TileLayer, x: number, y: number): number => (inMap(l, x, y) ? l.cells[layer][y * l.width + x] : 0);
export const kindOf = (l: Level, tile: number): Kind => l.kinds[tile] || 'none';
export function setKind(l: Level, tile: number, kind: Kind): void { if (tile < 1) return; if (kind === 'none') delete l.kinds[tile]; else l.kinds[tile] = kind; }
export const sameLevel = (a: Level, b: Level): boolean => JSON.stringify(metaOf(a)) === JSON.stringify(metaOf(b)) && TILE_LAYERS.every((k) => a.cells[k].length === b.cells[k].length && a.cells[k].every((v, i) => v === b.cells[k][i]));

/** Where tile n sits in the sheet picture. */
export function tileRect(s: SheetSpec, size: number, n: number): { x: number; y: number } {
  const i = n - 1;
  return { x: s.margin + (i % s.columns) * (size + s.spacing), y: s.margin + Math.floor(i / s.columns) * (size + s.spacing) };
}
/** How many whole tiles a picture holds. */
export function sliceSheet(w: number, h: number, size: number, margin = 0, spacing = 0): { columns: number; rows: number; count: number } {
  const fit = (n: number) => Math.max(0, Math.floor((n - margin * 2 + spacing) / (size + spacing)));
  const columns = fit(w), rows = fit(h);
  return { columns, rows, count: Math.min(MAX_TILES, columns * rows) };
}

/* ----- undo ----- */
interface Step { metaA: string; metaB: string; /** Changed cells of a layer, or whole layers when the size changed. */ cells: { layer: TileLayer; at: Uint32Array; a: Uint16Array; b: Uint16Array }[]; full: { a: Record<TileLayer, Uint16Array>; b: Record<TileLayer, Uint16Array> } | null }

/** begin() before an edit and end() after it: only the difference is kept, and a whole stroke is one step. */
export class LevelHistory {
  private past: Step[] = []; private future: Step[] = []; private base: Level | null = null; private cap: number;
  constructor(cap = 200) { this.cap = cap; }
  get open(): boolean { return this.base !== null; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
  begin(l: Level): void { if (this.base) this.end(l); this.base = cloneLevel(l); }
  /** Puts the level back to where begin() was; shapes that follow the finger redraw from there. */
  rewind(l: Level): void { if (this.base) assignLevel(l, this.base); }
  cancel(l: Level): void { this.rewind(l); this.base = null; }
  /** Returns whether anything changed. */
  end(l: Level): boolean {
    const a = this.base; this.base = null; if (!a) return false;
    const s: Step = { metaA: JSON.stringify(metaOf(a)), metaB: JSON.stringify(metaOf(l)), cells: [], full: null };
    if (a.width !== l.width || a.height !== l.height) s.full = { a: a.cells, b: copyCells(l.cells) };
    else for (const layer of TILE_LAYERS) {
      const x = a.cells[layer], y = l.cells[layer], at: number[] = [];
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) at.push(i);
      if (at.length) s.cells.push({ layer, at: Uint32Array.from(at), a: Uint16Array.from(at, (i) => x[i]), b: Uint16Array.from(at, (i) => y[i]) });
    }
    if (s.metaA === s.metaB && !s.cells.length && !s.full) return false;
    this.past.push(s); if (this.past.length > this.cap) this.past.shift(); this.future = [];
    return true;
  }
  /** One edit, start to finish. */
  run(l: Level, edit: () => void): boolean { this.begin(l); edit(); return this.end(l); }
  undo(l: Level): boolean { if (this.base) this.end(l); const s = this.past.pop(); if (!s) return false; this.apply(l, s, 'a'); this.future.push(s); return true; }
  redo(l: Level): boolean { if (this.base) this.end(l); const s = this.future.pop(); if (!s) return false; this.apply(l, s, 'b'); this.past.push(s); return true; }
  clear(): void { this.past = []; this.future = []; this.base = null; }
  private apply(l: Level, s: Step, side: 'a' | 'b'): void {
    Object.assign(l, JSON.parse(side === 'a' ? s.metaA : s.metaB) as LevelMeta);
    if (s.full) l.cells = copyCells(s.full[side]);
    for (const c of s.cells) { const to = l.cells[c.layer], v = c[side]; for (let i = 0; i < c.at.length; i++) to[c.at[i]] = v[i]; }
  }
}
