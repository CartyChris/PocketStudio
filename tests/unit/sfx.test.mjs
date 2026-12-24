// Sound Lab engine (lib/audio/sfx.ts): valid WAV files, audible and bounded audio for every preset,
// determinism, and mutate staying in range.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'sfx.mjs');
await build({ stdin: { contents: "export * from './lib/audio/sfx'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const S = await import(out);
const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);

test('WAV header fields and sizes are correct', () => {
  const samples = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 10));
  const w = S.encodeWav(samples, 22050), v = new DataView(w.buffer);
  const str = (o, n) => String.fromCharCode(...w.slice(o, o + n));
  assert.equal(str(0, 4), 'RIFF'); assert.equal(str(8, 4), 'WAVE'); assert.equal(str(12, 4), 'fmt '); assert.equal(str(36, 4), 'data');
  assert.equal(w.length, 44 + 2000);
  assert.equal(v.getUint32(4, true), w.length - 8);
  assert.equal(v.getUint16(20, true), 1, 'PCM'); assert.equal(v.getUint16(22, true), 1, 'mono');
  assert.equal(v.getUint32(24, true), 22050); assert.equal(v.getUint32(28, true), 44100, 'byte rate');
  assert.equal(v.getUint16(32, true), 2); assert.equal(v.getUint16(34, true), 16);
  assert.equal(v.getUint32(40, true), 2000);
  assert.equal(v.getInt16(44 + 2 * 16, true), Math.trunc(Math.sin(1.6) * 0x7fff), 'sample 16 scaled to 16 bits');
  assert.equal(v.getInt16(44 + 2 * 50, true), Math.trunc(Math.sin(5) * 0x8000), 'negative samples scale by 0x8000');
  const ext = S.encodeWav(Float32Array.from([2, -2, 0]), 8000), ev = new DataView(ext.buffer);
  assert.equal(ev.getInt16(44, true), 32767, 'clipped high'); assert.equal(ev.getInt16(46, true), -32768, 'clipped low'); assert.equal(ev.getInt16(48, true), 0);
});

test('every preset, several seeds: audible, finite, within [-1, 1], length matches duration', () => {
  for (const name of S.PRESETS) for (let seed = 1; seed <= 6; seed++) {
    const p = S.preset(name, seed), a = S.synth(p, 22050);
    assert.equal(a.length, Math.max(1, Math.round(S.duration(p) * 22050)), name + ' length');
    assert.ok(a.length <= S.MAX_SECONDS * 22050 + 1);
    let bad = 0; for (const x of a) if (!Number.isFinite(x) || x < -1 || x > 1) bad++;
    assert.equal(bad, 0, name + ' samples in range');
    assert.ok(rms(a) > 0.02, name + ' seed ' + seed + ' is audible (rms ' + rms(a).toFixed(4) + ')');
  }
});

test('deterministic: same seed same bytes, different seed different sound', () => {
  for (const name of S.PRESETS) {
    const a = S.encodeWav(S.synth(S.preset(name, 3))), b = S.encodeWav(S.synth(S.preset(name, 3))), c = S.encodeWav(S.synth(S.preset(name, 4)));
    assert.deepEqual(a, b, name);
    assert.notDeepEqual(a, c, name + ' varies by seed');
  }
});

test('mutate changes the sound but stays within bounds; garbage params are clamped', () => {
  const p = S.preset('coin', 1), m = S.mutate(p, 9);
  assert.notDeepEqual(m, p);
  for (const [k, [lo, hi]] of Object.entries(S.BOUNDS)) assert.ok(m[k] >= lo && m[k] <= hi, k);
  let q = p; for (let i = 0; i < 300; i++) q = S.mutate(q, i);
  for (const [k, [lo, hi]] of Object.entries(S.BOUNDS)) assert.ok(q[k] >= lo && q[k] <= hi, k + ' after 300 mutations');
  const g = S.synth({ ...p, freq: NaN, sustain: 99, decay: -5, volume: 7 });
  assert.ok(g.every((x) => Number.isFinite(x) && Math.abs(x) <= 1));
  assert.ok(g.length <= S.MAX_SECONDS * 44100);
  assert.equal(S.safeName('  My Coin!! #2 '), 'my-coin-2'); assert.equal(S.safeName('***'), 'sound');
});
