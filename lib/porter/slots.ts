// Saved states in the exported player: six numbered slots with a small picture and the time, and one file that holds them all.
export const SLOTS = 6;
export interface SlotInfo { /** When it was made, milliseconds. */ t: number; /** Small picture as a data: address. */ pic: string }
export type Index = (SlotInfo | null)[];
const okPic = (s: unknown): string => (typeof s === 'string' && s.length < 200000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : '');
const one = (v: unknown): SlotInfo | null => { const o = v as { t?: unknown; pic?: unknown } | null; return o && typeof o === 'object' && typeof o.t === 'number' && isFinite(o.t) ? { t: o.t, pic: okPic(o.pic) } : null; };
export const readIndex = (text: string | null): Index => { let v: unknown = null; try { v = JSON.parse(text || 'null'); } catch { /* damaged: start empty */ } return Array.from({ length: SLOTS }, (_, i) => one(Array.isArray(v) ? v[i] : null)); };

/** The time in words a player understands; the clock and date come from the device's own language. */
export function when(t: number, now = Date.now(), locale?: string): string {
  const d = new Date(t), n = new Date(now), min = Math.floor((now - t) / 60000), time = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  if (min >= 0 && min < 1) return 'Just now'; if (min > 0 && min < 60) return min + ' min ago';
  if (d.toDateString() === n.toDateString()) return 'Today, ' + time;
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(d.getFullYear() === n.getFullYear() ? {} : { year: 'numeric' }) }) + ', ' + time;
}

/** Everything saved for one game. State and battery data are base64 text, as storage keeps them. */
export interface Bundle { game: string; title: string; sram: string; slots: { n: number; t: number; pic: string; data: string }[] }
export const packSaves = (b: Bundle): string => JSON.stringify({ format: 'pocketstudio-saves', version: 1, ...b });
const b64 = (s: unknown): string => (typeof s === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(s) ? s : '');
export function unpackSaves(text: string, game: string): Bundle {
  let o: Record<string, unknown>; try { o = JSON.parse(text) as Record<string, unknown>; } catch { throw new Error('That file is not a saves file from this player.'); }
  if (!o || o.format !== 'pocketstudio-saves' || !Array.isArray(o.slots)) throw new Error('That file is not a saves file from this player.');
  if (o.game !== game) throw new Error('Those saves are for another game' + (typeof o.title === 'string' && o.title ? ' (' + o.title.slice(0, 60) + ')' : '') + ', or another version of this one.');
  const slots = (o.slots as unknown[]).flatMap((v) => { const s = v as { n?: unknown; data?: unknown }, i = one(v), data = b64(s?.data), n = Number(s?.n); return i && data && Number.isInteger(n) && n >= 0 && n < SLOTS ? [{ n, ...i, data }] : []; });
  const sram = b64(o.sram); if (!slots.length && !sram) throw new Error('That file holds no saves.');
  return { game, title: String(o.title || ''), sram, slots };
}
