// Packs one console game, its emulator and a player into a single .html file that runs from disk, offline, in a sandboxed
// frame or on a phone. No DOM needed, so the app, the command line and the tests share it.
import { coreSystem } from '../pocketcore/systems';

export interface SingleInput {
  title: string;
  /** System id from lib/pocketcore/systems.ts, e.g. "gba". */
  system: string;
  rom: Uint8Array; romName: string;
  /** cores/dist/<core>.wasm and cores/dist/player.js. */
  core: Uint8Array; player: string;
  /** Licence text of the emulator core, shown under Credits. */
  licence: string;
  /** Cover picture as a data:image URL. */
  poster?: string;
  /** Battery save to start with. */
  save?: Uint8Array;
  /** Saved state to continue from (made by this same player). */
  state?: Uint8Array;
  cheats?: [string, string][];
  /** Button colour, #rrggbb. */
  accent?: string;
  /** Skip the start screen (sound starts with the first touch or key). */
  autoplay?: boolean;
  /** Inside the studio's preview: battery saves are handed to the project under this name. */
  studio?: string;
}
export interface SingleOutput { html: string; bytes: number; parts: Record<string, number> }
export interface PlayerMeta { title: string; system: string; romName: string; licence: string; cheats: [string, string][]; autoplay?: boolean; studio?: string }

const esc = (s: string): string => s.replace(/[&<>"'`]/g, (c) => '&#' + c.charCodeAt(0) + ';');
/** JSON that is safe inside a <script> block: no "<" means no way to close it or open a comment. */
const json = (v: unknown): string => JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const script = (js: string): string => js.replace(/<\/(?=script)/gi, '<\\/').replace(/<!--/g, '<\\!--');

export function toBase64(d: Uint8Array): string { let s = ''; for (let i = 0; i < d.length; i += 0x4000) s += String.fromCharCode(...d.subarray(i, i + 0x4000)); return btoa(s); }
export function fromBase64(t: string): Uint8Array<ArrayBuffer> { const s = atob(t.trim()), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }

// Written straight into the stream: a detour through Blob.stream() makes Safari log a cancelled read when the player closes.
const pipe = (d: Uint8Array, t: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> => {
  const w = (t.writable as WritableStream<Uint8Array>).getWriter(), quiet = () => undefined; w.write(d).catch(quiet); w.close().catch(quiet); // a broken file is reported by the reading side
  return new Response(t.readable as unknown as BodyInit).arrayBuffer().then((b) => new Uint8Array(b));
};

function crc32(d: Uint8Array): number { let c = -1; for (let i = 0; i < d.length; i++) { c ^= d[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; }

/** Packs with gzip; where the browser has no packer, writes valid gzip with unpacked blocks. */
export async function gzip(d: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof CompressionStream !== 'undefined') return pipe(d, new CompressionStream('gzip'));
  const blocks = Math.max(1, Math.ceil(d.length / 65535)), out = new Uint8Array(18 + d.length + blocks * 5), v = new DataView(out.buffer); let p = 10;
  out.set([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 255]);
  for (let b = 0; b < blocks; b++) { const part = d.subarray(b * 65535, (b + 1) * 65535); out[p] = b === blocks - 1 ? 1 : 0; v.setUint16(p + 1, part.length, true); v.setUint16(p + 3, ~part.length & 0xffff, true); out.set(part, p + 5); p += 5 + part.length; }
  v.setUint32(p, crc32(d), true); v.setUint32(p + 4, d.length, true); return out;
}
export async function gunzip(d: Uint8Array): Promise<Uint8Array<ArrayBuffer>> { return typeof DecompressionStream === 'undefined' ? inflateGzip(d) : pipe(d, new DecompressionStream('gzip')); }

/** Unpacks gzip without help from the browser (Safari before 16.4 has no DecompressionStream). */
export function inflateGzip(src: Uint8Array): Uint8Array<ArrayBuffer> {
  const bad = () => new Error('Part of this file is damaged. Download it again.');
  const n = src.length; if (n < 18 || src[0] !== 0x1f || src[1] !== 0x8b || src[2] !== 8) throw bad();
  const flags = src[3]; let p = 10;
  if (flags & 4) p += 2 + (src[p] | (src[p + 1] << 8));
  for (const f of [8, 16]) if (flags & f) while (p < n && src[p++]);
  if (flags & 2) p += 2;
  const tail = new DataView(src.buffer, src.byteOffset + n - 8, 8), out = new Uint8Array(tail.getUint32(4, true));
  let bits = 0, have = 0, o = 0;
  const fill = (k: number) => { while (have < k && p < n) { bits |= src[p++] << have; have += 8; } };
  const take = (k: number): number => { if (!k) return 0; fill(k); if (have < k) throw bad(); const v = bits & ((1 << k) - 1); bits >>>= k; have -= k; return v; };
  // Lookup table indexed by the next bits; each entry is symbol << 4 | length.
  const table = (len: ArrayLike<number>) => {
    let max = 1; for (let i = 0; i < len.length; i++) if (len[i] > max) max = len[i];
    const t = new Uint16Array(1 << max); let code = 0;
    for (let l = 1; l <= max; l++, code <<= 1) for (let s = 0; s < len.length; s++) if (len[s] === l) {
      let r = 0; for (let i = 0; i < l; i++) r |= ((code >> i) & 1) << (l - 1 - i);
      for (let i = r; i < t.length; i += 1 << l) t[i] = (s << 4) | l;
      code++;
    }
    return { t, max };
  };
  const sym = (h: { t: Uint16Array; max: number }): number => { fill(h.max); const e = h.t[bits & (h.t.length - 1)], l = e & 15; if (!l || l > have) throw bad(); bits >>>= l; have -= l; return e >> 4; };
  const lb: number[] = [], lx: number[] = [], db: number[] = [], dx: number[] = [];
  for (let i = 0, v = 3; i < 28; i++) { lx[i] = i < 8 ? 0 : (i >> 2) - 1; lb[i] = v; v += 1 << lx[i]; } lb[28] = 258; lx[28] = 0;
  for (let i = 0, v = 1; i < 30; i++) { dx[i] = i < 4 ? 0 : (i >> 1) - 1; db[i] = v; v += 1 << dx[i]; }
  for (let last = 0; !last;) {
    last = take(1); const type = take(2); let lit, dist;
    if (type === 0) { p -= have >> 3; bits = have = 0; const len = src[p] | (src[p + 1] << 8); p += 4; if (p + len > n || o + len > out.length) throw bad(); out.set(src.subarray(p, p + len), o); p += len; o += len; continue; }
    if (type === 3) throw bad();
    if (type === 1) { lit = table(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))); dist = table(new Array(30).fill(5)); }
    else {
      const hl = take(5) + 257, hd = take(5) + 1, hc = take(4) + 4, cl = new Uint8Array(19), all = new Uint8Array(hl + hd);
      for (let i = 0; i < hc; i++) cl[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = take(3);
      const h = table(cl);
      for (let i = 0; i < all.length;) { const s = sym(h); if (s < 16) { all[i++] = s; continue; } const v = s === 16 ? all[i - 1] : 0, r = s === 16 ? 3 + take(2) : s === 17 ? 3 + take(3) : 11 + take(7); all.fill(v, i, i + r); i += r; }
      lit = table(all.subarray(0, hl)); dist = table(all.subarray(hl));
    }
    for (let s; (s = sym(lit)) !== 256;) {
      if (s < 256) { out[o++] = s; continue; }
      const len = lb[s - 257] + take(lx[s - 257]), q = sym(dist), back = db[q] + take(dx[q]);
      if (back > o || o + len > out.length) throw bad();
      for (let k = 0; k < len; k++, o++) out[o] = out[o - back];
    }
  }
  if (o !== out.length || crc32(out) !== tail.getUint32(0, true)) throw bad();
  return out;
}

/** Black or white, whichever reads better on the colour (always at least 4.5:1). */
export function inkOn(hex: string): string { const l = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] > 0.179 ? '#000' : '#fff'; }

const CSS = `*{box-sizing:border-box;margin:0;-webkit-tap-highlight-color:transparent}
html,body{height:100%;background:#0b0d12;color:#f4f6fb;overflow:hidden;overscroll-behavior:none;font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-text-size-adjust:100%}
button,input,select{font:inherit;color:inherit}button{cursor:pointer;border:0;background:none}
:focus-visible{outline:3px solid #fff;outline-offset:2px}[hidden]{display:none!important}
#pp{position:fixed;inset:0;display:flex;flex-direction:column;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
#pp-bar{flex:none;display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 10px}
#pp-bar button{min-width:44px;height:44px;padding:0 14px;border-radius:22px;background:#1c2130;color:#f4f6fb;font-weight:600;font-size:15px;display:flex;align-items:center;gap:8px;touch-action:none}
#pp-bar button:active,#pp-bar button.on{background:#343c55}
#pp-stage{flex:1;min-height:0;min-width:0;display:flex;align-items:center;justify-content:center;position:relative}
#pp-stage canvas{display:block;background:#000;border-radius:3px}
#pp-toast{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);width:max-content;max-width:92%;padding:8px 14px;border-radius:12px;background:#0b0d12f0;border:1px solid #3a435c;font-size:15px;opacity:0;transition:opacity .2s;pointer-events:none;text-align:center}
#pp-toast.on{opacity:1}
/* --d is the size of the direction pad and the button group: 154px times the player's own size, or what a small window leaves beside the shoulder and Start rows. */
#pp{--s:1}#pp-pad{--lr:0px;--h:min(44vh,calc(162px + 154px*var(--s)));--d:min(calc(154px*var(--s)),calc(var(--h) - var(--lr) - 54px),calc(50vw - 18px));flex:none;height:var(--h);position:relative;touch-action:none;margin:0 max(10px,calc(50% - 260px)) 8px}#pp-pad.lr{--lr:52px;--h:min(48vh,calc(162px + 154px*var(--s)))}
#pp-pad>*{position:absolute}
#pp-pad button{background:#232a3c;color:#fff;font-weight:700;border:1px solid #4a5470;touch-action:none;pointer-events:none}
#pp-pad button.on{background:var(--ac);color:var(--on);border-color:var(--ac)}
#pp-l,#pp-r{top:0;width:31%;height:44px;border-radius:14px}#pp-l{left:0}#pp-r{right:0}
#pp-dpad,#pp-face{top:calc(var(--lr) + (var(--h) - var(--lr) - 50px - var(--d)) / 2);width:var(--d);height:var(--d)}#pp-dpad{left:4px}#pp-dpad svg{width:100%;height:100%;display:block}
#pp-dpad path{fill:#232a3c;stroke:#4a5470;stroke-width:1}#pp-dpad .t{fill:#aab4cf;stroke:none}#pp-dpad .on{fill:var(--ac)}
#pp-face{right:4px}#pp-face button{position:absolute;width:40.3%;height:40.3%;border-radius:50%;font-size:20px;padding:0}
#pp-pad.lefty #pp-dpad{left:auto;right:4px}#pp-pad.lefty #pp-face{right:auto;left:4px}#pp-small{left:0;right:0;bottom:4px;display:flex;justify-content:center;gap:16px}#pp-small button{min-width:84px;height:40px;border-radius:20px;font-size:14px}
#pp[data-touch=off] #pp-pad{display:none}
.moving #pp-dpad,.moving #pp-face,.moving #pp-pad button[tabindex="0"]{outline:2px dashed #aab4cf;outline-offset:2px;border-radius:14px}.moving #pp-pad :focus-visible{outline:3px solid #fff}
#pp-bar .group{display:flex;gap:8px}#pp-bar .rec{background:#8f1d1d;color:#fff;font-variant-numeric:tabular-nums}
#pp.side #pp-bar{position:absolute;z-index:3;top:env(safe-area-inset-top);left:env(safe-area-inset-left);right:env(safe-area-inset-right);pointer-events:none}#pp.side #pp-bar button{pointer-events:auto}#pp.side #pp-bar .group{position:absolute;left:10px;top:52px;flex-direction:column;gap:4px;align-items:flex-start}#pp.side #pp-bar>[hidden]+.group{top:6px}#pp.side #pp-bar .group button{height:40px}#pp.side #pp-bar>button:last-child{margin-left:auto}
@media (orientation:landscape){#pp-pad{position:absolute;z-index:2;left:env(safe-area-inset-left);right:env(safe-area-inset-right);bottom:env(safe-area-inset-bottom);margin:0 10px 6px;--d:min(calc(154px*var(--s)),calc(100vh - 140px),178px)!important;height:min(100% - 56px,290px);pointer-events:none}
#pp-dpad,#pp-face,#pp-pad button{pointer-events:auto}#pp-pad button,#pp-dpad path{background:#0b0d12a8;fill:#0b0d12a8}#pp-dpad .t{fill:#fff}#pp-pad button.on{background:var(--ac)}#pp-dpad .on{fill:var(--ac)}
#pp-l,#pp-r{width:124px}#pp-dpad,#pp-face{top:auto;bottom:22px}#pp-small{bottom:auto;top:50px;justify-content:space-between}#pp-small button{height:36px}#pp-small button:last-child{margin-left:auto}}
#pp-start{position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;padding:24px max(20px,env(safe-area-inset-left));background:radial-gradient(120% 80% at 50% 0,#232b42 0,#0b0d12 70%);overflow:auto;touch-action:pan-y}
#pp-card{width:min(100%,420px);display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center}
#pp-poster{width:100%;max-height:44vh;object-fit:contain;border-radius:14px;image-rendering:pixelated;background:#000;box-shadow:0 18px 50px #000a}
#pp-card h1{font-size:clamp(24px,7vw,36px);line-height:1.12;overflow-wrap:anywhere}#pp-card p{color:#b9c2d8}
#pp-play{width:100%;min-height:60px;border-radius:18px;background:var(--ac);color:var(--on);font-size:21px;font-weight:750}#pp-play[disabled]{background:#2a3146;color:#d5dbea;cursor:progress}
#pp-over{min-height:44px;padding:0 18px;border-radius:14px;color:#dfe5f3;text-decoration:underline}
#pp-note.bad{color:#ffb4ab}
#pp-menu{position:fixed;inset:auto 0 0;margin:0 auto;width:min(100%,560px);max-width:none;max-height:86vh;overflow:auto;border:1px solid #333c55;border-bottom:0;border-radius:22px 22px 0 0;background:#141824;color:#f4f6fb;padding:0 16px calc(18px + env(safe-area-inset-bottom));touch-action:pan-y;overscroll-behavior:contain}
#pp-menu::backdrop{background:#05070cb3}
#pp-top{position:sticky;top:0;z-index:1;background:#141824;padding:14px 0 10px;margin:0 -2px}#pp-menu header{display:flex;justify-content:space-between;align-items:center;gap:12px}#pp-menu #pp-said{color:#f4f6fb;margin:0}#pp-menu #pp-said:not(:empty){margin-top:8px}#pp-menu h2{font-size:19px;overflow-wrap:anywhere}#pp-menu h3{font-size:14px;color:#b9c2d8;margin:16px 0 6px;font-weight:600}
#pp-menu button,#pp-menu .file{min-height:46px;padding:8px 14px;border-radius:13px;background:#262d41;font-weight:600;display:inline-flex;align-items:center;justify-content:center;text-align:center}
#pp-menu button:disabled{color:#8f9ab8;background:#1c2233;cursor:default}#pp-menu .main{background:var(--ac);color:var(--on)}#pp-menu .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(142px,1fr));gap:8px}
#pp-menu .seg{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:6px}#pp-menu .seg button{padding:8px 4px}#pp-menu [aria-pressed=true]{background:var(--ac);color:var(--on)}
#pp-menu .row{display:flex;gap:10px;align-items:center}#pp-menu input[type=range]{flex:1;min-width:0;height:44px;accent-color:var(--ac)}#pp-menu .row>span{min-width:72px}#pp-menu .row>button:first-child{flex:1}#pp-menu details>*+*{margin-top:8px}
#pp-menu label:not(.row){display:block;font-weight:600;font-size:15px}#pp-menu input[type=text],#pp-menu textarea{display:block;width:100%;min-height:44px;margin-top:4px;padding:9px 12px;border-radius:11px;border:1px solid #5a6688;background:#0b0d12;color:#f4f6fb;font-size:16px;user-select:text;-webkit-user-select:text;touch-action:auto}#pp-menu textarea{font-family:ui-monospace,Menlo,monospace;resize:vertical}
#pp-menu .slot{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid #2b3349}#pp-menu .slot img,#pp-menu .none{flex:none;width:72px;height:50px;border-radius:8px;background:#000;object-fit:contain}#pp-menu .slot div{flex:1;min-width:0;font-size:14px;overflow-wrap:anywhere}#pp-menu .slot div span{display:block;color:#cbd3e6}#pp-menu .slot button{padding:8px 12px;flex:none}
#pp-menu details{margin-top:12px;border-top:1px solid #2b3349;padding-top:8px}#pp-menu summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:600}
#pp-menu table{width:100%;border-collapse:collapse;font-size:15px}#pp-menu td,#pp-menu th{padding:5px 4px;border-top:1px solid #2b3349;text-align:left;font-weight:500}#pp-menu td{width:1%}#pp-menu td button{min-width:76px;overflow-wrap:anywhere}#pp-menu th small{display:block;color:#ffd08a;font-size:13px}#pp-menu pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12.5px/1.5 ui-monospace,Menlo,monospace;color:#cbd3e6;max-height:40vh;overflow:auto;user-select:text}#pp-menu p{color:#cbd3e6;font-size:15px;margin-top:8px}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}`;

export async function buildSingleHtml(i: SingleInput): Promise<SingleOutput> {
  const sys = coreSystem(i.system);
  if (!sys) throw new Error(`"${i.system}" games cannot be exported to one file yet.`);
  if (!i.rom.length) throw new Error('The game file is empty.');
  if (!i.core.length || !i.player) throw new Error('The emulator or the player is missing from this build.');
  const title = i.title.trim() || i.romName, accent = /^#[0-9a-f]{6}$/i.test(i.accent || '') ? i.accent! : '#7dd3fc';
  const poster = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(i.poster || '') ? i.poster! : '';
  const meta: PlayerMeta = { title, system: i.system, romName: i.romName, licence: i.licence, cheats: i.cheats || [], ...(i.autoplay ? { autoplay: true } : {}), ...(i.studio ? { studio: i.studio } : {}) };
  const [core, rom, save, state] = await Promise.all([gzip(i.core), gzip(i.rom), i.save?.length ? gzip(i.save) : null, i.state?.length ? gzip(i.state) : null]);
  const icon = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="${accent}"/><path d="M14 27h8v-8h8v8h8v8h-8v8h-8v-8h-8z" fill="${inkOn(accent)}" transform="translate(-3 1)"/><circle cx="50" cy="26" r="5.5" fill="${inkOn(accent)}"/><circle cx="43" cy="40" r="5.5" fill="${inkOn(accent)}"/></svg>`);
  const block = (id: string, d: Uint8Array | null) => (d ? `<script type="text/plain" id="${id}">${toBase64(d)}</script>\n` : '');
  const js = script(i.player), t = esc(title);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${t}</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="connect-src 'none';object-src 'none';base-uri 'none';form-action 'none'">
<meta name="theme-color" content="#0b0d12"><meta name="color-scheme" content="dark"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="${t}">
<link rel="icon" href="${esc(icon)}">
<style>:root{--ac:${accent};--on:${inkOn(accent)}}
${CSS}</style></head>
<body><main id="pp" data-touch="off"><div id="pp-stage"></div>
<section id="pp-start" aria-label="Start"><div id="pp-card"><img id="pp-poster" alt=""${poster ? ` src="${poster}"` : ' hidden'}><h1>${t}</h1><p>${esc(sys.name)}</p><button id="pp-play" type="button" disabled>Loading\u2026</button><button id="pp-over" type="button" hidden>Start from the beginning</button><p id="pp-note" role="status"><noscript>Turn on JavaScript to play this game.</noscript></p></div></section></main>
<script type="application/json" id="pp-meta">${json(meta)}</script>
${block('pp-core', core)}${block('pp-rom', rom)}${block('pp-save', save)}${block('pp-state', state)}<script>${js}</script></body></html>
`;
  const size = (s: string) => new TextEncoder().encode(s).length;
  const b64 = (d: Uint8Array | null) => (d ? Math.ceil(d.length / 3) * 4 : 0), bytes = size(html), parts: Record<string, number> = { core: b64(core), rom: b64(rom), save: b64(save), player: size(js), poster: poster.length };
  parts.page = bytes - Object.values(parts).reduce((a, n) => a + n, 0);
  return { html, bytes, parts };
}
