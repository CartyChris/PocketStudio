// The playtest loop with a scripted model, and the mod safety verdicts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../rom/harness.mjs';

const { playtest, parseReply, cleanAction, fixRequest } = await load('lib/playtest/agent');
const { judge, difference } = await load('lib/emu/safety');

test('replies are read through fences and prose, and only known actions survive', () => {
  const r = parseReply('Sure!\n```json\n{"see":"menu","action":{"type":"press","key":"start","ms":99999},"done":false}\n```');
  assert.deepEqual(r.action, { type: 'press', key: 'start', ms: 3000 });
  assert.equal(cleanAction({ type: 'eval', code: 'alert(1)' }), null);
  assert.equal(cleanAction({ type: 'tap', x: -5, y: 'NaN' }).x, 0);
  assert.equal(parseReply('no json here'), null);
});

function deps(replies, { shots = ['a', 'b', 'c', 'd', 'e', 'f'], errors = [] } = {}) {
  const log = { acted: [], asked: [] };
  let n = 0;
  return { log, deps: {
    shot: async () => ({ url: shots[Math.min(n++, shots.length - 1)], w: 10, h: 10, kind: 'dom', frame: 0, elements: [] }),
    act: async (a) => { log.acted.push(a); return 'ok'; },
    ask: async (m) => { log.asked.push(m[0].content); return replies[Math.min(log.asked.length - 1, replies.length - 1)]; },
    errors: () => errors, wait: async () => {}
  } };
}
const go = JSON.stringify({ see: 'x', action: { type: 'wait', ms: 100 }, done: false });
const signal = new AbortController().signal;

test('the loop is bounded and never acts on its last step', async () => {
  const { deps: d, log } = deps([go]);
  const r = await playtest(d, { goal: 'g', maxSteps: 3, signal });
  assert.equal(r.steps.length, 3);
  assert.equal(log.acted.length, 2);
  assert.equal(r.verdict, 'unfinished');
});

test('a pass with console errors is not a pass, and the report can be handed to the AI', async () => {
  const { deps: d } = deps(['{"see":"ok","done":true,"verdict":"pass"}'], { errors: ['main.js:3 boom'] });
  const r = await playtest(d, { goal: 'g', maxSteps: 4, signal });
  assert.equal(r.verdict, 'problems');
  assert.match(fixRequest(r), /boom/);
});

test('it says when the screen did not change, gives up on gibberish, and stops when told', async () => {
  const same = deps([go, '{"see":"stuck","done":true,"verdict":"blocked"}'], { shots: ['a', 'a'] });
  await playtest(same.deps, { goal: 'g', maxSteps: 4, signal });
  assert.match(same.log.asked[1][0].text, /EXACTLY the same/);
  assert.equal(same.log.asked[1].length, 2, 'an identical picture is not sent twice');
  await assert.rejects(playtest(deps(['nope']).deps, { goal: 'g', maxSteps: 4, signal }), /expected form/);
  const c = new AbortController(), stopped = deps([go]);
  stopped.deps.act = async () => { c.abort(); return 'ok'; };
  assert.ok((await playtest(stopped.deps, { goal: 'g', maxSteps: 9, signal: c.signal })).steps.length <= 1);
});

const pic = (v, frame, colors = 9) => ({ frame, colors, thumb: Array(48).fill(v) });
test('safety verdicts', () => {
  const orig = [pic(0, 100), pic(90, 200), pic(180, 300)];
  assert.equal(judge(orig, orig).verdict, 'safe');
  assert.equal(judge(orig, []).verdict, 'broken');
  assert.equal(judge(orig, [pic(0, 100, 1), pic(90, 200), pic(180, 300)]).verdict, 'broken');        // blank
  assert.equal(judge(orig, [pic(0, 100), pic(0, 200), pic(0, 300)]).verdict, 'broken');              // frozen picture
  assert.equal(judge(orig, [pic(0, 100), pic(90, 100), pic(180, 100)]).verdict, 'broken');           // stopped drawing
  assert.equal(judge(orig, orig, ['op 2 skipped']).verdict, 'review');
  assert.equal(judge([], orig).verdict, 'review');
  assert.equal(difference([0, 0, 0], [255, 255, 255]), 1);
});
