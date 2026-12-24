// Boots a ROM in the real self-hosted EmulatorJS core in headless Chromium and returns frames as the core drew them.
// Needs public/vendor/emulatorjs with the cores (PF_EMU_CORES=… npm run build, or node scripts/build-assets.mjs).
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const vendor = join(root, 'public', 'vendor', 'emulatorjs');
export const hasCore = (c) => existsSync(join(vendor, 'cores', c + '-legacy-wasm.data')) || existsSync(join(vendor, 'cores', c + '-wasm.data'));

/** Bundles a TypeScript module from lib/ for use in Node. */
export async function load(path) {
  const out = join(root, 'tests', '.out', path.replace(/\W+/g, '-') + '.mjs');
  mkdirSync(dirname(out), { recursive: true });
  await build({ stdin: { contents: `export * from './${path}'`, resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
  return import(pathToFileURL(out));
}

const roms = new Map();
export async function startEmulator() {
  const server = createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (url.startsWith('/play/')) {
      const [, , core, file] = url.split('/');
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(`<!doctype html><div id="game" style="width:640px;height:480px"></div><script>EJS_player="#game";EJS_core="${core}";EJS_gameUrl="/rom/${file}";EJS_pathtodata="/ejs/";EJS_startOnLoaded=true;EJS_disableDatabases=true;EJS_disableLocalStorage=true;EJS_onGameStart=()=>{window.started=true};</script><script src="/ejs/loader.js"></script>`);
    }
    if (url.startsWith('/rom/') && roms.has(url.slice(5))) return res.end(Buffer.from(roms.get(url.slice(5))));
    const p = url.startsWith('/ejs/') ? join(vendor, url.slice(5)) : '';
    if (!p || p.includes('..') || !existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': { '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm' }[extname(p)] || 'application/octet-stream' });
    createReadStream(p).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const base = 'http://localhost:' + server.address().port;
  let n = 0;
  return {
    async boot(rom, core, ext) {
      const file = 'r' + ++n + '.' + ext; roms.set(file, rom);
      const context = await browser.newContext({ viewport: { width: 700, height: 520 } }), page = await context.newPage(), logs = [];
      page.on('console', (m) => logs.push(m.text())); page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));
      await page.goto(base + '/play/' + core + '/' + file);
      try { await page.waitForFunction(() => window.started && window.EJS_emulator?.gameManager, null, { timeout: 45000 }); }
      catch { throw new Error(core + ' did not start: ' + logs.slice(-12).join(' | ')); }
      await page.waitForTimeout(1500);
      return {
        logs, page,
        /** The core's own framebuffer: {w, h, data (RGBA), png} */
        async frame() {
          return page.evaluate(async () => {
            const png = await window.EJS_emulator.gameManager.screenshot();
            const bmp = await createImageBitmap(new Blob([png], { type: 'image/png' }));
            const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
            const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
            return { w: bmp.width, h: bmp.height, data: Array.from(g.getImageData(0, 0, c.width, c.height).data), url: c.toDataURL('image/png') };
          });
        },
        async hold(button, ms = 200) { await page.evaluate(async ([b, t]) => { const g = window.EJS_emulator.gameManager; g.simulateInput(0, b, 1); await new Promise((r) => setTimeout(r, t)); g.simulateInput(0, b, 0); }, [button, ms]); await page.waitForTimeout(250); },
        frames: () => page.evaluate(() => window.EJS_emulator.gameManager.getFrameNum()),
        close: () => context.close()
      };
    },
    async close() { await browser.close(); server.close(); }
  };
}
/** RetroPad button numbers. */
export const PAD = { b: 0, y: 1, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, a: 8, x: 9, l: 10, r: 11 };
export const colors = (f) => { const s = new Map(); for (let i = 0; i < f.data.length; i += 4) { const k = (f.data[i] << 16) | (f.data[i + 1] << 8) | f.data[i + 2]; s.set(k, (s.get(k) || 0) + 1); } return s; };
export const differing = (a, b) => { let n = 0; for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) n++; return n; };
