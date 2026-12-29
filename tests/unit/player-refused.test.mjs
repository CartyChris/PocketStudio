// The exported player where the page may store nothing, as in a strict preview frame, with sound, an interruption and a clip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../rom/harness.mjs';
import { startPlayer } from './bare-page.mjs';

const live = [], made = []; let context;
const node = () => ({ gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} }, playbackRate: { value: 1 }, connect(n) { return n; }, disconnect() {}, start(at) { live.push([at, this.playbackRate.value]); }, stop() {} });
globalThis.AudioContext = class { constructor() { made.push(this); context = this; this.state = 'running'; this.at = performance.now() / 1000; this.destination = node(); } get currentTime() { return this.frozen ? 5 : performance.now() / 1000; } createGain() { return node(); } createBufferSource() { return node(); } createBuffer(_c, n) { return { getChannelData: () => new Float32Array(n) }; } createMediaStreamDestination() { return { stream: { getAudioTracks: () => ['sound'] } }; } resume() { this.state = 'running'; return Promise.resolve(); } close() { this.state = 'closed'; return Promise.resolve(); } };
class Recorder { static isTypeSupported(t) { return /webm/.test(t); } constructor(stream, o) { this.state = 'inactive'; this.stream = stream; this.o = o; Recorder.last = this; } start() { this.state = 'recording'; } pause() { this.state = 'paused'; } resume() { this.state = 'recording'; } stop() { this.state = 'inactive'; this.ondataavailable({ data: new Blob(['clip']) }); this.onstop(); } }
globalThis.MediaRecorder = Recorder; globalThis.MediaStream = class { constructor(t) { this.tracks = t; } }; const Canvas = globalThis.HTMLCanvasElement = class {}; Canvas.prototype.captureStream = () => {};
// Another spelling of the path, so two test files running at once do not write the same bundle.
const { page, m, said, open, press } = await startPlayer(load, { autoplay: true }, { refuse: true, path: 'lib/porter/../porter/player' }); window.AudioContext = globalThis.AudioContext;
const { Element } = await import('./bare-page.mjs'); Element.prototype.captureStream = () => ({ getVideoTracks: () => ['picture'], getTracks: () => [{ stop() {} }] });
await new Promise((r) => setTimeout(r, 40));

test('states work for as long as the page is open, and it says so', async () => {
  page.frame(10); page.key('Escape'); assert.ok(open()); assert.match(page.$('#pp-menu').textContent, /may not store anything/); await press('Save to slot 1'); assert.match(said(), /State saved in slot 1\. This page may not store it.*Export all saves/); const s = m.frames; await press('Resume'); page.frame(20); assert.ok(m.frames > s);
  page.key('Escape'); await press('Load slot 1'); assert.match(said(), /loaded from slot 1/); assert.equal(open(), false);
});
test('sound follows the speed and comes back after an interruption', async () => {
  page.frame(30); assert.ok(live.length > 10, live.length + ' pieces of sound'); assert.ok(Math.abs(live.at(-1)[1] - 1) < 0.02); for (let i = 1; i < live.length; i++) assert.ok(live[i][0] >= live[i - 1][0] - 0.2);
  page.key('Space'); page.frame(10); assert.ok(Math.abs(live.at(-1)[1] - 4) < 0.1); page.key('Space', 'keyup'); page.frame(4);
  context.state = 'interrupted'; const n = live.length; page.frame(5); assert.equal(live.length, n); page.$('#pp-stage').fire('pointerdown', { pointerType: 'touch' }); assert.equal(context.state, 'running'); page.frame(5); assert.ok(live.length > n, 'sound is back after a tap');
  const before = made.length; context.frozen = true; page.frame(200); page.$('#pp-stage').fire('pointerdown', { pointerType: 'touch' }); assert.equal(made.length, before + 1, 'a frozen audio clock gets a new context');
});
test('a clip is recorded, waits in the menu, stops at a minute and is handed over', async () => {
  let file; URL.createObjectURL = (b) => { file = b; return 'blob:x'; }; page.key('Escape'); await press('Record a clip'); assert.equal(open(), false); page.frame(125); assert.equal(page.button('Stop recording').textContent, 'Stop 0:02'); assert.deepEqual(Recorder.last.stream.tracks, ['picture', 'sound']);
  page.key('Escape'); assert.equal(Recorder.last.state, 'paused'); page.frame(600); await press('Resume'); assert.equal(Recorder.last.state, 'recording'); page.frame(3000); assert.equal(file, undefined); page.frame(600); assert.equal(Recorder.last.state, 'inactive'); assert.equal(file.type, 'video/webm'); assert.equal(page.button('Stop recording').hidden, true); assert.match(said(), /test\.webm/);
});
