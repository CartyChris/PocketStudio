// The Zig core (zig/pf-core.zig) against the Rust core: same WebAssembly ABI, byte-identical results on
// every Rust fixture (patch create/apply, line diff, SEARCH finder, ROM identify/header/strings/palettes/fix),
// the same error messages, and the deploy self-test. Skips when either input is missing:
// fixtures come from `npm run test:prepare` (cargo), the wasm from `npm run build:zig` (python3 -m ziglang).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { selfTest } from '../../scripts/build-wasm.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const fx = join(root, 'tests', '.out', 'fixtures');
const wasmPath = [join(root, 'zig', 'pf-core.wasm'), join(root, '.cache', 'pf-core-zig.wasm')].find(existsSync);
const skip = !wasmPath ? 'zig wasm not built (npm run build:zig)' : !existsSync(join(fx, 'romlab.json')) ? 'rust fixtures missing (npm run test:prepare)' : false;
const SYSTEMS = ['unknown', 'nes', 'gb', 'gba', 'nds', 'n64', 'snes', 'segaMD', 'sega32x', 'segaMS', 'segaGG', 'lynx', 'atari7800', 'psx', 'psp', 'segaSaturn', 'segaCD', '3do', '3ds', 'gc', 'wii', 'ps2'];

async function core() {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
  const w = instance.exports;
  const mem = () => new Uint8Array(w.memory.buffer);
  const put = (b) => { const p = w.pf_alloc(b.length); mem().set(b, p); return [p, b.length]; };
  const take = () => mem().slice(w.pf_out_ptr(), w.pf_out_ptr() + w.pf_out_len());
  const err = () => new TextDecoder().decode(mem().slice(w.pf_err_ptr(), w.pf_err_ptr() + w.pf_err_len()));
  const call = (fn, ...args) => { const r = w[fn](...args); return r; };
  return { w, put, take, err, call };
}
const u32s = (b) => Array.from(new Uint32Array(b.buffer, b.byteOffset, b.length / 4));
const eqBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

test('passes the deploy self-test (same check that guards the Rust build)', { skip }, async () => {
  assert.equal(await selfTest(readFileSync(wasmPath)), true);
});

test('patches: create is byte-identical to Rust for IPS/UPS/BPS, and every Rust patch applies', { skip }, async () => {
  const c = await core();
  for (let i = 0; i < 5; i++) {
    const src = readFileSync(join(fx, 'c' + i + '.src')), dst = readFileSync(join(fx, 'c' + i + '.dst'));
    const [sp, sn] = c.put(src), [dp, dn] = c.put(dst);
    for (const [fmt, ext] of [[0, 'ips'], [1, 'ups'], [2, 'bps']]) {
      assert.equal(c.w.pf_create(fmt, sp, sn, dp, dn), 1, ext + ' create c' + i + ': ' + c.err());
      const mine = c.take(), rust = readFileSync(join(fx, 'c' + i + '.' + ext));
      assert.ok(eqBytes(mine, rust), ext + ' bytes differ from Rust for c' + i + ' (' + mine.length + ' vs ' + rust.length + ')');
      const [pp, pn] = c.put(rust);
      assert.equal(c.w.pf_apply(sp, sn, pp, pn), 1, ext + ' apply c' + i + ': ' + c.err());
      assert.ok(eqBytes(c.take(), dst), ext + ' apply result c' + i);
    }
  }
  assert.equal(c.w.pf_crc32(...c.put(new TextEncoder().encode('123456789'))) >>> 0, 0xcbf43926);
});

test('patches: refuses damaged patches and wrong sources with the same messages as Rust', { skip }, async () => {
  const c = await core();
  const src = readFileSync(join(fx, 'c0.src')), other = readFileSync(join(fx, 'c1.src'));
  for (const ext of ['ups', 'bps']) {
    const good = readFileSync(join(fx, 'c0.' + ext)), bad = Uint8Array.from(good); bad[bad.length >> 1] ^= 0x55;
    assert.equal(c.w.pf_apply(...c.put(src), ...c.put(bad)), 0);
    assert.match(c.err(), /corrupt|checksum/);
    assert.equal(c.w.pf_apply(...c.put(other), ...c.put(good)), 0);
    assert.match(c.err(), /different file|size does not match/);
    assert.equal(c.w.pf_out_len(), 0, 'no output after an error');
  }
  const te = new TextEncoder();
  for (const [p, msg] of [['PATCH\x00\x00', 'patch ends early'], ['nope', 'unknown patch format (expected IPS, UPS or BPS)'], ['BPS1\xff', 'not a BPS patch']]) {
    assert.equal(c.w.pf_apply(...c.put(src), ...c.put(Uint8Array.from(p, (ch) => ch.charCodeAt(0)))), 0);
    assert.equal(c.err(), msg);
  }
  // A hostile IPS record that would write past 512 MiB is refused, not allocated.
  const big = Uint8Array.from([...te.encode('PATCH'), 0xff, 0xff, 0xff, 0, 0, 0xff, 0xff, 1, ...te.encode('EOF')]);
  assert.equal(c.w.pf_apply(...c.put(src), ...c.put(big)), 1, 'a 16 MiB IPS run is allowed');
  assert.equal(c.w.pf_out_len(), 0xffffff + 0xffff);
});

test('text: line diff runs and SEARCH matches equal the Rust fixtures', { skip }, async () => {
  const c = await core();
  const cases = JSON.parse(readFileSync(join(fx, 'text.json'), 'utf8'));
  const te = new TextEncoder();
  let n = 0;
  for (const k of cases) {
    const a = te.encode(k.a), b = te.encode(k.b);
    assert.equal(c.w.pf_diff(...c.put(a), ...c.put(b)), 1);
    assert.deepEqual(u32s(c.take()), k.diff.flat(), 'diff case ' + n);
    for (const f of k.find) {
      assert.equal(c.w.pf_find(...c.put(a), ...c.put(te.encode(f.needle))), 1);
      assert.deepEqual(u32s(c.take()), f.r, 'find case ' + n + ' needle ' + JSON.stringify(f.needle).slice(0, 40));
    }
    n++;
  }
  assert.ok(n >= 80);
  // Large, entirely different inputs give up gracefully (one replace), as Rust does.
  const many = (p) => te.encode(Array.from({ length: 4000 }, (_, i) => p + i + '\n').join(''));
  assert.equal(c.w.pf_diff(...c.put(many('a')), ...c.put(many('b'))), 1);
  assert.deepEqual(u32s(c.take()), [1, 4000, 2, 4000]);
});

test('ROM lab: identify, header, strings, palettes and checksum repair equal the Rust fixtures', { skip }, async () => {
  const c = await core();
  const cases = JSON.parse(readFileSync(join(fx, 'romlab.json'), 'utf8'));
  for (const k of cases) {
    const b = readFileSync(join(fx, k.file));
    const id = c.w.pf_rom_identify(...c.put(b));
    assert.equal(SYSTEMS[id], k.id, k.file + ' identify');
    assert.equal(c.w.pf_rom_header(...c.put(b), id), 1);
    const lines = new TextDecoder().decode(c.take()).split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]);
    assert.deepEqual(lines, k.header, k.file + ' header');
    assert.equal(c.w.pf_rom_strings(...c.put(b), 4, 50), 1);
    const s = u32s(c.take()); const pairs = []; for (let i = 0; i < s.length; i += 2) pairs.push([s[i], s[i + 1]]);
    assert.deepEqual(pairs, k.strings, k.file + ' strings');
    assert.equal(c.w.pf_rom_palettes(...c.put(b), 50), 1);
    assert.deepEqual(u32s(c.take()), k.palettes, k.file + ' palettes');
    const r = c.w.pf_rom_fix(...c.put(b), id);
    assert.equal(r, k.fixed ? 2 : 1, k.file + ' fix result');
    assert.ok(eqBytes(c.take(), readFileSync(join(fx, k.file.replace('.bin', '.fixed')))), k.file + ' fixed bytes');
  }
});

test('edge cases the Rust fixtures do not reach: BPS runs of 7-9 bytes, palette brightness limits (vs the TypeScript twin)', { skip }, async () => {
  const { build } = await import('esbuild');
  const out = join(root, 'tests', '.out', 'twins.mjs');
  await build({ stdin: { contents: "export * as P from './lib/wasm/patch'; export * as R from './lib/wasm/romlab';", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
  const { P, R } = await import(out);
  const c = await core();
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 16;
  for (let t = 0; t < 40; t++) {
    const src = Uint8Array.from({ length: 600 }, rnd), dst = Uint8Array.from(src);
    for (let k = 0; k < 6; k++) { const at = rnd() % 560, len = 6 + (rnd() % 5); dst.fill(rnd() & 255, at, at + len); }
    assert.equal(c.w.pf_create(2, ...c.put(src), ...c.put(dst)), 1);
    assert.ok(eqBytes(c.take(), P.createPatch('bps', src, dst)), 'bps runs case ' + t);
  }
  for (let t = 0; t < 40; t++) {
    const b = new Uint8Array(512);
    for (let k = 0; k < 16; k++) { const lvl = (t + k) % 12; const col = (lvl & 31) | ((lvl & 31) << 5) | (((lvl + k) & 15) << 10); b[64 + k * 2] = col & 255; b[65 + k * 2] = col >> 8; }
    assert.equal(c.w.pf_rom_palettes(...c.put(b), 50), 1);
    assert.deepEqual(u32s(c.take()), R.scanPalettesTs(b, 50), 'palette case ' + t);
  }
});
