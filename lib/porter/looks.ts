// Colours for one-colour Game Boy games. The palettes were made for this project, lightest shade first.
import type { Picture } from '../pocketcore/runtime';

export const PALETTES: { id: string; name: string; shades: [number, number, number, number] }[] = [
  { id: 'pea', name: 'Pea soup', shades: [0xd3dc9a, 0x94a85a, 0x4b6a3c, 0x17301f] },
  { id: 'paper', name: 'Paper', shades: [0xf6f1e4, 0xb9b2a0, 0x6b6558, 0x211f1b] },
  { id: 'lagoon', name: 'Lagoon', shades: [0xdff7f0, 0x73c9c4, 0x2a7a94, 0x0c2742] },
  { id: 'ember', name: 'Ember', shades: [0xffe9b8, 0xf59b4c, 0xb03a34, 0x3a1024] },
  { id: 'orchard', name: 'Orchard', shades: [0xfdf3d8, 0x9fca62, 0xc0503f, 0x2c2033] },
  { id: 'violet', name: 'Violet hour', shades: [0xf3e6ff, 0xb794e6, 0x6d4aa8, 0x20123f] },
  { id: 'rose', name: 'Rose tea', shades: [0xffeef0, 0xeaa3b0, 0x9c4b6a, 0x331428] },
  { id: 'night', name: 'Night light', shades: [0xffc27a, 0xb0743c, 0x5a3420, 0x150b08] }
];

/** True for cartridges with one-colour pictures: no colour flag, no Super Game Boy flag. */
export const isMono = (system: string, rom: Uint8Array): boolean => system === 'gb' && rom.length > 0x146 && !(rom[0x143] & 0x80) && rom[0x146] !== 3;

/** The picture in another palette. Shades are told apart by brightness, so the emulator's own four greys do not matter. */
export function tint(p: Picture, id: string): Picture {
  const pal = PALETTES.find((x) => x.id === id); if (!pal) return p;
  const lut = pal.shades.map((c) => (0xff000000 | ((c & 255) << 16) | (c & 0xff00) | (c >> 16)) >>> 0);
  const src = new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h), out = new Uint32Array(src.length);
  for (let i = 0; i < src.length; i++) { const v = src[i], y = (v & 255) * 2 + ((v >> 8) & 255) * 5 + ((v >> 16) & 255); out[i] = lut[y > 1680 ? 0 : y > 1000 ? 1 : y > 330 ? 2 : 3]; }
  return { w: p.w, h: p.h, data: new Uint8ClampedArray(out.buffer) };
}
