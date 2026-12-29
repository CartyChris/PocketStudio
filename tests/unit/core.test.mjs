// Unit tests (node --test). Bundles the real TypeScript modules with esbuild first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build, transform } from 'esbuild';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
mkdirSync(out, { recursive: true });
const entry = join(out, '_unit-entry.ts');
writeFileSync(entry, [
  "export * as paths from '../../lib/core/paths';",
  "export * as themes from '../../lib/core/themes';",
  "export * as prefs from '../../lib/core/prefs';",
  "export * as patch from '../../lib/wasm/patch';",
  "export * as sm from '../../lib/preview/sourcemap';",
  "export * as asm from '../../lib/preview/assemble';",
  "export * as rt from '../../lib/preview/runtimes';",
  "export * as compile from '../../lib/preview/compile';"
].join('\n'));
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'unit.mjs'), logLevel: 'warning', external: ['esbuild-wasm'] });
const L = await import(pathToFileURL(join(out, 'unit.mjs')).href);
L.compile.injectEsbuild({ transform: (code, opts) => transform(code, opts) });

const FIX = join(out, 'fixtures');
test('patch: TypeScript output is byte-identical to the Rust encoder', { skip: !existsSync(join(FIX, 'c0.src')) && 'run cargo fixtures first' }, () => {
  for (let i = 0; i < 5; i++) {
    const src = new Uint8Array(readFileSync(join(FIX, `c${i}.src`))), dst = new Uint8Array(readFileSync(join(FIX, `c${i}.dst`)));
    for (const f of ['ips', 'ups', 'bps']) {
      const rust = new Uint8Array(readFileSync(join(FIX, `c${i}.${f}`)));
      const mine = L.patch.ts[f + 'Create'](src, dst);
      assert.deepEqual(Buffer.from(mine), Buffer.from(rust), `case ${i} ${f} create`);
      assert.deepEqual(Buffer.from(L.patch.applyPatch(src, rust)), Buffer.from(dst), `case ${i} ${f} apply`);
    }
  }
});
test('patch: random round trips and hostile input', () => {
  let s = 0x2545f491;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s >>> 0; };
  for (let c = 0; c < 40; c++) {
    const n = [0, 3, 100, 4000, 20000][c % 5];
    const src = Uint8Array.from({ length: n }, () => rnd() & 255);
    const dn = c % 3 === 0 ? n + 50 : c % 3 === 1 ? Math.max(0, n - 30) : n;
    const dst = new Uint8Array(dn); dst.set(src.subarray(0, dn));
    for (let k = 0; k < 10; k++) { const p = rnd() % Math.max(1, dn); for (let j = p; j < Math.min(dn, p + (rnd() % 30)); j++) dst[j] = rnd() & 255; }
    for (const f of ['ips', 'ups', 'bps']) assert.deepEqual(Buffer.from(L.patch.applyPatch(src, L.patch.createPatch(f, src, dst))), Buffer.from(dst), `${f} n=${n} dn=${dn}`);
  }
  const src = Uint8Array.from({ length: 1000 }, (_, i) => i & 255), dst = src.slice(); dst[500] = 9;
  const bps = L.patch.createPatch('bps', src, dst); bps[10] ^= 1;
  assert.throws(() => L.patch.applyPatch(src, bps), /corrupt/);
  assert.throws(() => L.patch.applyPatch(dst, L.patch.createPatch('bps', src, dst)), /different file/);
  assert.throws(() => L.patch.applyPatch(src, new TextEncoder().encode('BPS1')), /not a BPS/);
  assert.throws(() => L.patch.applyPatch(src, new TextEncoder().encode('PATCH\x01')), /ends early/);
  assert.equal(L.patch.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('paths: normalisation and hostile names', () => {
  const { cleanPath, resolveRef, relativeFrom, looksLikeText, extOf } = L.paths;
  assert.equal(cleanPath('./src/App.tsx'), 'src/App.tsx');
  assert.equal(cleanPath('a\\b.js'), 'a/b.js');
  for (const bad of ['../x.js', 'a/../../b', '.git/config', '', 'x'.repeat(300), 'a//b', 'a/./b']) assert.equal(cleanPath(bad), '', bad);
  assert.equal(cleanPath('Build/game.wasm.br'), 'Build/game.wasm.br');
  assert.equal(resolveRef('pages/a.html', '../img/x.png?v=2#h'), 'img/x.png');
  assert.equal(resolveRef('a.html', 'https://x.com/a.js'), null);
  assert.equal(resolveRef('a.html', '../../x'), null);
  assert.equal(relativeFrom('pages/a.html', 'img/x.png'), '../img/x.png');
  assert.equal(extOf('Dockerfile'), 'dockerfile');
  assert.equal(looksLikeText(new TextEncoder().encode('héllo')), true);
  assert.equal(looksLikeText(new Uint8Array([1, 0, 2])), false);
  const cut = new TextEncoder().encode('a'.repeat(65535) + 'é');      // multi-byte char straddles the sample edge
  assert.equal(looksLikeText(cut), true);
});

function lum(hex) { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
function contrast(a, b) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
test('themes: at least 15, all readable (WCAG)', () => {
  const T = L.themes.THEMES;
  assert.ok(T.length >= 15, 'theme count ' + T.length);
  assert.equal(new Set(T.map((t) => t.id)).size, T.length, 'unique ids');
  for (const t of T) {
    assert.ok(contrast(t.text, t.panel) >= 7, `${t.id} text/panel ${contrast(t.text, t.panel).toFixed(2)}`);
    assert.ok(contrast(t.muted, t.panel) >= 4.5, `${t.id} muted/panel ${contrast(t.muted, t.panel).toFixed(2)}`);
    for (const k of ['kw', 'str', 'num', 'fn', 'prop', 'type', 'tag']) assert.ok(contrast(t[k], t.panel) >= 3, `${t.id} ${k} ${contrast(t[k], t.panel).toFixed(2)}`);
    assert.ok(contrast(t.com, t.panel) >= 2.4, `${t.id} comment ${contrast(t.com, t.panel).toFixed(2)}`);
  }
});

test('prefs: hostile stored values are sanitised', () => {
  const p = L.prefs.sanitize({ theme: '<script>', accent: 'red;}', edTab: 9, aiModel: 'x"onload=1', editor: 'vim', uiSize: '15', autoRun: 'yes' });
  assert.equal(p.theme, 'midnight'); assert.equal(p.accent, ''); assert.equal(p.edTab, 2); assert.equal(p.aiModel, '~anthropic/claude-sonnet-latest');
  assert.equal(p.editor, 'auto'); assert.equal(p.uiSize, 15); assert.equal(p.autoRun, false);
  assert.equal(L.prefs.sanitize({ aiModel: 'moonshotai/kimi-k2:free' }).aiModel, 'moonshotai/kimi-k2:free');
});

test('sourcemap: maps esbuild output back to source lines', async () => {
  const src = 'type A = { x: number };\n\nfunction f(a: A): number {\n  const z: string = "q";\n  return a.x + (z as any).boom.y;\n}\nf({ x: 1 });\n';
  const r = await transform(src, { loader: 'ts', sourcemap: 'external', sourcefile: 'f.ts' });
  const map = new L.sm.SourceMap(JSON.parse(r.map));
  const genLine = r.code.split('\n').findIndex((l) => l.includes('.boom')) + 1;
  assert.equal(map.original(genLine, 1).line, 5);
  assert.deepEqual(L.sm.decodeVlq('AAgBC'), [0, 0, 16, 1]);
});

test('assembler: real-parser import rewriting and npm pinning', async () => {
  const files = {
    'package.json': JSON.stringify({ dependencies: { react: '^19.1.0', 'react-dom': '19.1.0', lodash: 'latest' } }),
    'index.html': '<!doctype html><html><head></head><body><script type="module" src="./src/main.js"></script></body></html>',
    'src/main.js': "import a from './a';\nimport _ from 'lodash';\nconst s = \"import x from './nope.js'\";\n// import y from './also-nope.js'\nimport('./lazy.js');\nexport { a };\n",
    'src/a.ts': 'export default 1 as number;',
    'src/lazy.js': 'export const z = 1;'
  };
  const r = await L.asm.assemble({ files, mode: 'preview', vendor: 'http://x/vendor/', getBlob: async () => undefined });
  const main = r.files['@m/src/main.js'].text;
  assert.match(main, /from "@pf\/src\/a\.ts"/);
  assert.match(main, /import\("@pf\/src\/lazy\.js"\)/);
  assert.match(main, /'\.\/nope\.js'/, 'string literal untouched');
  assert.match(main, /also-nope/, 'comment untouched');
  assert.ok(!r.notes.some((n) => /nope/.test(n)), 'no false missing-import notes');
  assert.equal(r.imports.lodash, 'https://esm.sh/lodash?deps=react@^19.1.0,react-dom@19.1.0');
  assert.match(r.files['@m/src/a.ts'].text, /a_default = 1[\s\S]*as default/);
  assert.match(r.html, /<base href="https:\/\/pocketforge\.invalid\/">/);
  assert.equal(L.asm.splitBare('@scope/pkg/sub/x.js').name, '@scope/pkg');
});

test('assembler: React alone is handed over from this site, in the preview and in an export; anything else moves it to the CDN', async () => {
  const real = globalThis.fetch; globalThis.fetch = async (u) => new Response(/core\.js$/.test(u) ? 'export const React = {};' : "import { React } from './core.js';");
  const run = (js, mode = 'preview', more = {}, html = '') => L.asm.assemble({ files: { 'index.html': html + '<script type="module" src="m.js"></script>', 'm.js': js, ...more }, mode, vendor: 'http://x/vendor/', getBlob: async () => undefined });
  const two = "import { useState } from 'react';\nimport { createRoot } from 'react-dom/client';\n";
  try {
    for (const mode of ['preview', 'export']) {
      const r = await run(two, mode);
      assert.equal(r.imports.react, '__PFURL__(@npm/react.js)'); assert.equal(r.imports['react-dom/client'], '__PFURL__(@npm/react-dom-client.js)');
      assert.match(r.files['@npm/react.js'].text, /from '__PFURL__\(@npm\/core\.js\)'/); assert.ok(r.files['@npm/core.js']);
      assert.ok(!/esm\.sh/.test(r.html)); assert.equal(r.cfg.packages, undefined);
    }
    for (const r of [await run(two + "import 'zustand';"), await run(two + "import 'https://esm.sh/zustand';"), await run(two + "import 'x/x.css';"), await run(two, 'preview', { 'package.json': '{"dependencies":{"react":"^18.0.0"}}' }), await run(two, 'preview', {}, '<script type="importmap">{"imports":{"react":"https://esm.sh/react@18"}}</script>')]) {
      assert.match(r.imports.react, /^https:\/\/esm\.sh\/react/); assert.ok(!r.files['@npm/core.js']);
    }
    globalThis.fetch = async () => new Response('', { status: 404 });
    assert.match((await L.asm.assemble({ files: { 'index.html': '<script type="module">import "react";</script>' }, mode: 'preview', vendor: 'http://none/', getBlob: async () => undefined })).imports.react, /^https:\/\/esm\.sh\/react/, 'without the files, the CDN');
  } finally { globalThis.fetch = real; }
});

test('assembler: Node built-ins and missing files produce clear notes', async () => {
  const files = { 'index.html': '<script type="module">import fs from "fs";\nimport x from "./missing.js";</script><img src="nope.png">' };
  const r = await L.asm.assemble({ files, mode: 'preview', vendor: 'http://x/', getBlob: async () => undefined });
  assert.ok(r.notes.some((n) => /Node module "fs"/.test(n)));
  assert.ok(r.notes.some((n) => /missing\.js/.test(n)));
  assert.ok(r.notes.some((n) => /nope\.png/.test(n)));
});

test('runtimes: detection covers many project kinds', () => {
  const d = (files, chosen) => L.rt.detectTarget(files, chosen).kind;
  assert.equal(d({ 'index.html': '' }), 'web');
  assert.equal(d({ 'src/main.tsx': '', 'package.json': '{"dependencies":{"react":"19"}}' }), 'app');
  assert.equal(d({ 'package.json': '{"dependencies":{"next":"16"}}', 'app/page.tsx': '' }), 'server');
  assert.equal(d({ 'main.py': '' }), 'python');
  assert.equal(d({ 'game.gba': '' }), 'emulator');
  assert.equal(d({ 'README.md': '' }), 'markdown');
  assert.equal(d({ 'Cargo.toml': '', 'src/main.rs': '' }), 'server');
  assert.equal(d({ 'a.png': '' }), 'media');
  assert.equal(d({ 'x.gb': '', 'index.html': '' }, 'x.gb'), 'emulator');
  assert.equal(L.rt.detectTarget({ 'r.sfc': '' }).core, 'snes9x');
  assert.equal(L.rt.detectTarget({ 'r.sfc': '' }).system, 'snes');
});

test('wasm ABI glue: deploy self-test and patch.ts engine path (C stub with the same exports)', async () => {
  const stubPath = join(out, 'abi-stub.wasm');
  if (!existsSync(stubPath)) return;                       // built by: clang --target=wasm32 (see tests/abi/stub.c)
  const bytes = readFileSync(stubPath);
  const { selfTest } = await import(pathToFileURL(join(root, 'scripts', 'build-wasm.mjs')).href);
  // The stub passes the patch checks; its fixed diff output must be caught by the text checks,
  // which proves the deploy self-test rejects a core that computes wrong diffs.
  await assert.rejects(selfTest(bytes), /diff mismatch: 0,1,2,3/);
  // Drive lib/wasm/patch.ts through its WebAssembly path.
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(bytes, { status: 200 });
  try { assert.equal(await L.patch.loadCore('stub://pf-core.wasm'), 'rust-wasm'); } finally { globalThis.fetch = origFetch; }
  const rom = Uint8Array.from([1, 2, 3, 4]);
  const p = L.patch.createPatch('bps', rom, Uint8Array.from([9, 9]));
  assert.deepEqual(Array.from(p), [9, 9], 'create goes through wasm memory and back');
  const okBps = Uint8Array.from([0x42, 0x50, 0x53, 0x31, 5, 6]);   // "BPS1.." passes detection; stub echoes it
  assert.deepEqual(Array.from(L.patch.applyPatch(rom, okBps)), Array.from(okBps));
  // Large buffers force linear-memory growth between allocations.
  const big = new Uint8Array(3 * 1024 * 1024); big.set([0x42, 0x50, 0x53, 0x31]); big[big.length - 1] = 77;
  const r = L.patch.applyPatch(new Uint8Array(2 * 1024 * 1024), big);
  assert.equal(r.length, big.length); assert.equal(r[r.length - 1], 77);
  // Error strings come back from wasm memory.
  const bad = Uint8Array.from([0x50, 0x41, 0x54, 0x43, 0x48, 0x58]);   // "PATCHX": detected as IPS; stub rejects a trailing 'X'
  assert.throws(() => L.patch.applyPatch(rom, bad), /stub: rejected patch/);
});
