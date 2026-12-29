/* The page that hosts EmulatorJS inside the sandboxed preview. Project files are
   referenced as __PFURL__(path) and become blob: URLs in the frame. Saves go back
   to the studio over postMessage, so they live in the project (saves/ folder). */
import { fileMark } from '../core/paths';
import type { PageOpts } from './prepare';

const STYLE = '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:dark}html,body{margin:0;height:100%;background:#000;color:#e7eaf3;font:15px/1.5 system-ui,sans-serif}#game{width:100%;height:100%}</style>';
const url = (p?: string) => (p ? fileMark(p) : undefined);

function boot(o: { core: string; saveKey: string; state?: string; srm?: string; threads: boolean; stored?: boolean }) {
  var w: any = window, MARK = 'pf-bridge-v3', last: Uint8Array | null = null;
  function post(kind: string, data: Uint8Array) {
    try { var copy = data.slice(); w.parent.postMessage({ __pf: MARK, type: 'emu-save', kind: kind, game: o.saveKey, data: copy.buffer }, '*', [copy.buffer]); } catch (e) { console.warn('Could not hand the save to the studio: ' + e); }
  }
  // EmulatorJS logs every missing menu translation; keep the studio console readable.
  var log0 = console.log.bind(console);
  console.log = function () { var a = arguments[0]; if (typeof a === 'string' && /^(Translation not found|Loading language)/.test(a)) return; log0.apply(null, arguments as any); };
  var warn0 = console.warn.bind(console);
  console.warn = function () { var a = arguments[0]; if (typeof a === 'string' && /^Could not fetch core report JSON/.test(a)) return; warn0.apply(null, arguments as any); };
  // It also asks for a screen wake lock, which browsers may refuse (background tab, policy). That is harmless.
  var wl: any = (navigator as any).wakeLock;
  if (wl && typeof wl.request === 'function') { var req = wl.request.bind(wl); wl.request = function (t: string) { return req(t).catch(function () { return { released: true, release: function () { return Promise.resolve(); }, addEventListener: function () {}, removeEventListener: function () {} }; }); }; }
  // Safari throws when a framed page asks for game controllers without permission, and EmulatorJS then never starts.
  try { if (navigator.getGamepads) navigator.getGamepads(); } catch (e) { try { Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: function () { return []; } }); } catch (x) { /* locked */ } }
  // It shows its touch buttons only when maxTouchPoints is above 0. Some touch browsers report 0 (WebViews, privacy settings): believe the pointer type and touch events too.
  try { if (!navigator.maxTouchPoints && ('ontouchstart' in w || w.matchMedia('(any-pointer: coarse)').matches)) Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 1 }); } catch (e) { /* locked */ }
  // EmulatorJS asks which video formats it could record before it starts a game. A browser without a recorder (older iPhones, Lockdown Mode) must still play.
  if (typeof w.MediaRecorder === 'undefined') { w.MediaRecorder = function () { throw new Error('This browser cannot record video.'); }; w.MediaRecorder.isTypeSupported = function () { return false; }; }
  // Claude artifact: the stock 7z/zip extractors build code with eval(), which the artifact's security policy
  // may refuse. The artifact build stores cores as uncompressed zips, read here without eval; anything else
  // still goes to the stock extractors.
  if (o.stored) {
    var readStored = function (d: Uint8Array): Record<string, Uint8Array> | null {
      if (!d || d.length < 22 || d[0] !== 0x50 || d[1] !== 0x4b) return null;
      var dv = new DataView(d.buffer, d.byteOffset, d.byteLength), e = -1, i: number;
      for (i = d.length - 22; i >= Math.max(0, d.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
      if (e < 0) return null;
      var n = dv.getUint16(e + 10, true), off = dv.getUint32(e + 16, true), out: Record<string, Uint8Array> = {}, dec = new TextDecoder();
      for (var k = 0; k < n; k++) {
        if (dv.getUint32(off, true) !== 0x02014b50 || dv.getUint16(off + 10, true) !== 0) return null;   // only stored entries
        var size = dv.getUint32(off + 24, true), nl = dv.getUint16(off + 28, true), xl = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lo = dv.getUint32(off + 42, true);
        var name = dec.decode(d.subarray(off + 46, off + 46 + nl));
        var start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
        if (name.charAt(name.length - 1) !== '/') out[name] = d.slice(start, start + size);
        off += 46 + nl + xl + cl;
      }
      return out;
    };
    var Cls: any;
    try {
      Object.defineProperty(w, 'EJS_COMPRESSION', { configurable: true, get: function () { return Cls; }, set: function (v: any) {
        Cls = v;
        var orig = v.prototype.decompress;
        v.prototype.decompress = function (data: Uint8Array, updateMsg: unknown, cb: unknown) {
          var files: Record<string, Uint8Array> | null = null;
          try { files = readStored(data); } catch (err) { files = null; }
          if (!files) return orig.call(this, data, updateMsg, cb);
          if (typeof cb === 'function') { var flags: Record<string, boolean> = {}; for (var f in files) { (cb as (n: string, b: Uint8Array) => void)(f, files[f]); flags[f] = true; } return Promise.resolve(flags); }
          return Promise.resolve(files);
        };
      } });
    } catch (err) { /* keep the stock extractors */ }
  }
  // EmulatorJS tidies up its file system when the page goes away and trips over folders that never existed. The game is over by then: not an error to show.
  var leaving = false; addEventListener('beforeunload', function () { leaving = true; }); addEventListener('error', function (e) { if (leaving) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  // Browsers keep sound off until the first tap inside the game. The emulators time themselves by the sound clock, so they would stand
  // still on a black screen until then. While sound is off the clock runs on by itself and nothing is played; the first tap turns sound on.
  var Ctx: any = w.BaseAudioContext || w.AudioContext || w.webkitAudioContext, Src: any = w.AudioBufferSourceNode, clock = Ctx && Object.getOwnPropertyDescriptor(Ctx.prototype, 'currentTime'), contexts: any[] = [];
  if (clock && clock.get && clock.configurable && Src) {
    var off = function (c: any) { return c.state !== 'running' && c.state !== 'closed'; };
    Object.defineProperty(Ctx.prototype, 'currentTime', { configurable: true, enumerable: true, get: function (this: any) {
      var now = performance.now() / 1000, real = clock!.get!.call(this);
      if (contexts.indexOf(this) < 0) contexts.push(this);
      if (off(this)) { if (this.__at !== undefined) this.__ahead = (this.__ahead || 0) + now - this.__at; this.__at = now; } else this.__at = undefined;
      return real + (this.__ahead || 0);
    } });
    var start0 = Src.prototype.start, stop0 = Src.prototype.stop;
    Src.prototype.start = function (this: any) {
      if (off(this.context)) { this.__silent = true; return; }
      var a = Array.prototype.slice.call(arguments); if (a[0]) a[0] = Math.max(0, a[0] - (this.context.__ahead || 0));
      return start0.apply(this, a);
    };
    Src.prototype.stop = function (this: any) { if (!this.__silent) return stop0.apply(this, arguments); };
    var pill: any = null;
    setInterval(function () {
      var silent = contexts.length > 0 && contexts.every(off);
      if (silent && !pill) { pill = document.createElement('div'); pill.setAttribute('role', 'status'); pill.textContent = 'Tap the game for sound'; pill.style.cssText = 'position:fixed;z-index:9;left:50%;top:12px;transform:translateX(-50%);padding:8px 14px;border-radius:99px;background:rgba(0,0,0,.82);color:#fff;font:600 14px system-ui,sans-serif;white-space:nowrap;pointer-events:none'; document.body.appendChild(pill); }
      else if (!silent && pill) { pill.remove(); pill = null; }
    }, 400);
    // EmulatorJS covers the game with a "resume" button on iPhones for the same reason; it is not needed any more.
    var Player: any; Object.defineProperty(w, 'EmulatorJS', { configurable: true, get: function () { return Player; }, set: function (v: any) { Player = v; try { v.prototype.checkStarted = function () {}; } catch (e) { /* another build */ } } });
  }
  // Threaded cores (PSP, DOS) need SharedArrayBuffer, which the studio provides through cross-origin isolation.
  w.EJS_threads = o.threads && typeof SharedArrayBuffer === 'function';
  if (o.threads && !w.EJS_threads) console.warn('This system needs threads (SharedArrayBuffer). Open PocketStudio directly (not inside another site) in Chrome, Edge or Firefox.');
  w.EJS_onSaveState = function (e: any) { last = new Uint8Array(e.state); post('state', last); w.EJS_emulator && w.EJS_emulator.displayMessage && w.EJS_emulator.displayMessage('SAVED TO PROJECT'); };
  w.EJS_onLoadState = function () {
    var emu = w.EJS_emulator;
    if (last) { emu.gameManager.loadState(last); return; }
    if (w.__pfState) fetch(w.__pfState).then(function (r) { return r.arrayBuffer(); }).then(function (b) { emu.gameManager.loadState(new Uint8Array(b)); });
    else emu.displayMessage && emu.displayMessage('NO SAVE STATE YET');
  };
  w.EJS_onSaveSave = function (e: any) { post('save', new Uint8Array(e.save)); };
  w.EJS_onGameStart = function () {
    console.log('Emulator started: ' + o.core);
    if (w.__pfSrm) {
      fetch(w.__pfSrm).then(function (r) { return r.arrayBuffer(); }).then(function (b) {
        var gm = w.EJS_emulator.gameManager, path = gm.getSaveFilePath();
        try { gm.writeFile(path, new Uint8Array(b)); gm.loadSaveFiles(); console.log('Loaded in-game save'); } catch (err) { console.warn('In-game save not loaded: ' + err); }
      });
    }
  };
}

export function emulatorHtml(o: PageOpts): string {
  const cfg: Record<string, unknown> = {
    EJS_player: '#game', EJS_core: o.core, EJS_gameUrl: url(o.game), EJS_gameName: o.gameName,
    EJS_pathtodata: o.dataPath, EJS_startOnLoaded: true, EJS_color: '#5eead4', EJS_backgroundColor: '#000000',
    EJS_disableDatabases: true, EJS_disableLocalStorage: true, EJS_defaultOptions: { 'save-state-location': 'download' }
  };
  if (o.bios) cfg.EJS_biosUrl = url(o.bios);
  if (o.state) cfg.EJS_loadStateURL = url(o.state);
  if (o.cheats.length) cfg.EJS_cheats = o.cheats;
  if (o.paths && Object.keys(o.paths).length) {
    cfg.EJS_paths = Object.fromEntries(Object.entries(o.paths).map(([k, v]) => [k, url(v)]));
    cfg.EJS_disableAutoLang = false;      // English UI built in; no language file to fetch
  }
  const assign = Object.keys(cfg).map((k) => 'window.' + k + '=' + JSON.stringify(cfg[k]).replace(/</g, '\\u003c') + ';').join('') +
    (o.state ? 'window.__pfState=' + JSON.stringify(url(o.state)) + ';' : '') + (o.srm ? 'window.__pfSrm=' + JSON.stringify(url(o.srm)) + ';' : '');
  const bootArgs = JSON.stringify({ core: o.core, saveKey: o.saveKey, state: o.state, srm: o.srm, threads: o.threads, stored: !!(o.paths && Object.keys(o.paths).length) });
  return '<!doctype html><html><head>' + STYLE + '</head><body><div id="game"></div>' +
    '<script>' + assign + '(' + boot.toString() + ')(' + bootArgs + ');<\/script>' +
    '<script src="' + (o.loader ? url(o.loader) : o.dataPath + 'loader.js') + '"><\/script></body></html>';
}
