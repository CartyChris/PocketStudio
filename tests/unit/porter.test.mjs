// Single-file export: the payload survives byte for byte, hostile text cannot break out, and the built-in unpacker matches gzip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync, constants } from 'node:zlib';
import { load } from '../rom/harness.mjs';
const { buildSingleHtml, inflateGzip, gunzip, gzip, fromBase64, toBase64, inkOn } = await load('lib/porter/single');

const noise = (n, seed = 1) => { const d = new Uint8Array(n); for (let i = 0; i < n; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; d[i] = seed; } return d; };
const input = (more = {}) => ({ title: 'Game', system: 'gba', rom: noise(50000), romName: 'g.gba', core: noise(90000, 7), player: 'var a=1;', licence: 'MPL-2.0', ...more });
const block = (html, id) => fromBase64(html.match(new RegExp(`id="${id}">([^<]*)<`))[1]);

test('core, game and save come back byte for byte', async () => {
  const i = input({ save: noise(8192, 3) }), { html, bytes, parts } = await buildSingleHtml(i);
  assert.deepEqual(await gunzip(block(html, 'pp-core')), i.core); assert.deepEqual(await gunzip(block(html, 'pp-rom')), i.rom); assert.deepEqual(await gunzip(block(html, 'pp-save')), i.save);
  assert.equal(bytes, Buffer.byteLength(html)); assert.equal(Object.values(parts).reduce((a, b) => a + b, 0), bytes);
});

test('hostile titles, licences and scripts cannot break out', async () => {
  const evil = '</script><script>alert(1)</script><!--"\'&`$&', { html } = await buildSingleHtml(input({ title: evil, licence: evil, romName: evil, cheats: [[evil, evil]], player: 'var s="</script><!--</SCRIPT>";', poster: 'x" onerror="alert(1)', accent: 'red;}</style>' }));
  assert.equal(html.match(/<\/script/gi).length, html.match(/<script/gi).length); assert.equal(html.match(/<script/gi).length, 4);
  assert.ok(!html.includes('alert(1)</') && !html.includes('onerror') && !html.includes('<!--') && !html.includes('red;'));
  assert.equal(JSON.parse(html.match(/id="pp-meta">(.*)<\/script>/)[1]).title, evil);
});

test('the built-in unpacker matches gzip at every level', async () => {
  const text = new TextEncoder().encode('the quick brown fox '.repeat(9000)), mixed = new Uint8Array(200000); mixed.set(noise(70000)); mixed.set(text.subarray(0, 90000), 80000);
  for (const d of [new Uint8Array(0), new Uint8Array([7]), text, noise(140000), mixed]) {
    for (const o of [{ level: 0 }, { level: 1 }, { level: 9 }, { strategy: constants.Z_FIXED }, { strategy: constants.Z_HUFFMAN_ONLY }]) assert.deepEqual(Buffer.from(inflateGzip(gzipSync(d, o))), Buffer.from(d), JSON.stringify(o) + d.length);
    assert.deepEqual(Buffer.from(inflateGzip(await gzip(d))), Buffer.from(d)); assert.deepEqual(Buffer.from(fromBase64(toBase64(d))), Buffer.from(d));
  }
  const z = gzipSync(text); z[z.length - 6] ^= 1; assert.throws(() => inflateGzip(z), /damaged/); assert.throws(() => inflateGzip(z.subarray(0, 60)), /damaged/);
});

test('problems are said in words, and button text stays readable', async () => {
  await assert.rejects(buildSingleHtml(input({ system: 'n64' })), /cannot be exported/); await assert.rejects(buildSingleHtml(input({ rom: new Uint8Array(0) })), /empty/);
  assert.equal(inkOn('#ffffff'), '#000'); assert.equal(inkOn('#1d4ed8'), '#fff');
});
