// ROM lab: TypeScript twin vs Rust fixtures (identify, header, strings, palettes, checksum repair).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, '_romlab-entry.ts'), "export * as R from '../../lib/wasm/romlab';\n");
await build({ entryPoints: [join(out, '_romlab-entry.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'romlab.mjs'), logLevel: 'warning' });
const { R } = await import(pathToFileURL(join(out, 'romlab.mjs')).href);
const FIX = join(out, 'fixtures');

test('romlab: TypeScript matches the Rust core on every sample system', { skip: !existsSync(join(FIX, 'romlab.json')) && 'run node tests/prepare.mjs' }, () => {
  const cases = JSON.parse(readFileSync(join(FIX, 'romlab.json'), 'utf8'));
  assert.ok(cases.length >= 18);
  for (const c of cases) {
    const b = new Uint8Array(readFileSync(join(FIX, c.file)));
    assert.equal(c.id, c.want, 'rust identified ' + c.file);
    assert.equal(R.identifyTs(b), c.id, 'identify ' + c.file);
    assert.deepEqual(R.headerTs(c.id, b), c.header, 'header ' + c.file);
    assert.deepEqual(R.scanStringsTs(b, 4, 50), c.strings, 'strings ' + c.file);
    assert.deepEqual(R.scanPalettesTs(b, 50), c.palettes, 'palettes ' + c.file);
    const copy = b.slice();
    assert.equal(R.fixChecksumTs(c.id, copy), c.fixed, 'fix flag ' + c.file);
    assert.deepEqual(Buffer.from(copy), readFileSync(join(FIX, c.file.replace('.bin', '.fixed'))), 'fixed bytes ' + c.file);
  }
});

test('romlab: checksum repair round trip on the real homebrew ROM; colours convert both ways', () => {
  const rom = new Uint8Array(readFileSync(join(root, 'templates', 'gba', 'spark-catcher.gba')));
  assert.equal(R.identifyTs(rom), 'gba');
  assert.equal(R.headerTs('gba', rom)[0][1], 'SPARKCATCHER');
  const r = R.fixChecksum('gba', rom);
  assert.equal(r.changed, false, 'build script already wrote a valid complement');
  const broken = rom.slice(); broken[0xa0] = 0x41;
  assert.equal(R.fixChecksum('gba', broken).changed, true);
  for (const hex of ['#000000', '#ffffff', '#ff0000', '#08f0a8']) assert.equal(R.bgr555(R.toBgr555(hex)), hex === '#08f0a8' ? '#08efa5' : hex, hex);
  assert.throws(() => R.toBgr555('red'), /#rrggbb/);
});
