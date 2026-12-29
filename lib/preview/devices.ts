/* Screen sizes for the preview, and how to fit one into the space there is. */
import type { Device } from '../core/prefs';

export interface Size { w: number; h: number }
export const DEVICE_LIST: { id: Exclude<Device, 'full' | 'custom'>; name: string; w: number; h: number }[] = [
  { id: 'small', name: 'Small phone', w: 360, h: 640 }, { id: 'phone', name: 'iPhone', w: 390, h: 844 }, { id: 'large', name: 'Large phone', w: 430, h: 932 },
  { id: 'tablet', name: 'Tablet', w: 820, h: 1180 }, { id: 'laptop', name: 'Laptop', w: 1366, h: 768 }, { id: 'desktop', name: 'Desktop', w: 1920, h: 1080 }
];
/** The page size to show, or null to fill the space. */
export function deviceSize(p: { device: Device; deviceTurn: boolean; deviceW: number; deviceH: number }): Size | null {
  if (p.device === 'full') return null;
  const d = p.device === 'custom' ? { w: p.deviceW, h: p.deviceH } : DEVICE_LIST.find((x) => x.id === p.device);
  return d ? (p.deviceTurn ? { w: d.h, h: d.w } : { w: d.w, h: d.h }) : null;
}
/** Never larger than life; 0.1 at the least, so a panel being opened cannot make it vanish. */
export function fitScale(size: Size, space: Size, edge = 12): number {
  const k = Math.min(1, (space.w - edge * 2) / size.w, (space.h - edge * 2) / size.h);
  return Math.max(0.1, Math.floor(k * 1000) / 1000);
}
/** A typed width or height, or null while it is not a usable number yet. */
export function typedSide(text: string): number | null {
  const n = Number(text.trim()); return /^\d+$/.test(text.trim()) && n >= 120 && n <= 4096 ? n : null;
}
