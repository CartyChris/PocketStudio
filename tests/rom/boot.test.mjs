// Every starter ROM boots in its real emulator core, draws a picture and reacts to the D-pad.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { load, startEmulator, hasCore, PAD, colors, differing, root } from './harness.mjs';

const { buildRom } = await load('lib/forge/index');
const asset = async (n) => new Uint8Array(readFileSync(root + '/toolchain/dist/' + n));
const CORE = { gba: 'mgba', nds: 'melonds', gbc: 'gambatte', nes: 'fceumm', sms: 'genesis_plus_gx', a26: 'stella2014' };
const emu = await startEmulator();
after(() => emu.close());

for (const [id, core] of Object.entries(CORE)) {
  test(`${id} starter runs in ${core}`, { skip: !hasCore(core) && 'core not installed' }, async () => {
    const dir = `${root}/templates/make-${id}/`;
    const files = new Map(readdirSync(dir).filter((f) => f !== 'template.json').map((f) => [f, readFileSync(dir + f, 'utf8')]));
    const built = await buildRom(files, asset);
    const game = await emu.boot(built.rom, core, built.name.split('.').pop());
    try {
      await game.page.waitForTimeout(800);
      if (id === 'gba' || id === 'nds') { await game.hold(PAD.start, 150); await game.page.waitForTimeout(300); }
      const before = await game.frame(), n = await game.frames();
      assert.ok(colors(before).size >= 4, 'picture is (nearly) blank');
      await game.hold(PAD.right, 600);
      const moved = await game.frame();
      assert.ok(differing(before, moved) >= 30, 'holding right changed nothing');
      assert.ok((await game.frames()) > n + 10, 'emulation is not advancing');
    } finally { await game.close(); }
  });
}
