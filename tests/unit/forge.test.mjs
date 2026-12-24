// ROM Forge: assemblers against reference output, cartridge headers, and the errors people will actually hit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { load, root } from '../rom/harness.mjs';

const { assemble } = await load('lib/forge/asm/core');
const { m6502 } = await load('lib/forge/asm/m6502');
const { z80, sm83 } = await load('lib/forge/asm/z80');
const { buildRom, parseManifest } = await load('lib/forge/index');
const { crc16 } = await load('lib/forge/arm');
const asset = async (n) => new Uint8Array(readFileSync(root + '/toolchain/dist/' + n));
const template = (id) => new Map(readdirSync(`${root}/templates/make-${id}`).filter((f) => f !== 'template.json').map((f) => [f, readFileSync(`${root}/templates/make-${id}/${f}`, 'utf8')]));
const fails = (files, re) => assert.rejects(buildRom(new Map(Object.entries(files)), asset), (e) => { assert.match(e.message + ' ' + JSON.stringify(e.issues), re); return true; });

// golden/*.json was produced by ca65, z80asm and RGBDS (make-golden.py)
for (const [name, cpu] of [['m6502', m6502], ['z80', z80], ['sm83', sm83]]) {
  test(name + ' encodes exactly like the reference assembler', () => {
    const wrong = [];
    for (const [line, want] of JSON.parse(readFileSync(`${root}/tests/rom/golden/${name}.json`))) {
      try {
        const got = Buffer.from(assemble({ files: new Map([['t.asm', 'Top: ' + line]]), entry: 't.asm', cpu }).sections.get('code')[0].bytes).toString('hex');
        if (got !== want) wrong.push(`${line}: want ${want} got ${got}`);
      } catch (e) { wrong.push(`${line}: ${e.message}`); }
    }
    assert.deepEqual(wrong.slice(0, 10), []);
  });
}

test('every starter builds, deterministically', async () => {
  for (const id of ['gba', 'nds', 'gbc', 'nes', 'sms', 'a26']) {
    const a = await buildRom(template(id), asset), b = await buildRom(template(id), asset);
    assert.ok(a.rom.length >= 4096, id);
    assert.deepEqual(a.rom, b.rom, id + ' differs between builds');
  }
});

test('cartridge headers and checksums are valid', async () => {
  const gba = (await buildRom(template('gba'), asset)).rom;
  let sum = 0; for (let i = 0xa0; i <= 0xbc; i++) sum += gba[i];
  assert.equal(gba[0xbd], (-(sum + 0x19)) & 0xff);
  assert.equal(gba[0xb2], 0x96);
  const nds = (await buildRom(template('nds'), asset)).rom;
  assert.equal(nds[0x15e] | (nds[0x15f] << 8), crc16(nds, 0, 0x15e));
  const gb = (await buildRom(template('gbc'), asset)).rom;
  let h = 0; for (let i = 0x134; i <= 0x14c; i++) h = (h - gb[i] - 1) & 0xff;
  assert.equal(gb[0x14d], h);
  assert.equal(String.fromCharCode(...(await buildRom(template('nes'), asset)).rom.subarray(0, 3)), 'NES');
  assert.equal(String.fromCharCode(...(await buildRom(template('sms'), asset)).rom.subarray(0x7ff0, 0x7ff8)), 'TMR SEGA');
});

test('mistakes are reported in plain words with a place', async () => {
  const gba = { 'rom.json': '{"system":"gba"}' };
  await fails({ ...gba, 'main.c': 'int main(void) {\n  return oops;\n}\n' }, /"file":"main\.c","line":2/);
  await fails({ ...gba, 'main.c': 'float x = 1.5f;\nint main(void) { return 0; }\n' }, /float/i);
  await fails({ ...gba, 'main.c': 'int helper(void) { return 0; }\n' }, /main/);
  await fails({ 'rom.json': '{"system":"nes"}', 'main.asm': '.org $C000\nreset:\n  lda #300\n' }, /main\.asm.*3|"line":3/);
  await fails({ 'rom.json': '{"system":"saturn"}' }, /saturn|system/i);
  await fails({ 'rom.json': 'not json' }, /rom\.json/);
  assert.equal(parseManifest('{"system":"gba","title":"X"}').title, 'X');
});
