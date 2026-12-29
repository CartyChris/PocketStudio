/* A small picture of each project's last good run, for the Projects screen.
     getThumb(projectId)            -> data: address of a picture (at most 320 px, under 24 KB), or null
     onThumb((projectId) => ...)    -> called when a picture changed; returns a function that stops it
   Kept in a database of its own: losing a picture never matters, and the projects themselves are not touched. */
export const THUMB_PX = 320, THUMB_BYTES = 24 * 1024;
const memory = new Map<string, string>(), subs = new Set<(id: string) => void>();
let db: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  return (db ||= new Promise((ok) => {
    try {
      const r = indexedDB.open('pocketstudio-thumbs', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('t'); };
      // Safari ends connections while a phone sleeps: the next use opens a new one.
      r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); r.result.onclose = () => { db = null; }; ok(r.result); };
      r.onerror = r.onblocked = () => ok(null);
    } catch { ok(null); }
  }));
}
async function ask<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const d = await open(); if (!d) return undefined;
  return new Promise((ok) => { try { const r = f(d.transaction('t', mode).objectStore('t')); r.onsuccess = () => ok(r.result); r.onerror = () => ok(undefined); } catch { db = null; ok(undefined); } });
}
export const isThumb = (v: unknown): v is string => typeof v === 'string' && v.length <= THUMB_BYTES && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(v);

export async function getThumb(id: string): Promise<string | null> {
  const m = memory.get(id); if (m) return m;
  const v = await ask<unknown>('readonly', (s) => s.get(id)); return isThumb(v) ? v : null;
}
export function onThumb(f: (id: string) => void): () => void { subs.add(f); return () => { subs.delete(f); }; }
/** Keeps a picture; pictures of projects that are gone (not in `all`) are removed on the way. */
export async function saveThumb(id: string, url: string, all: string[] = []): Promise<boolean> {
  if (!isThumb(url)) return false;
  memory.set(id, url); if (memory.size > 60) memory.delete(memory.keys().next().value as string);
  await ask('readwrite', (s) => s.put(url, id)); subs.forEach((f) => f(id));
  if (all.length) { const keep = new Set([...all, id]), keys = (await ask('readonly', (s) => s.getAllKeys())) || []; for (const k of keys) if (!keep.has(String(k))) { memory.delete(String(k)); await ask('readwrite', (s) => s.delete(k)); } }
  return true;
}
/** Forgets every picture ("Delete everything"). */
export async function forgetThumbs(): Promise<void> { memory.clear(); await ask('readwrite', (s) => s.clear()); }
/** Largest size with the same shape inside `max` (never enlarged). */
export function thumbSize(w: number, h: number, max = THUMB_PX): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h, 1)); return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
/** Shrinks a screenshot until it is small enough. Null when the browser cannot. */
export async function makeThumb(shot: string): Promise<string | null> {
  const img = new Image(); img.src = shot; await img.decode();
  for (const max of [THUMB_PX, 240, 160]) {
    const s = thumbSize(img.naturalWidth, img.naturalHeight, max), c = document.createElement('canvas'); c.width = s.w; c.height = s.h;
    const g = c.getContext('2d'); if (!g) return null;
    g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, s.w, s.h);
    // Safari writes no WebP and answers with a PNG instead; JPEG works everywhere.
    for (const [type, q] of [['image/webp', 0.75], ['image/jpeg', 0.75], ['image/jpeg', 0.5]] as const) { const url = c.toDataURL(type, q); if (url.startsWith('data:' + type) && isThumb(url)) return url; }
  }
  return null;
}
