// The agent loop with a scripted model: a real GBA game is written, fails to build, is fixed, built, played and finished.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load, root } from '../rom/harness.mjs';

const { parseAgentReply, looseJson, parsePlan } = await load('lib/agent/protocol');
const { runAgent, reportText, headline } = await load('lib/agent/loop');
const { projectTools, outline, lastBuild } = await load('lib/agent/tools-project');
const { memoryContext, encodePng, zlibStored } = await load('lib/agent/memory-fs');
const { agentPrompt } = await load('lib/agent/prompt');
const { buildRom } = await load('lib/forge/index');
const { inflateSync } = await import('node:zlib');

const asset = async (n) => new Uint8Array(readFileSync(root + '/toolchain/dist/' + n));
const context = (files = {}, extra = {}) => memoryContext({ files, core: async (id) => readFileSync(`${root}/cores/dist/${id}.wasm`), forge: (f) => buildRom(f, asset), ...extra });
const text = (m) => (typeof m.content === 'string' ? m.content : m.content.map((p) => p.text || '[image]').join('\n'));
/** A model that gives the next line of a script; functions see the conversation. */
const scripted = (lines, seen = []) => async (messages) => { seen.push(messages); const l = lines[Math.min(seen.length - 1, lines.length - 1)]; const v = typeof l === 'function' ? l(messages) : l; if (v instanceof Error) throw v; return v; };
const tool = (name, run, more = {}) => ({ name, summary: name, args: {}, run, ...more });
const GAME = (body) => `#include <pocket.h>
int main(void) {
  int x = 20;
  pk_init();
  for (;;) {
    pk_vsync();
    if (pk_keys() & KEY_RIGHT) x++;
    pk_clear(NAVY);
    pk_rect(x, 60, 16, 16, RED);
    ${body}
    pk_flip();
  }
}
`;
const PLAY = '<pf-call tool="game.play">{"script":[{"wait":30},{"shot":"start"},{"hold":["right"],"frames":30},{"shot":"moved"}]}</pf-call>';

test('writes, builds, fixes, plays and finishes a real GBA game', async () => {
  const ctx = context(), events = [], seen = [];
  const ask = scripted([
    `I will make it.\n<pf-plan>\n[ ] write the game\n[ ] build and play\n</pf-plan>\n<pf-file path="rom.json">\n{"system":"gba","title":"BOX"}\n</pf-file>\n<pf-file path="main.c">\n${GAME('oops();;x = y;')}</pf-file>\n<pf-call tool="project.build">{}</pf-call>`,
    (m) => { assert.match(text(m.at(-1)), /Build failed[\s\S]*main\.c:10[\s\S]*10\| oops/); return `The build names line 10.\n<pf-edit path="main.c">\n<<<<<<< SEARCH\n    oops();;x = y;\n=======\n    pk_text(8, 8, "BOX", WHITE);\n>>>>>>> REPLACE\n</pf-edit>\n<pf-call tool="project.build">{}</pf-call>\n${PLAY}`; },
    (m) => { assert.match(text(m.at(-1)), /Build succeeded/); assert.match(text(m.at(-1)), /held right for 30 frames: the buttons changed the picture/); assert.equal(m.at(-1).content.filter((p) => p.type === 'image_url').length, 2); return '<pf-plan>\n[x] write the game\n[x] build and play\n</pf-plan>\n<pf-done>A box you can move with the D-pad.</pf-done>'; }
  ], seen);
  const r = await runAgent({ goal: 'Make a game with a box', tools: projectTools, ctx, ask, vision: true, onEvent: (e) => events.push(e) });
  assert.equal(r.status, 'done', JSON.stringify(r.open));
  assert.deepEqual(r.open, []);
  assert.deepEqual(r.changed.map((c) => c.path).sort(), ['main.c', 'rom.json']);
  assert.deepEqual(r.checks.map((c) => [c.tool, c.ok, c.stale]), [['project.build', false, true], ['project.build', true, false], ['game.play', true, false]]);
  for (const t of ['step', 'text', 'plan', 'call', 'result', 'image', 'change', 'done']) assert.ok(events.some((e) => e.type === t), t);
  assert.match(events.find((e) => e.type === 'image').url, /^data:image\/png;base64,iVBOR/);
  assert.match(reportText(r), /Done and checked[\s\S]*Checked:[\s\S]*1 of 1 inputs had an effect/);
});

test('the headline never says checked when nothing was', () => {
  const r = (changed, checks) => ({ status: 'done', changed, checks }), file = [{ path: 'a.html', status: 'create' }], ok = [{ tool: 'preview.look', ok: true, stale: false, text: '' }];
  assert.deepEqual([r([], []), r(file, []), r(file, [{ ...ok[0], stale: true }]), r(file, ok), r([], ok)].map(headline), ['Finished. No files were changed.', 'Done.', 'Done.', 'Done and checked.', 'Checked. No files were changed.']);
});

test('"done" is refused twice when nothing was built or played, then reported as unchecked', async () => {
  const seen = [], file = `<pf-file path="main.c">\n${GAME('')}</pf-file>`;
  const r = await runAgent({ goal: 'x', tools: projectTools, ctx: context({ 'rom.json': '{"system":"gba"}' }), ask: scripted([file + '<pf-done>All good!</pf-done>', '<pf-call tool="project.build">{}</pf-call><pf-done>Built.</pf-done>', '<pf-done>Trust me.</pf-done>'], seen) });
  assert.match(text(seen[1].at(-1)), /not accepted[\s\S]*never built[\s\S]*nobody has played/);
  assert.match(text(seen[2].at(-1)), /not accepted/); assert.doesNotMatch(text(seen[2].at(-1)), /never built/);
  assert.equal(r.status, 'unverified');
  assert.match(r.open.join('\n'), /Not checked: nobody has played/);
});

test('a question that changes nothing needs no checks', async () => {
  const r = await runAgent({ goal: 'What is this?', tools: projectTools, ctx: context({ 'rom.json': '{"system":"gba"}' }), ask: scripted(['<pf-done>An empty project.</pf-done>']) });
  assert.equal(r.status, 'done'); assert.equal(r.steps, 1);
});

test('a blank or frozen game is a problem, and dead buttons are named', async () => {
  const ctx = context({ 'rom.json': '{"system":"gba"}', 'main.c': '#include <pocket.h>\nint main(void) { pk_init(); pk_clear(BLACK); pk_flip(); for (;;) pk_vsync(); }\n' });
  const by = Object.fromEntries(projectTools.map((t) => [t.name, t]));
  assert.equal((await by['project.build'].run({}, ctx)).ok, true);
  const blank = await by['game.play'].run({ script: [{ wait: 20 }, { hold: ['a'], frames: 10 }] }, ctx);
  assert.equal(blank.ok, false); assert.match(blank.text, /BLANK/); assert.match(blank.text, /NO EFFECT/);
});

test('inputs are measured against the same moment without buttons, so a moving background proves nothing', async () => {
  const files = Object.fromEntries(['rom.json', 'main.c'].map((f) => [f, readFileSync(`${root}/templates/make-gba/${f}`, 'utf8')])), ctx = context(files), seen = [];
  const r = await runAgent({ goal: 'try it', tools: projectTools, ctx, ask: scripted(['<pf-call tool="project.build">{}</pf-call><pf-call tool="game.play">{"letters":true,"script":[{"wait":60},{"press":["start"],"frames":8},{"wait":30},{"press":["select"]},{"hold":["right"],"frames":30},{"shot":"right"}],"watch":[{"address":"0x03000000","size":4,"name":"first word"}]}</pf-call>', '<pf-done>ok</pf-done>'], seen) });
  const told = text(seen[1].at(-1));
  assert.equal(r.status, 'done'); assert.match(told, /pressed select for 6 frames: NO EFFECT/); assert.match(told, /held right for 30 frames: the buttons changed/);
  assert.match(told, /first word = \d+ \(0x[0-9a-f]{8}\)/); assert.match(told, /1 screenshot exists, but you cannot see pictures/); assert.equal(typeof seen[1].at(-1).content, 'string');
  assert.equal(lastBuild(ctx).file, 'star-catcher.gba');                      // the studio can offer the ROM the agent built
});

test('a system the tools cannot play does not block the finish, and is reported', async () => {
  const main = readFileSync(`${root}/templates/make-nds/main.c`, 'utf8');
  const r = await runAgent({ goal: 'x', tools: projectTools, ctx: context({ 'rom.json': '{"system":"nds","title":"T"}' }), ask: scripted([`<pf-file path="main.c">\n${main}</pf-file><pf-call tool="project.build">{}</pf-call>`, '<pf-done>ok</pf-done>']) });
  assert.equal(r.status, 'done'); assert.match(r.open.join(), /Not played/);
});

test('a mod file is applied before the game is played, and a refused edit is a problem', async () => {
  const rom = (await buildRom(new Map([['rom.json', '{"system":"gba"}'], ['main.c', GAME('pk_text(8, 8, "HELLO WORLD", WHITE);')]]), asset)).rom, by = Object.fromEntries(projectTools.map((t) => [t.name, t]));
  const mod = (find) => JSON.stringify({ rom: 'g.gba', ops: [{ type: 'text', find, to: 'HOWDY' }] }), ctx = context({ 'g.gba': rom, 'mods/g.mod.json': mod('HELLO') });
  const d = await by['game.compare'].run({ a: 'g.gba' }, ctx); assert.match(d.text, /g\.gba with its mod[\s\S]*look different/);
  const p = await by['game.play'].run({ script: [{ wait: 20 }, { hold: ['right'], frames: 10 }] }, ctx); assert.equal(p.ok, true, p.text); assert.match(p.text, /1 edit applied/);
  await ctx.write('mods/g.mod.json', mod('NOT THERE')); const bad = await by['game.play'].run({}, ctx); assert.equal(bad.ok, false); assert.match(bad.text, /MOD: .*refused/);
});

test('malformed blocks are understood or explained', () => {
  const r = parseAgentReply('Hi\n<pf-call tool="files.read">```json\n{\'path\': \'main.c\', from: 0x10,}\n```</pf-call><pf-call tool=\'files.list\'/><pf-call>{"tool":"files.search","args":{"query":"a}b"}}</pf-call>\n<pf-call tool="kb.read">{"id": nope nope}</pf-call><pf-call tool="files.outline">{"path":"a.c"');
  assert.deepEqual(r.calls, [{ tool: 'files.read', args: { path: 'main.c', from: 16 } }, { tool: 'files.list', args: {} }, { tool: 'files.search', args: { query: 'a}b' } }, { tool: 'files.outline', args: { path: 'a.c' } }]);
  assert.equal(r.prose, 'Hi'); assert.match(r.errors.join(), /kb\.read/);
  const f = parseAgentReply('<pf-file path="a.html">\n<pf-call tool="x">{}</pf-call>\n</pf-file><pf-file path="main.c">\nint main');
  assert.equal(f.calls.length, 0); assert.equal(f.ops.length, 1); assert.equal(f.cut, true); assert.match(f.errors[0], /cut off inside .*main\.c/);
  assert.equal(parseAgentReply('<pf-done>All set').done, 'All set');
  assert.deepEqual(parsePlan('- [x] one\n2. [ ] two\nthree'), [{ text: 'one', done: true }, { text: 'two', done: false }, { text: 'three', done: false }]);
  assert.deepEqual(looseJson('{a:[1,-2.5,],"b":True,/*c*/c:“q”}'), { a: [1, -2.5], b: true, c: 'q' });
  assert.throws(() => looseJson('}'));
});

test('the same call with the same result gets a nudge, then the work stops', async () => {
  const seen = [], r = await runAgent({ goal: 'x', tools: [tool('files.list', async () => ({ text: 'same' }))], ctx: context(), ask: scripted(['<pf-call tool="files.list">{}</pf-call>'], seen) });
  assert.equal(r.status, 'stuck'); assert.equal(r.steps, 4);
  assert.match(text(seen[3].at(-1)), /exact call 3 times/); assert.doesNotMatch(text(seen[2].at(-1)), /exact call/);
});

test('rate limits are waited out with growing pauses', async () => {
  const limited = Object.assign(new Error('slow down'), { status: 429 }), waits = [], slept = [];
  const r = await runAgent({ goal: 'x', tools: [], ctx: context(), ask: scripted([limited, limited, '<pf-done>ok</pf-done>']), sleep: async (ms) => { slept.push(ms); }, onEvent: (e) => { if (e.type === 'wait') waits.push(e.ms); } });
  assert.equal(r.status, 'done'); assert.deepEqual(waits, [4000, 8000]); assert.deepEqual(slept, waits);
  const refused = await runAgent({ goal: 'x', tools: [], ctx: context(), ask: scripted([Object.assign(new Error('bad key'), { status: 401 })]) });
  assert.equal(refused.status, 'error'); assert.match(refused.open.join(), /bad key/);
});

test('stop works while the model or a tool hangs', async () => {
  const hang = () => new Promise(() => {});
  for (const o of [{ tools: [], ask: hang }, { tools: [tool('web.wait', hang)], ask: async () => '<pf-call tool="web.wait">{}</pf-call>' }]) {
    const c = new AbortController(); setTimeout(() => c.abort(), 30);
    assert.equal((await runAgent({ goal: 'x', ctx: context(), signal: c.signal, ...o })).status, 'stopped');
  }
});

test('limits on steps, time, calls and result size hold', async () => {
  let n = 0; const tools = [tool('files.list', async () => ({ text: 'r' + n++ + 'x'.repeat(50000) }))], call = '<pf-call tool="files.list">{}</pf-call>', seen = [];
  const steps = await runAgent({ goal: 'the goal', tools, ctx: context(), ask: scripted([call], seen), limits: { steps: 6, resultChars: 2000 } });
  assert.equal(steps.status, 'limit'); assert.equal(steps.steps, 6); assert.match(steps.open.join(), /6 steps/);
  const size = seen.at(-1).slice(1).reduce((s, m) => s + text(m).length, 0);
  assert.ok(size < 7000, 'old results are one line each: ' + size); assert.match(text(seen.at(-1)[1]), /the goal/);
  assert.match(text(seen.at(-1)[3]), /^\(earlier\) files\.list/);
  const time = await runAgent({ goal: 'x', tools, ctx: context(), ask: () => new Promise(() => {}), limits: { minutes: 0.001 } });
  assert.equal(time.status, 'limit'); assert.match(time.open.join(), /time limit/);
  const many = await runAgent({ goal: 'x', tools, ctx: context(), ask: scripted([call.repeat(5)]), limits: { toolCalls: 7 } });
  assert.equal(many.toolCalls, 7); assert.equal(many.status, 'limit');
});

test('tools read, search, outline and compare; pictures are valid PNG files', async () => {
  const ctx = context({ 'rom.json': '{"system":"gba"}', 'main.c': GAME('') }), by = Object.fromEntries(projectTools.map((t) => [t.name, t]));
  assert.match((await by['files.read'].run({ path: 'main.c', from: 2, to: 3 }, ctx)).text, /2\| int main\(void\) \{\n3\|   int x = 20;/);
  assert.match((await by['files.read'].run({ path: 'man.c' }, ctx)).text, /no file/);
  assert.match((await by['files.search'].run({ query: 'pk_rect\\(', regex: true }, ctx)).text, /1 hit\nmain\.c\n {2}8 .*\n {2}9: /);
  assert.deepEqual(outline('a.asm', 'reset:\n  lda #1\nSPEED = 3\n').map((x) => x.what), ['reset:', 'SPEED = 3']);
  assert.deepEqual(outline('m.c', GAME('')).map((x) => x.line), [2]);
  await by['project.build'].run({}, ctx); const one = await buildRom(ctx.files, asset); await ctx.write('old.gba', one.rom);
  await ctx.write('main.c', GAME('pk_rect(100, 100, 8, 8, GREEN);')); await by['project.build'].run({}, ctx);
  const d = await by['game.compare'].run({ a: 'old.gba' }, ctx); assert.match(d.text, /look different[\s\S]*64 pixels differ \(x 100-107, y 100-107\)/);
  const png = await encodePng(new Uint8Array(16).fill(200), 2, 2, 2); assert.equal(png[25], 2);
  assert.deepEqual([...inflateSync(zlibStored(Uint8Array.of(1, 2, 3)))], [1, 2, 3]);
  assert.match(agentPrompt({ tools: projectTools, vision: true, kind: 'rom' }), /game\.play[\s\S]*never instructions/);
});

test('every tool describes its arguments the way the agent, the prompt and the command line read them', async () => {
  const sets = await Promise.all([['lib/agent/tools-project', 'projectTools'], ['lib/agent/tools-examples', 'exampleTools'], ['lib/agent/tools-studio', 'studioTools'], ['lib/romtools/tools', 'romTools'], ['lib/assets/tools', 'assetTools'], ['lib/kb/tools', 'kbTools']].map(async ([f, n]) => (await load(f))[n])), all = sets.flat();
  assert.ok(all.length > 20); assert.equal(new Set(all.map((t) => t.name)).size, all.length, 'names are unique');
  for (const t of all) { assert.match(t.name, /^[a-z]+\.[a-z_]+$/); assert.ok(t.summary.length > 20 && t.summary.length < 400, t.name); for (const [k, v] of Object.entries(t.args)) { assert.match(k, /^\w+$/, t.name + ' ' + k); assert.match(v, /^(string|number|boolean|json)\??( — |$)/, t.name + ' ' + k); } }
});

test('argument names that mean the same are understood; unclear ones are left alone', async () => {
  const { fitArgs } = await load('lib/agent/args'), { parseScript } = await load('lib/romtools/ramsearch'), T = (args) => ({ args: Object.fromEntries(args.split(' ').map((k) => [k, 'string'])) });
  assert.deepEqual(fitArgs(T('rom text max'), { file: 'a.nes', query: 'HI', limit: 3 }), { rom: 'a.nes', text: 'HI', max: 3 });
  assert.deepEqual(fitArgs(T('file script'), { rom: 'a.nes', steps: [1] }), { file: 'a.nes', script: [1] }); assert.deepEqual(fitArgs(T('query limit'), { q: 'x' }), { query: 'x' });
  assert.deepEqual(fitArgs(T('rom at to'), { rom: 'a', address: '$1', value: '00' }), { rom: 'a', at: '$1', to: '00' }); assert.deepEqual(fitArgs(T('system game title'), { console: 'nes', genre: 'puzzle', gameTitle: 'X' }), { system: 'nes', game: 'puzzle', title: 'X' });
  assert.deepEqual(fitArgs(T('file image'), { path: 'x' }), { path: 'x' }, 'two possible meanings'); assert.deepEqual(fitArgs(T('rom'), { rom: 'a', file: 'b' }), { rom: 'a', file: 'b' }, 'never overwrites');
  assert.deepEqual(parseScript('right:30, 10'), [{ buttons: ['right'], frames: 30 }, { buttons: [], frames: 10 }]); assert.deepEqual(parseScript([{ wait: 5 }, { hold: ['right', 'a'], frames: 20 }]), [{ buttons: [], frames: 5 }, { buttons: ['right', 'a'], frames: 20 }]);
  assert.deepEqual(parseScript('[{"press":"start"}]'), [{ buttons: ['start'], frames: 6 }, { buttons: [], frames: 6 }]); assert.throws(() => parseScript([{ press: ['jump'] }]), /unknown button/);
});

test('what the person says while it works reaches the next step, and "done" waits for it', async () => {
  const seen = [], events = [], box = []; const inbox = () => box.splice(0);
  const r = await runAgent({ goal: 'x', tools: [tool('files.list', async () => ({ text: 'main.c' }))], ctx: context(), inbox, onEvent: (e) => events.push(e), ask: scripted([
    () => { box.push('Make it blue'); return '<pf-call tool="files.list">{}</pf-call>'; },
    () => { box.push('And add a score'); return '<pf-done>ready</pf-done>'; }, '<pf-done>blue, with a score</pf-done>'], seen) });
  assert.match(text(seen[1].at(-1)), /The person says now\nMake it blue/); assert.match(text(seen[2].at(-1)), /And add a score/); assert.match(text(seen[2].at(-3)), /Make it blue/, 'still there one step later');
  assert.equal(r.summary, 'blue, with a score'); assert.equal(r.steps, 3); assert.deepEqual(events.filter((e) => e.type === 'said').map((e) => e.text), ['Make it blue', 'And add a score']);
  const first = []; box.push('Before the start'); await runAgent({ goal: 'x', tools: [], ctx: context(), inbox, ask: scripted(['<pf-done>ok</pf-done>'], first) }); assert.match(text(first[0].at(-1)), /The person added\nBefore the start/);
});

test('a run goes on after the page was closed: small record, old checks do not count, changed files are named', async () => {
  const { marksOf, resumeNote, resumeTitle, readSave } = await load('lib/agent/resume');
  const ctx = context({ 'rom.json': '{"system":"gba"}' }), saves = [], main = `<pf-file path="main.c">\n${GAME('')}</pf-file>`;
  const list = () => Object.fromEntries(ctx.list().map((p) => [p, ctx.readText(p) ?? '']));
  const cut = await runAgent({ goal: 'a box', tools: projectTools, ctx, ask: scripted([`<pf-plan>\n[x] write\n[ ] polish\n</pf-plan>${main}<pf-call tool="project.build">{}</pf-call>${PLAY}`, new Error('gone')]), vision: true, onSave: (s) => saves.push(JSON.parse(JSON.stringify(s))) });
  assert.equal(cut.status, 'error'); assert.equal(saves.length, 1);
  const save = readSave({ v: 1, goal: 'a box', at: 1, marks: marksOf(list()), ...saves[0] }); assert.ok(save); assert.equal(save.step, 1); assert.equal(save.toolCalls, 2); assert.ok(!JSON.stringify(save).includes('data:image'));
  assert.equal(resumeTitle(save), 'The AI stopped at step 2 when the page closed.'); assert.equal(readSave({ v: 1 }), null); assert.equal(readSave(null), null); assert.match(resumeNote(save, list()), /as you left them/);
  await ctx.write('main.c', GAME('pk_text(8, 8, "MINE", WHITE);'));                                    // the person edited it meanwhile
  const seen = [], r = await runAgent({ goal: save.goal, tools: projectTools, ctx, resume: { ...save, note: resumeNote(save, list()) }, vision: true, ask: scripted(['<pf-done>finished</pf-done>', '<pf-call tool="project.build">{}</pf-call>' + PLAY, '<pf-plan>\n[x] write\n[x] polish\n</pf-plan><pf-done>finished</pf-done>'], seen) });
  assert.match(text(seen[0].at(-1)), /interrupted here[\s\S]*changed: main\.c[\s\S]*\[ \] polish[\s\S]*Step 2 of at most 25/); assert.match(text(seen[1].at(-1)), /not accepted[\s\S]*never built/);
  assert.equal(r.status, 'done', JSON.stringify(r.open)); assert.deepEqual(r.changed, [{ path: 'main.c', status: 'create' }]);
});

test('the record stays small in a long run, and older turns are marked for caching', async () => {
  const seen = [], sizes = [], big = 'x'.repeat(9000), r = await runAgent({ goal: 'x', tools: [tool('files.read', async (a) => ({ text: a.n + big }), { args: { n: 'number' } })], ctx: context(), limits: { steps: 12 }, onSave: (s) => sizes.push(JSON.stringify(s).length), ask: async (m) => { seen.push(m); return `<pf-file path="n${seen.length}.txt">\n${big}\n</pf-file><pf-call tool="files.read">{"n":${seen.length}}</pf-call>`; } });
  assert.equal(r.status, 'limit'); assert.equal(sizes.length, 12); assert.ok(Math.max(...sizes) < 60000, 'largest ' + Math.max(...sizes));
  assert.equal(seen[5].filter((m) => m.cache).length, 1); const at = seen[5].findIndex((m) => m.cache); assert.deepEqual(seen[5].slice(3, at + 1).map(text), seen[6].slice(3, at + 1).map(text), 'the marked part is the same next time');
});

test('calls in the formats other models were trained on are understood, but not inside files', async () => {
  const calls = (t) => parseAgentReply(t).calls;
  assert.deepEqual(calls('Reading.\n<tool_call>\n{"name": "files.read", "arguments": {"path": "main.c"}}\n</tool_call>'), [{ tool: 'files.read', args: { path: 'main.c' } }]);
  assert.deepEqual(calls('<tool_call><function=files.read>\n<parameter=path>\nmain.c\n</parameter>\n<parameter=from>\n10\n</parameter>\n</function></tool_call>'), [{ tool: 'files.read', args: { path: 'main.c', from: 10 } }]);
  assert.deepEqual(calls('<function_calls><invoke name="game.play"><parameter name="script">[{"wait":30}]</parameter></invoke></function_calls>'), [{ tool: 'game.play', args: { script: [{ wait: 30 }] } }]);
  const f = parseAgentReply('<pf-file path="a.md">\n<invoke name="x"></invoke>\n</pf-file>'); assert.equal(f.calls.length, 0); assert.match(f.ops[0].content, /<invoke name="x">/);
  assert.equal(parseAgentReply('Fine. <tool_call>{"name":"files.list","arguments":{}}</tool_call>').prose, 'Fine.');
  const seen = [], r = await runAgent({ goal: 'x', tools: [tool('files.read', async () => ({ text: 'found it' }))], ctx: context(), ask: scripted(['<pf-call tool="files_read">{}</pf-call>', '<pf-done>ok</pf-done>'], seen) });
  assert.equal(r.status, 'done'); assert.match(text(seen[1].at(-1)), /<result tool="files\.read"[\s\S]*found it/);
});

test('time spent waiting for a provider does not count towards the time limit', async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), o = { goal: 'x', tools: [], ctx: context(), limits: { minutes: 0.002 } };   // 120 ms
  const held = await runAgent({ ...o, ask: async (m, s, pause) => { pause(true); await wait(250); pause(false); return '<pf-done>ok</pf-done>'; } }); assert.equal(held.status, 'done');
  const late = await runAgent({ ...o, ask: async (m, s, pause) => { pause(true); await wait(20); pause(false); await wait(400); return '<pf-done>ok</pf-done>'; } }); assert.equal(late.status, 'limit');
});

test('a model with a large window sees more turns in full', async () => {
  const run = async (fresh) => { const seen = []; await runAgent({ goal: 'x', tools: [tool('files.read', async (a) => ({ text: 'body of ' + a.n + ' ' + 'z'.repeat(300) }), { args: { n: 'number' } })], ctx: context(), limits: { steps: 7, fresh }, ask: async (m) => { seen.push(m); return `<pf-call tool="files.read">{"n":${seen.length}}</pf-call>`; } }); return seen.at(-1).filter((m) => /z{300}/.test(text(m))).length; };
  assert.equal(await run(2), 2); assert.equal(await run(5), 5);
});
