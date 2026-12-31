/* Fetching the studio's own parts (emulators, compilers, example games) over a phone connection: a short interruption, a
   busy server or a body that breaks off halfway is tried again twice before anybody hears of it. */
const again = (s: number) => s === 408 || s === 425 || s === 429 || s >= 500;
const nap = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** GET whose answer is already complete when it arrives. Throws only when every try failed to connect. */
export async function sturdy(url: string, waits: number[] = [400, 1500]): Promise<Response> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url); if (again(r.status) && i < waits.length) { await nap(waits[i]); continue; }
      const type = r.headers.get('content-type') || ''; return new Response(await r.arrayBuffer(), { status: r.status, headers: type ? { 'content-type': type } : {} });
    } catch (e) { if (i >= waits.length || (typeof navigator !== 'undefined' && navigator.onLine === false)) throw e; await nap(waits[i]); }
  }
}
/** Remembers what a lookup found, but never that it failed: the next run asks again. */
export function remember<T>(map: Map<string, Promise<T | null>>, key: string, make: () => Promise<T | null>): Promise<T | null> {
  let p = map.get(key); if (!p) { p = make().catch(() => null); map.set(key, p); void p.then((v) => { if (v === null) map.delete(key); }); } return p;
}
