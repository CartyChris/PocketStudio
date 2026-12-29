// Sharing: project links (round trip, limits, bombs, hostile content), what is left out and why (keys with
// look-alikes that must pass), and saving to GitHub against a scripted server. Nothing here touches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'share.mjs');
await build({ stdin: { contents: ['link', 'pick', 'secrets'].map((f) => `export * from './lib/share/${f}';`).join('\n') + "\nexport * from './lib/core/ziplite';", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const S = await import(out);

const deflate = (b) => new Uint8Array(deflateRawSync(b, { level: 9 }));
const inflate = (b, cap) => { try { return new Uint8Array(inflateRawSync(b, { maxOutputLength: cap })); } catch (e) { throw e.code === 'ERR_BUFFER_TOO_LARGE' ? Object.assign(new Error('x'), { name: 'TooBig' }) : e; } };
const enc = new TextEncoder();
const text = (path, t) => ({ path, text: t, bytes: enc.encode(t) });
/** A link around any bytes, as an attacker would make it. */
const forge = (raw, crc = S.crc32(raw)) => { const z = deflate(raw), b = Buffer.alloc(4 + z.length); b.writeUInt32BE(crc); b.set(z, 4); return '#s=1.' + b.toString('base64url'); };
const forged = (v) => forge(enc.encode(typeof v === 'string' ? v : JSON.stringify(v)));
const open = (h) => S.unpackLink(h, inflate);

test('link: round trip with odd text, a picture and an odd name', () => {
  const png = Uint8Array.from({ length: 900 }, (_, i) => (i * 73) & 255);
  const files = [text('index.html', '<h1>Zoë 🎮 \u2028 </h1>\r\n'), text('src/a b.js', ''), { path: 'img/x.png', bytes: png }, text('.gitignore', 'x')];
  const h = S.packLink('  My\n game \u202e gpj ', files, deflate);
  assert.match(h, /^s=1\.[\w-]+$/);
  const r = open('#' + h);
  assert.equal(r.name, 'My game gpj');
  assert.deepEqual(r.files.map((f) => [f.path, f.text]), files.map((f) => [f.path, f.text]));
  assert.deepEqual(r.files[2].bytes, png);
  assert.equal(r.bytes, files.reduce((n, f) => n + f.bytes.length, 0));
  assert.ok(S.isShareHash('#' + h)); assert.ok(!S.isShareHash('#section')); assert.ok(!S.isShareHash(''));
  assert.deepEqual([1, 32768, 32769, 204800, 204801].map(S.reach), ['everywhere', 'everywhere', 'most', 'most', 'too long']);
});

test('link: damage, cuts, other versions and wrong checksums are refused in plain words', () => {
  const h = S.packLink('x', [text('a.js', 'let a = 1;'.repeat(50) + Math.PI)], deflate);
  for (let i = 1; i < h.length - 4; i += 3) assert.throws(() => open(h.slice(0, i)), /damaged|does not hold/);
  assert.throws(() => open(forge(enc.encode('{"n":"x","f":[["a","b"]]}'), 1)), /damaged/);
  assert.throws(() => open('#s=2.abcdefghij'), /newer PocketStudio/);
  assert.throws(() => open('#s=1.abc$def+ghi/'), /damaged/);
  assert.throws(() => open('#s=1.' + 'A'.repeat(S.MAX_ADDRESS)), /too long/);
});

test('link: a bomb stops at the cap', () => {
  assert.throws(() => open(forge(new Uint8Array(64 * 1024 * 1024), 0)), /more than 8 MB/);
  // The streaming cap: a decoder that would go on for ever is stopped soon after the limit.
  let made = 0;
  class Endless { constructor(f) { this.f = f; } push() { made += 1 << 20; this.f(new Uint8Array(1 << 20)); } }
  assert.throws(() => S.capped(Endless)(new Uint8Array(1 << 20), S.MAX_RAW), (e) => e.name === 'TooBig');
  assert.ok(made <= S.MAX_RAW + (1 << 20), 'at most one step over the cap');
  // Pieces arrive in order, and only the last call says it is the last.
  const calls = [];
  class Echo { constructor(f) { this.f = f; } push(c, end) { calls.push(end); this.f(c.slice()); } }
  const src = Uint8Array.from({ length: 2500 }, (_, i) => i & 255);
  assert.deepEqual(S.capped(Echo)(src, 9999), src); assert.deepEqual(calls, [false, false, true]);
});

test('link: hostile paths, shapes and counts are refused', () => {
  for (const p of ['../x', '/etc/passwd', 'a/../../b', '.git', 'a/.git/config', 'C:\\x', 'a//b', './a', ' a', '', '__proto__', 'constructor', 'a/prototype', 'x'.repeat(241), 'a\u0000b', '\u202egpj.js'])
    assert.throws(() => open(forged({ n: 'x', f: [[p, 'y']] })), /not allowed/, JSON.stringify(p));
  assert.throws(() => open(forged({ n: 'x', f: [['a.js', '1'], ['A.js', '2']] })), /not allowed/);
  for (const v of [null, 1, 'x', [], {}, { f: {} }, { f: [] }, { f: [1] }, { f: [['a']] }, { f: [['a', 1]] }, { f: [['a', 'b', 2]] }, { f: [['a', 'b', 1, 1]] }, '{"__proto__":{"f":[["a","b"]]}}', '{'])
    assert.throws(() => open(forged(v)), /does not hold/, JSON.stringify(v));
  assert.throws(() => open(forged({ f: [['x.wasm', 'AAAA', 1]] })), /kind of file/);
  assert.throws(() => open(forged({ f: [['x.png', '***', 1]] })), /damaged/);
  assert.throws(() => open(forged({ f: Array.from({ length: 501 }, (_, i) => ['f' + i, '']) })), /more than 500/);
  assert.throws(() => open(forged({ f: [['a', 'x'.repeat(2 * 1024 * 1024 + 1)]] })), /over 2 MB/);
  assert.equal(open(forged({ n: { toString: 1 }, f: [['a', 'b']] })).name, 'Shared project');
  assert.equal(open(forged({ n: '😀'.repeat(100), f: [['a', 'b']] })).name, '😀'.repeat(60));
  assert.equal({}.polluted, undefined);
  assert.equal(S.packLink('x', Array.from({ length: 501 }, (_, i) => text('f' + i, '')), deflate), '', 'never makes a link that cannot be opened');
});

// Made-up values with the right shape. None was ever a key.
const R = 'aB3dE5fG7hJ9kL1mN2pQ4rS6tU8vW0xY1zA2bC3dE4f';
const FAKE = {
  'Private key': '-----BEGIN RSA PRIVATE ' + 'KEY-----', 'AI provider key': 'sk-' + R, 'GitHub token': 'ghp_' + R.slice(0, 36), 'Google key': 'AIza' + R.slice(0, 35),
  'Amazon key': 'AKIA' + 'Q3EGR7TKZ5LWM2XJ', 'Stripe key': 'sk_live_' + R.slice(0, 24), 'Slack token': 'xoxb-' + '123456789012-' + R.slice(0, 24), 'npm token': 'npm_' + R.slice(0, 36), 'GitLab token': 'glpat-' + R.slice(0, 20),
  'SendGrid key': 'SG.' + R.slice(0, 22) + '.' + R, 'Discord webhook': 'https://discord.com/api/webhooks/123456/' + R + R, 'Supabase service key': 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from('{"role":"service_role","iss":"fake"}').toString('base64url') + '.' + R
};
test('keys: every known shape is found with its line, and the key itself is not repeated', () => {
  for (const [kind, k] of Object.entries(FAKE)) {
    const found = S.findSecrets('// hi\n\nconst a = "' + k + '";\n');
    assert.deepEqual(found, [{ kind, line: 3 }], kind);
    assert.ok(!JSON.stringify(found).includes(k.slice(8, 20)));
  }
  for (const k of ['sk-ant-api03-' + R, 'sk-or-v1-' + '0123456789abcdef'.repeat(4), 'sk-proj-' + R, 'github_pat_' + R, 'gsk_' + R, 'hf_' + 'aBcDeFgHiJkLmNoPqRsTuVwXyZaBcDeFgH', '-----BEGIN OPENSSH PRIVATE ' + 'KEY-----', '-----BEGIN ' + 'PRIVATE KEY-----']) assert.equal(S.findSecrets(k).length, 1, k.slice(0, 14));
});
test('keys: look-alikes in ordinary code pass', () => {
  for (const t of ['.sk-circle-fade-dot-animation-1200ms-long-name { }', '<div class="sk-loading-skeleton-item-3-large">', 'sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', 'task-1234567890abcdefghij1234', 'AIza' + 'X'.repeat(35), 'AIzaYOUR_API_KEY_GOES_HERE_1234567890abc', 'ghp_your_token', 'placeholder="github_pat_…"',
    '-----BEGIN PUBLIC KEY-----', '-----BEGIN CERTIFICATE-----', 'const apiKey = prompt("Your key")', 'password: "hunter2"', 'data:image/png;base64,' + Buffer.from(R.repeat(30)).toString('base64'), 'AKIAEXAMPLE', 'integrity="sha384-' + R + '"',
    'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from('{"role":"anon","iss":"supabase"}').toString('base64url') + '.' + R, 'eyJhbGciOiJIUzI1NiJ9.eyJub3Rqc29u.' + R]) assert.deepEqual(S.findSecrets(t), [], t.slice(0, 40));
});
test('keys: a long hostile text is searched quickly', () => {
  const t = Date.now();
  for (const s of ['sk-'.repeat(300000), 'eyJ'.repeat(300000), 'eyJ' + 'a.eyJ'.repeat(100000), '-----BEGIN '.repeat(90000), 'SG.'.repeat(300000), 'A'.repeat(900000), 'ghp_'.repeat(200000)]) S.findSecrets(s);
  assert.ok(Date.now() - t < 4000, (Date.now() - t) + ' ms');
});

test('left out: key files, saves, big files and keys, each with a reason', async () => {
  const bin = (id, size, mime) => ({ bin: true, id, size, mime });
  const files = {
    'index.html': 'hi', 'app.js': 'x\nk="' + FAKE['Google key'] + '"', '.env': 'A=1', 'api/.env.local': 'A=1', 'prod.env': 'A=1', 'environment.js': 'ok', 'id_rsa': 'x', '.npmrc': 'x', 'certs/a.pem': 'x', 'saves/g.srm': bin('s', 9, 'application/octet-stream'),
    'a.png': bin('a', 100, 'image/png'), 'big.png': bin('b', 90000, 'image/png'), 'song.mp3': bin('m', 100, 'audio/mpeg'), 'gone.png': bin('gone', 100, 'image/png'), 'key.png': bin('k', 100, 'image/png'), 'bios/x.bin': bin('x', 9, 'application/octet-stream')
  };
  const read = async (id) => (id === 'gone' ? null : id === 'k' ? enc.encode('\u0000PNG ' + FAKE['GitHub token']) : new Uint8Array(10));
  const l = await S.pickFiles(files, read, 'link');
  assert.deepEqual(l.take.map((f) => f.path), ['a.png', 'environment.js', 'index.html']);
  assert.deepEqual(l.left.filter((x) => x.may).map((x) => x.path), ['app.js', 'key.png']);
  assert.match(l.left.find((x) => x.path === 'app.js').why, /Google key, line 2/);
  assert.equal(l.take.length + l.left.length, Object.keys(files).length, 'nothing disappears without a word');
  const g = await S.pickFiles(files, read, 'github', new Set(['app.js', '.env']));
  assert.deepEqual(g.take.map((f) => f.path), ['a.png', 'app.js', 'big.png', 'environment.js', 'index.html', 'song.mp3'], 'a key file cannot be allowed, a flagged file can');
});

let fflate = true; try { await import('fflate'); } catch { fflate = false; }
test('link: the same with the real compressor', { skip: fflate ? false : 'fflate is not installed here' }, async () => {
  const o = join(root, 'tests', '.out', 'share-deflate.mjs');
  await build({ stdin: { contents: "export * from './lib/share/deflate';", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: o, logLevel: 'error' });
  const D = await import(o), big = Array.from({ length: 9000 }, (_, i) => 'line ' + i * 7919).join('\n');
  const h = S.packLink('x', [text('a.txt', big), text('b.txt', '')], D.deflate);
  assert.equal(S.unpackLink('#' + h, D.inflate).files[0].text, big);
  assert.equal(open(h).files[0].text, big, 'the format is plain deflate');
  assert.throws(() => S.unpackLink(forge(new Uint8Array(64 * 1024 * 1024), 0), D.inflate), /more than 8 MB/);
  for (const cut of [20, 200, h.length - 30]) assert.throws(() => S.unpackLink(h.slice(0, cut), D.inflate), /damaged/);
});
test('whatever a link takes along, the link can be opened again', async () => {
  const files = { 'App.js': '1', 'app.js': '2', 'src/constructor/a.js': '3', 'big.txt': 'x'.repeat(2 * 1024 * 1024 + 1), 'empty.txt': '', "it's (1).js": '4' };
  const p = await S.pickFiles(files, async () => null, 'link'); assert.deepEqual(p.left.map((f) => f.path), ['app.js', 'big.txt', 'src/constructor/a.js']);
  assert.deepEqual(open(S.packLink('x', p.take, deflate)).files.map((f) => [f.path, f.text]), [['App.js', '1'], ['empty.txt', ''], ["it's (1).js", '4']]);
  assert.equal((await S.pickFiles(files, async () => null, 'github')).left.length, 0, 'GitHub keeps them all');
});
