// Game-engine support: engine detection, Unity .data / Godot .pck read-write, MD5, and the hand-assembled WASI sample.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
async function load(name) {
  const out = join(root, 'tests', '.out', name + '.mjs');
  await build({ stdin: { contents: `export * from './lib/engines/${name}'`, resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
  return import(out);
}
const { md5, hex, parsePack, buildPack, sniffPack, looksText } = await load('packs');
const { detectEngine, packFiles } = await load('detect');
const { helloWasm } = await load('samples');
const enc = (s) => new TextEncoder().encode(s);
const eqb = (a, b) => Buffer.from(a).equals(Buffer.from(b));

test('md5 matches known vectors and node:crypto on random sizes (incl. block edges)', () => {
  assert.equal(hex(md5(enc(''))), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(hex(md5(enc('abc'))), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(hex(md5(enc('The quick brown fox jumps over the lazy dog'))), '9e107d9d372bb6826bd81d3542a419d6');
  for (const n of [1, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 70001]) { const b = randomBytes(n); assert.equal(hex(md5(b)), createHash('md5').update(b).digest('hex'), 'size ' + n); }
});

test('hand-assembled WASI module is valid, prints its message and exits with its code', async () => {
  const bytes = helloWasm('Hello, WASI!\n', 7);
  assert.ok(WebAssembly.validate(bytes));
  let said = '', exit = null; let mem;
  const mod = await WebAssembly.instantiate(bytes, { wasi_snapshot_preview1: {
    fd_write: (fd, iov, n, pw) => { const v = new DataView(mem.buffer); const p = v.getUint32(iov, true), l = v.getUint32(iov + 4, true); said += `${fd}:` + new TextDecoder().decode(new Uint8Array(mem.buffer, p, l)); v.setUint32(pw, l, true); return 0; },
    proc_exit: (c) => { exit = c; } } });
  mem = mod.instance.exports.memory; mod.instance.exports._start();
  assert.equal(said, '1:Hello, WASI!\n'); assert.equal(exit, 7);
});

const unityFiles = { 'index.html': '<script>createUnityInstance(canvas, {dataUrl:"Build/g.data.br"})</script>', 'Build/g.loader.js': 'x', 'Build/g.data.br': { bin: true, id: 'a', size: 1, mime: '' }, 'Build/g.wasm.br': { bin: true, id: 'b', size: 1, mime: '' }, 'StreamingAssets/level.json': '{}' };
test('detects Unity, Godot 4 (single and multi thread), Godot 3, Macroquad, Bevy, bare wasm, and nothing', () => {
  const u = detectEngine(unityFiles); assert.equal(u.id, 'unity'); assert.equal(u.entry, 'index.html'); assert.match(u.version, /2020/); assert.ok(u.facts.some((f) => /StreamingAssets/.test(f)));
  assert.deepEqual(u.packs, ['Build/g.data.br']);
  const bin = { bin: true, id: 'c', size: 1, mime: '' };
  const g43 = detectEngine({ 'index.html': 'const GODOT_THREADS_ENABLED = false; const GODOT_CONFIG = {"gdextensionLibs":[]}; new Engine(GODOT_CONFIG)', 'index.pck': bin, 'index.wasm': bin });
  assert.equal(g43.id, 'godot'); assert.ok(!g43.needsThreads); assert.deepEqual(g43.packs, ['index.pck']);
  const gT = detectEngine({ 'index.html': 'const GODOT_THREADS_ENABLED = true; const GODOT_CONFIG = {"gdextensionLibs":[]}; new Engine(GODOT_CONFIG)', 'index.pck': bin });
  assert.equal(gT.needsThreads, true); assert.match(gT.threadHelp, /Thread Support/);
  const g42 = detectEngine({ 'index.html': 'const GODOT_CONFIG = {"gdextensionLibs":[],"executable":"index"}; new Engine(GODOT_CONFIG)', 'index.pck': bin });
  assert.equal(g42.needsThreads, true); assert.match(g42.threadHelp, /4\.0 to 4\.2/);
  const g3 = detectEngine({ 'index.html': 'var GODOT_CONFIG = {"executable":"game"}; new Engine(GODOT_CONFIG)', 'game.pck': bin });
  assert.equal(g3.id, 'godot'); assert.ok(!g3.needsThreads); assert.match(g3.version, /3/);
  assert.equal(detectEngine({ 'index.html': '<script src="mq_js_bundle.js"></script><script>load("game.wasm")</script>', 'game.wasm': bin }).id, 'macroquad');
  assert.equal(detectEngine({ 'index.html': 'import init from "./bevy_game.js"', 'bevy_game.js': 'let wasm = __wbindgen_x; bevy', 'bevy_game_bg.wasm': bin }).id, 'bevy');
  assert.equal(detectEngine({ 'hello.wasm': bin }).id, 'wasm');
  assert.equal(detectEngine({ 'index.html': '<p>hi</p>' }), null);
});

test('Unity .data: build -> parse round trip, replace an entry, rebuilt pack is stable', () => {
  const entries = [{ path: 'data.unity3d', data: randomBytes(1000) }, { path: 'StreamingAssets/level.json', data: enc('{"hp":3}') }, { path: 'empty.bin', data: new Uint8Array(0) }];
  const bytes = buildPack({ kind: 'unity', version: '', entries });
  assert.equal(sniffPack(bytes), 'unity');
  const p = parsePack(bytes);
  assert.deepEqual(p.entries.map((e) => [e.path, e.data.length]), [['data.unity3d', 1000], ['StreamingAssets/level.json', 8], ['empty.bin', 0]]);
  p.entries[1] = { path: 'StreamingAssets/level.json', data: enc('{"hp":99,"note":"modded"}') };
  const b2 = buildPack(p), p2 = parsePack(b2);
  assert.equal(new TextDecoder().decode(p2.entries[1].data), '{"hp":99,"note":"modded"}');
  assert.ok(eqb(p2.entries[0].data, entries[0].data));
  assert.deepEqual(buildPack(parsePack(b2)), b2, 'parse then build gives the same bytes');
});

// An independent writer for Godot packs, straight from the format description, so the parser is checked against something it did not produce.
function godotRef(format, files, { relative = false } = {}) {
  const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); return b; };
  const u64 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); return b; };
  const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
  const reserved = new Uint8Array(64);
  const names = files.map(([p]) => { const e = enc(p), padded = new Uint8Array((e.length + 3) & ~3); padded.set(e); return { len: e.length, padded }; });
  const dirLen = 4 + names.reduce((n, x) => n + 4 + x.padded.length + 32 + (format >= 2 ? 4 : 0), 0);
  const headLen = format === 1 || format === 0 ? 20 + 64 : format === 2 ? 20 + 12 + 64 : 20 + 12 + 8 + 64;
  const fileBase = format >= 2 && relative ? headLen + (format === 3 ? 0 : dirLen) : 0;
  let data = format === 3 ? headLen : headLen + dirLen; const dirOffset = format === 3 ? headLen + files.reduce((n, [, d]) => n + d.length, 0) : 0;
  const head = [u32(0x43504447), u32(format), u32(4), u32(format === 3 ? 4 : 3), u32(0)];
  if (format >= 2) head.push(u32(relative ? 2 : 0), u64(fileBase));
  if (format === 3) head.push(u64(dirOffset));
  head.push(reserved);
  const dir = [u32(files.length)]; const blobs = [];
  files.forEach(([, d], i) => { dir.push(u32(names[i].len), names[i].padded, u64(data - fileBase), u64(d.length), new Uint8Array(createHash('md5').update(d).digest()), ...(format >= 2 ? [u32(0)] : [])); blobs.push(d); data += d.length; });
  return format === 3 ? cat(...head, ...blobs, ...dir) : cat(...head, ...dir, ...blobs);
}
const gfiles = [['res://project.binary', randomBytes(300)], ['res://data/levels.json', enc('{"level":1}')], ['res://icon.png', randomBytes(70)]];
for (const [format, rel] of [[1, false], [2, false], [2, true], [3, false], [3, true]]) {
  test(`Godot .pck format ${format}${rel ? ' (relative offsets)' : ''}: parsed from an independent writer, edited, rebuilt, re-read`, () => {
    const ref = godotRef(format, gfiles, { relative: rel });
    assert.equal(sniffPack(ref), 'godot');
    const p = parsePack(ref);
    assert.deepEqual(p.entries.map((e) => e.path), gfiles.map(([n]) => n));
    p.entries.forEach((e, i) => assert.ok(eqb(e.data, gfiles[i][1]), 'entry ' + i));
    p.entries[1] = { path: 'res://data/levels.json', data: enc('{"level":99,"modded":true}') };
    p.entries.push({ path: 'res://extra/new.txt', data: enc('added') });
    const out = buildPack(p), q = parsePack(out);
    assert.equal(q.entries.length, 4);
    assert.equal(new TextDecoder().decode(q.entries[1].data), '{"level":99,"modded":true}');
    assert.equal(new TextDecoder().decode(q.entries[3].data), 'added');
    assert.ok(eqb(q.entries[0].data, gfiles[0][1]));   // parsePack verified every stored MD5 of the rebuilt file
  });
}

test('damaged packs are refused instead of half-read', () => {
  const ref = godotRef(2, gfiles);
  const bad = ref.slice(); bad[bad.length - 10] ^= 0xff;                       // flip a byte inside the last file: checksum no longer matches
  assert.throws(() => parsePack(bad), /checksums do not match|not a pack/);
  assert.throws(() => parsePack(ref.slice(0, 120)), /cut off|outside|bad path|checksums/);
  assert.throws(() => parsePack(enc('definitely not a pack file')), /Not a Unity/);
  const u = buildPack({ kind: 'unity', version: '', entries: [{ path: 'a', data: enc('x') }] });
  assert.throws(() => parsePack(u.slice(0, 30)), /Unity data/);
  const enc1 = godotRef(2, gfiles); new DataView(enc1.buffer).setUint32(20, 1, true);   // "encrypted" flag
  assert.throws(() => parsePack(enc1), /encrypted/);
});

test('looksText and packFiles', () => {
  assert.ok(looksText(enc('{"a":1}\n'))); assert.ok(!looksText(randomBytes(200).map((x) => x | 1 ? 0 : x)));
  assert.deepEqual(packFiles({ 'Build/a.data.gz': 'x', 'index.pck': 'x', 'notes.data': 'x', 'Build/b.wasm': 'x' }), ['Build/a.data.gz', 'index.pck']);
});
