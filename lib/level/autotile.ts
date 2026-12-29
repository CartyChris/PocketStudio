/* Ground that draws its own edges, with the 16-tile bitmask (four neighbours), not the 47-tile blob.
   Tile (ground + mask) is used where mask adds up the sides that touch more ground: 1 above, 2 right, 4 below, 8 left.
   So mask 0 is a lone block, 14 is a top edge and 15 is the inside. Outside the map counts as ground. */
import { inMap, type Level, type TileLayer } from './model';

export const UP = 1, RIGHT = 2, DOWN = 4, LEFT = 8, GROUND_TILES = 16;

export const isGround = (l: Level, tile: number): boolean => l.sheet.ground > 0 && tile >= l.sheet.ground && tile < l.sheet.ground + GROUND_TILES;
export function groundMask(l: Level, layer: TileLayer, x: number, y: number): number {
  const at = (dx: number, dy: number) => !inMap(l, x + dx, y + dy) || isGround(l, l.cells[layer][(y + dy) * l.width + x + dx]);
  return (at(0, -1) ? UP : 0) | (at(1, 0) ? RIGHT : 0) | (at(0, 1) ? DOWN : 0) | (at(-1, 0) ? LEFT : 0);
}
/** Redraws the ground tiles in a rectangle and one tile around it. */
export function fixGround(l: Level, layer: TileLayer, x0 = 0, y0 = 0, x1 = l.width - 1, y1 = l.height - 1): void {
  if (!l.sheet.ground) return;
  const c = l.cells[layer];
  for (let y = Math.max(0, y0 - 1); y <= Math.min(l.height - 1, y1 + 1); y++) for (let x = Math.max(0, x0 - 1); x <= Math.min(l.width - 1, x1 + 1); x++) {
    const i = y * l.width + x;
    if (isGround(l, c[i])) c[i] = l.sheet.ground + groundMask(l, layer, x, y);
  }
}
