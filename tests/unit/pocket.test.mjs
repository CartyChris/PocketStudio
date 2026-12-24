// The terminal tools as a terminal agent meets them: real processes, a real project folder, the MCP protocol, and the
// studio's files served over HTTP with a cache. Needs public/vendor (npm run build, or node scripts/build-assets.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), vendor = join(root, 'public', 'vendor'), cli = join(vendor, 'pocket', 'pocket.mjs'), skip = existsSync(cli) ? false : 'run npm run build first';
let dir; before(() => { dir = mkdtempSync(join(tmpdir(), 'pocket-')); }); after(() => rmSync(dir, { recursive: true, force: true }));
const run = (args, o = {}) => { const r = spawnSync(process.execPath, [cli, ...args], { cwd: o.cwd || dir, encoding: 'utf8', env: { ...process.env, ...o.env }, timeout: 60000 }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const folder = (n) => { const d = join(dir, n); mkdirSync(d, { recursive: true }); return d; };

test('a game from start to HTML file', { skip }, () => {
  const cwd = folder('game');
  let r = run(['start', 'gbc', 'platformer', 'Fox & Moon'], { cwd }); assert.equal(r.code, 0, r.err); assert.match(readFileSync(join(cwd, 'game.h'), 'utf8'), /GAME_TITLE "FOX MOON"/);
  r = run(['play', '[{"wait":120},{"press":["start"]},{"hold":["right"],"frames":60},{"shot":"run"}]'], { cwd }); assert.equal(r.code, 0, r.out + r.err);          // builds by itself
  assert.match(r.out, /Build succeeded/); assert.match(r.out, /it runs, 2 of 2 inputs had an effect/); const shot = /Screenshots: (\S+)/.exec(r.out)[1]; assert.equal(readFileSync(join(cwd, shot)).subarray(1, 4).toString(), 'PNG');
  writeFileSync(join(cwd, 'broken.c'), 'int oops(void) { return nothing_here; }\n'); r = run(['build'], { cwd }); assert.equal(r.code, 1); assert.match(r.out, /broken\.c:1/); rmSync(join(cwd, 'broken.c'));
  r = run(['port', 'Fox', 'and', 'Moon'], { cwd }); assert.equal(r.code, 0, r.out); assert.match(r.out, /exports\/fox-and-moon\.html/); assert.ok(statSync(join(cwd, 'exports/fox-and-moon.html')).size > 200000);
  assert.equal(run(['nonsense'], { cwd }).code, 2); assert.match(run(['play', '--speed', '3'], { cwd }).err, /no argument "speed"/); assert.match(run(['guide', 'c-consoles'], { cwd }).out, /Always start from an example/);
});

test('modding: search memory in one batch, write a mod, compare, port it', { skip }, () => {
  const cwd = folder('mod'); assert.equal(run(['start', 'gb', 'shmup', 'Moth'], { cwd }).code, 0); assert.equal(run(['build'], { cwd }).code, 0);
  const rom = readFileSync(join(cwd, '.pocket/build', readdirSync(join(cwd, '.pocket/build'))[0])), only = folder('mod2'); writeFileSync(join(only, 'moth.gb'), rom);
  const steps = [['ram.search', { step: 'start', script: [{ wait: 150 }, { press: ['start'] }, { wait: 90 }] }], ['ram.search', { step: 'filter', script: 'right:12', op: 'increased' }], ['ram.search', { step: 'filter', script: 'left:12', op: 'decreased' }]];
  let r = run(['batch', JSON.stringify(steps)], { cwd: only }); assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /[1-9]\d* candidate/);
  assert.match(run(['ram.search', '--step', 'filter', '--op', 'changed'], { cwd: only }).out, /send the steps together with "batch"/);
  r = run(['rom.find_text', '--query', 'MOTH'], { cwd: only }); assert.equal(r.code, 0, r.out + r.err); const at = /^(0x[0-9A-F]+)/im.exec(r.out)[1];
  const line = r.out.split('\n')[0], table = /A=([0-9A-F]{2})/.exec(line), text = table ? ['--to', [...'WASP'].map((c) => (parseInt(table[1], 16) + c.charCodeAt(0) - 65).toString(16).padStart(2, '0')).join(' ')] : ['--text', 'WASP'];
  r = run(['rom.make_mod_op', '--at', at, ...text], { cwd: only }); assert.equal(r.code, 0, r.out + r.err); assert.ok(existsSync(join(only, 'mods/moth.mod.json')));
  r = run(['compare', '--a', 'moth.gb', '--script', '[{"wait":160},{"shot":"title"}]'], { cwd: only }); assert.match(r.out, /look different|pixels differ/); assert.ok(readFileSync(join(only, 'moth.gb')).equals(rom), 'the original file is untouched');
  r = run(['port', 'Wasp'], { cwd: only }); assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /mods\/moth\.mod\.json is applied/);
});

test('files outside the project stay out of reach', { skip }, () => {
  const cwd = folder('safe'); writeFileSync(join(dir, 'secret.gba'), 'x'.repeat(400)); const r = run(['info', '../secret.gba'], { cwd }); assert.equal(r.code, 1); assert.doesNotMatch(r.out, /Game Boy Advance/);
});

test('init prepares Claude Code, Codex and Gemini CLI, keeps what was there, and can run twice', { skip }, () => {
  const cwd = folder('setup'); writeFileSync(join(cwd, 'AGENTS.md'), '# My rules\nUse tabs.\n'); mkdirSync(join(cwd, '.codex')); writeFileSync(join(cwd, '.codex/config.toml'), 'model = "x"\n\n[mcp_servers.other]\ncommand = "a"\n'); writeFileSync(join(cwd, '.mcp.json'), '{"mcpServers":{"mine":{"command":"b"}}}');
  for (let i = 0; i < 2; i++) assert.equal(run(['init'], { cwd }).code, 0);
  const md = readFileSync(join(cwd, 'AGENTS.md'), 'utf8'), toml = readFileSync(join(cwd, '.codex/config.toml'), 'utf8'), json = (f) => JSON.parse(readFileSync(join(cwd, f), 'utf8'));
  assert.match(md, /^# My rules\nUse tabs\.\n/); assert.equal(md.split('pocket:start').length, 2); assert.match(md, /- c-consoles:/); assert.equal(readFileSync(join(cwd, 'CLAUDE.md'), 'utf8'), '@AGENTS.md\n');
  assert.equal(toml.split('[mcp_servers.pocket]').length, 2); assert.match(toml, /^model = "x"/); assert.match(toml, /\[mcp_servers\.other\]\ncommand = "a"/);
  assert.deepEqual(Object.keys(json('.mcp.json').mcpServers).sort(), ['mine', 'pocket']); assert.deepEqual(json('.gemini/settings.json').context.fileName, ['GEMINI.md', 'AGENTS.md']);
  assert.deepEqual(json('.pocket/created.json').sort(), ['.gemini/settings.json', 'CLAUDE.md']);
});

test('MCP: handshake, tools, a played game with pictures, guides, errors', { skip, timeout: 60000 }, async () => {
  const cwd = folder('mcp'); run(['start', 'sms', 'shmup'], { cwd });
  const p = spawn(process.execPath, [cli, 'mcp', '--root', cwd], { stdio: ['pipe', 'pipe', 'inherit'] }), waiting = new Map(); let buf = '', n = 0;
  p.stdout.on('data', (d) => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); assert.equal(m.jsonrpc, '2.0'); waiting.get(m.id)?.(m); } });
  const call = (method, params) => new Promise((res) => { const id = ++n; waiting.set(id, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const hi = (await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result; assert.equal(hi.protocolVersion, '2025-06-18'); assert.equal(hi.serverInfo.name, 'pocket');
  assert.equal((await call('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25'); p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  const { tools } = (await call('tools/list')).result; assert.ok(tools.length > 15); for (const t of tools) { assert.match(t.name, /^[a-zA-Z0-9_-]{1,64}$/); assert.equal(t.inputSchema.type, 'object'); assert.ok(t.description.length < 1024); }
  assert.deepEqual(tools.find((t) => t.name === 'examples_use').inputSchema.required, ['system', 'game']); assert.ok(!tools.some((t) => t.name.startsWith('files_')), 'the agent has its own file tools');
  const play = (await call('tools/call', { name: 'game_play', arguments: { script: [{ wait: 150 }, { press: ['a'] }, { wait: 60 }, { shot: 'x' }] } })).result; assert.equal(play.isError, false, play.content[0].text); assert.equal(play.content[1].type, 'image'); assert.equal(Buffer.from(play.content[1].data, 'base64').subarray(1, 4).toString(), 'PNG');
  assert.equal((await call('tools/call', { name: 'nope', arguments: {} })).result.isError, true); assert.equal((await call('what/ever')).error.code, -32601);
  const { resources } = (await call('resources/list')).result; assert.ok(resources.length > 20); assert.match((await call('resources/read', { uri: resources[0].uri })).result.contents[0].text, /^# /); assert.ok((await call('resources/read', { uri: 'pocket://kb/none' })).error);
  const end = new Promise((r) => p.on('exit', r)); p.stdin.end(); assert.equal(await end, 0);
});

test('files come over HTTP once, then from the cache; a protected studio is explained', { skip, timeout: 60000 }, async () => {
  const cwd = folder('net'), lone = folder('lone'), copy = join(lone, 'pocket.mjs'); writeFileSync(copy, readFileSync(cli)); let hits = 0, locked = false;
  const s = createServer((q, r) => { hits++; if (locked) { r.writeHead(401).end('sign in'); return; } const f = join(vendor, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace('/vendor/', '')); if (!existsSync(f)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': 'application/octet-stream' }).end(readFileSync(f)); });
  await new Promise((r) => s.listen(0, r)); const env = { ...process.env, POCKET_BASE: `http://127.0.0.1:${s.address().port}/vendor/`, POCKET_CACHE: join(dir, 'cache') };
  const go = (args, e = env) => new Promise((res) => { const p = spawn(process.execPath, [copy, ...args], { cwd, env: e }); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); p.on('exit', (code) => res({ code, out: o })); });
  let r = await go(['start', 'nes', 'puzzle']); assert.equal(r.code, 0, r.out); r = await go(['build']); assert.equal(r.code, 0, r.out); const first = hits; assert.ok(first > 3);
  r = await go(['build']); assert.equal(r.code, 0); assert.equal(hits, first, 'the second build asks the network for nothing');
  locked = true; r = await go(['build'], { ...env, POCKET_CACHE: join(dir, 'cache2') }); assert.equal(r.code, 1); assert.match(r.out, /asks for a sign-in/); s.close();
  assert.match((await go(['build'], { ...process.env, POCKET_BASE: '', POCKET_CACHE: join(dir, 'cache3') })).out, /Set POCKET_BASE/);
});

test('PNG files of every common kind are read exactly', { skip }, () => {
  const cwd = folder('png'), all = JSON.parse(readFileSync(join(root, 'tests/unit/png-samples.json'), 'utf8'));
  for (const [name, s] of Object.entries(all)) {
    writeFileSync(join(cwd, name + '.png'), Buffer.from(s.png, 'base64')); const r = run(['_png', name + '.png'], { cwd }); assert.equal(r.code, 0, name + r.err);
    const [size, b64] = r.out.trim().split(' '); assert.equal(size, s.w + 'x' + s.h, name); assert.ok(Buffer.from(b64, 'base64').equals(Buffer.from(s.rgba, 'base64')), name);
  }
});
