// The whole exported player, started in Node on a bare page with a real emulator: menu, saves, cheats, controls, two players.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../rom/harness.mjs';
import { startPlayer } from './bare-page.mjs';
const cheats = [['Constant', '8026?42:77']], { page, m, ram, said, open, press } = await startPlayer(load, { cheats });

test('starts, runs in step with the clock, and takes keys', async () => {
  assert.equal(page.$('#pp-play').textContent, 'Play'); page.$('#pp-play').click(); await new Promise((r) => setTimeout(r, 40)); page.frame(2); const a = m.frames; page.frame(60); assert.ok(Math.abs(m.frames - a - 60) <= 2, m.frames - a + ' frames in a second');
  assert.equal(page.key('KeyX').defaultPrevented, true); page.frame(4); assert.equal(ram()[0], 0x80); page.key('KeyX', 'keyup'); page.frame(4); assert.equal(ram()[0], 0); assert.equal(page.key('F5').defaultPrevented, false);
});
test('slow motion, pause and one frame at a time', async () => {
  page.key('Escape'); assert.ok(open()); await press('0.5x'); await press('Resume'); page.frame(2); let a = m.frames; page.frame(60); assert.ok(Math.abs(m.frames - a - 30) <= 2, 'half speed: ' + (m.frames - a)); page.key('Escape'); await press('1x'); await press('Pause and step');
  a = m.frames; page.frame(20); assert.equal(m.frames, a); page.key('KeyN'); await press('Next frame'); assert.equal(m.frames, a + 2); page.key('Escape'); page.key('x', 'keydown', 'x'); page.$('#pp-menu').fire('cancel'); page.frame(20); assert.equal(m.frames, a + 2, 'closing the menu does not start a paused game'); await press('Continue'); page.frame(20); assert.ok(m.frames > a + 10);
});
test('saved states: slots, undo, one file out and in', async () => {
  page.key('Escape'); await press('Save to slot 3'); assert.match(said(), /State saved in slot 3\.$/); const then = ram()[3]; assert.ok(page.store.size > 2); await press('Resume'); page.frame(40); assert.notEqual(ram()[3], then);
  page.key('Escape'); const now = m.saveState(); await press('Load slot 3'); assert.equal(open(), false); assert.equal(ram()[3], then); page.key('Escape'); await press('Undo load'); assert.deepEqual(m.saveState(), now);
  let file; const make = URL.createObjectURL; URL.createObjectURL = (b) => { file = b; return 'blob:x'; }; await press('Export all saves'); URL.createObjectURL = make; const text = await file.text(); assert.equal(JSON.parse(text).slots.length, 1);
  await press('Save to slot 3'); assert.ok(page.button('Undo overwrite of slot 3')); const over = page.store.get([...page.store.keys()].find((k) => k.endsWith(':s2')));
  const input = page.$('#pp-menu input[type=file]') || page.all('#pp-menu input').find((i) => i.type === 'file'), send = async (name, body) => { input.files = [Object.assign(new Blob([body]), { name })]; input.fire('change'); await new Promise((r) => setTimeout(r, 60)); };
  await send('a-saves.json', text); assert.match(said(), /Saves imported: 1 state/); await press('Undo import'); assert.equal(page.store.get([...page.store.keys()].find((k) => k.endsWith(':s2'))), over);
  await send('b.json', text.replace(/"game":"\w+"/, '"game":"zz"')); assert.match(said(), /another game \(Test\)/); await press('Resume');
});
test('cheats: bundled, typed in, wrong ones explained, remembered', async () => {
  page.key('Escape'); await press('Constant'); const code = page.$('#pp-menu textarea'); code.value = 'banana'; await press('Add cheat'); assert.match(said(), /"BANANA" is not a code for this system.*SXIOPO/); assert.equal(code.value, 'banana', 'what was typed stays');
  code.value = '5000:01'; await press('Add cheat'); assert.match(said(), /does not have/); code.value = '0013:05'; await press('Add cheat'); assert.match(said(), /added and switched on/); await press('Resume'); page.frame(10); assert.deepEqual(ram().slice(2), [0x77, 6]);
  assert.match(page.store.get([...page.store.keys()].find((k) => k.endsWith(':cheats'))), /"on":\[0\],"own":\[\{"name":"0013:05"/); page.key('Escape'); await press('Constant'); await press('Remove 0013:05'); await press('Resume'); page.frame(10); assert.equal(ram()[2], 0x42);
});
test('controls: another key, a shared key, turbo, two people on one keyboard, a gamepad', async () => {
  page.key('Escape'); await press('A: X'); page.key('KeyM'); assert.match(said(), /A is now M\.$/); await press('A: M'); page.key('KeyZ'); assert.match(said(), /also used for B/); assert.match(page.$('#pp-menu table').textContent, /Also used for B/); await press('A: Z'); page.key('Escape'); assert.ok(open(), 'Escape only stops waiting for a key');
  await press('Turbo for A'); await press('Resume'); page.key('KeyZ'); let n = 0, was = 0; for (let i = 0; i < 60; i++) { page.frame(); const v = ram()[0] & 0x80; if (v && !was) n++; was = v; } assert.ok(n >= 9 && n <= 11, n + ' presses'); page.key('KeyZ', 'keyup');
  page.key('Escape'); await press('Reset controls'); await press('Share the keyboard'); await press('Resume'); page.key('ArrowUp'); page.key('KeyD'); page.frame(4); assert.deepEqual(ram().slice(0, 2), [1, 8]); page.key('ArrowUp', 'keyup'); page.key('KeyD', 'keyup');
  page.key('Escape'); await press('Automatic'); const off = () => Array.from({ length: 17 }, () => ({ pressed: false })), g = (index) => ({ index, id: 'Pad (STANDARD GAMEPAD)', connected: true, buttons: off(), axes: [0, 0] }); page.pads.push(g(0), g(1)); page.win.fire('gamepadconnected', { gamepad: page.pads[1] }); assert.match(said(), /^Pad connected, player 2\.$/);
  await press('Gamepad'); await press('A: Right button'); page.pads[0].buttons[5].pressed = true; page.frame(); assert.match(said(), /A is now Right shoulder\./); page.pads[0].buttons[5].pressed = false; page.frame(); await press('Resume'); page.pads[0].buttons[5].pressed = true; page.pads[1].axes[0] = 1; page.frame(4); assert.deepEqual(ram().slice(0, 2), [0x80, 1]); page.pads.length = 0; page.frame(4); assert.deepEqual(ram().slice(0, 2), [0, 0]);
});
test('touch buttons: move, reset, and hidden tab pauses', async () => {
  const pad = page.$('#pp-pad'), face = page.$('#pp-face'); pad.rect = { left: 10, top: 520, width: 370, height: 316 }; face.rect = { left: 220, top: 560, width: 154, height: 154 }; page.$('#pp-dpad').rect = { left: 14, top: 560, width: 154, height: 154 }; for (const b of page.all('#pp-small button')) b.rect = { left: 100, top: 790, width: 84, height: 40 };
  page.key('Escape'); await press('Move the buttons'); assert.equal(open(), false); const at = (t, x, y) => pad.fire(t, { pointerId: 1, pointerType: 'touch', clientX: x, clientY: y }); at('pointerdown', 300, 640); at('pointermove', 280, 9000); at('pointerup', 280, 9000); assert.match(face.style.transform, /^translate\(-20px,122px\)$/, 'stays on its area');
  await press('Done'); assert.match(page.store.get('pp:~set'), /"face":\[-0\.05/); page.frame(4); page.key('Escape'); await press('Move the buttons'); await press('Reset button places'); assert.equal(face.style.transform, ''); await press('Done');
  at('pointerdown', 160, 637); page.frame(4); assert.equal(ram()[0], 1); at('pointermove', 145, 690); page.frame(4); assert.equal(ram()[0], 5, 'slides to down and right'); at('pointerup', 145, 690);
  let a; document.hidden = true; document.fire('visibilitychange'); a = m.frames; page.frame(10); assert.equal(m.frames, a); document.hidden = false; document.fire('visibilitychange'); page.frame(10); assert.ok(m.frames > a);
  page.key('KeyP'); document.hidden = true; document.fire('visibilitychange'); document.hidden = false; document.fire('visibilitychange'); a = m.frames; page.frame(10); assert.equal(m.frames, a, 'a game paused by hand stays paused');
});
