// Saving to GitHub (lib/github/push.ts) against a small scripted GitHub that keeps blobs, trees, commits and branches
// in memory. No network: every address that is not api.github.com fails the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'github-push.mjs');
await build({ stdin: { contents: "export * from './lib/github/push'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const G = await import(out);
const TOKEN = 'fake_token_for_tests_only_0000';
const enc = new TextEncoder(), text = (path, t) => ({ path, text: t, bytes: enc.encode(t) });
const id = (v) => createHash('sha1').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');

function server({ files = null, open = false, main = 'main', extra = {} } = {}) {
  const blobs = new Map(), trees = new Map(), commits = new Map(), refs = new Map(), log = [];
  const blob = (b) => { const s = id('blob' + Buffer.from(b).toString('hex')); blobs.set(s, Buffer.from(b)); return s; };
  const tree = (m) => { const s = id(['tree', ...Object.entries(m).sort()]); trees.set(s, m); return s; };
  const commit = (t, parents, message) => { const s = id(['commit', t, parents, message]); commits.set(s, { tree: t, parents, message }); return s; };
  if (files) refs.set(main, commit(tree(Object.fromEntries(Object.entries(files).map(([p, t]) => [p, blob(t)]))), [], 'start'));
  const S = {
    refs, commits, log, blob, tree, commit, open,
    at: (b) => Object.fromEntries(Object.entries(trees.get(commits.get(refs.get(b)).tree)).map(([p, s]) => [p, blobs.get(s).toString()])),
    fetch: async (url, init) => {
      assert.ok(url.startsWith('https://api.github.com/'), 'only GitHub: ' + url); assert.ok(!url.includes(TOKEN));
      assert.equal(init.headers.authorization, 'Bearer ' + TOKEN); assert.equal(init.redirect, 'error'); assert.equal(init.credentials, 'omit');
      const path = url.slice(22), key = init.method + ' ' + path, body = init.body ? JSON.parse(init.body) : null; log.push({ key, body });
      assert.ok(!(init.body || '').includes(TOKEN));
      const say = (status, v, h = {}) => new Response(JSON.stringify(v), { status, headers: h });
      for (const k in extra) if (key.startsWith(k)) { const r = extra[k](body, S); if (r) return r; }
      let m;
      if (key === 'GET /repos/kim/game') return say(200, { full_name: 'kim/game', private: !S.open, default_branch: main });
      if (!refs.size && path.startsWith('/repos/kim/game/git/')) return say(409, { message: 'Git Repository is empty.' });
      if ((m = /^GET \/repos\/kim\/game\/git\/ref\/heads\/(.+)$/.exec(key))) { const s = refs.get(decodeURIComponent(m[1])); return s ? say(200, { object: { sha: s } }) : say(404, { message: 'Not Found' }); }
      if ((m = /^GET \/repos\/kim\/game\/git\/commits\/(\w+)$/.exec(key))) return say(200, { tree: { sha: commits.get(m[1]).tree } });
      if ((m = /^GET \/repos\/kim\/game\/git\/trees\/(\w+)\?recursive=1$/.exec(key))) return say(200, { truncated: false, tree: Object.entries(trees.get(m[1])).map(([p, sha]) => ({ path: p, type: 'blob', sha })) });
      if ((m = /^PUT \/repos\/kim\/game\/contents\/(.+)$/.exec(key))) { const c = commit(tree({ [decodeURIComponent(m[1])]: blob(Buffer.from(body.content, 'base64')) }), [], body.message); refs.set(main, c); return say(201, { commit: { sha: c } }); }
      if (key === 'POST /repos/kim/game/git/blobs') { assert.equal(body.encoding, 'base64'); return say(201, { sha: blob(Buffer.from(body.content, 'base64')) }); }
      if (key === 'POST /repos/kim/game/git/trees') {
        const t = { ...trees.get(body.base_tree) };
        for (const e of body.tree) { assert.equal(e.mode, '100644'); if (e.sha === null) { if (!t[e.path]) return say(422, { message: 'GitRPC::BadObjectState' }); delete t[e.path]; } else t[e.path] = e.sha || blob(e.content); }
        return say(201, { sha: tree(t) });
      }
      if (key === 'POST /repos/kim/game/git/commits') return say(201, { sha: commit(body.tree, body.parents, body.message) });
      if ((m = /^PATCH \/repos\/kim\/game\/git\/refs\/heads\/(.+)$/.exec(key))) { assert.equal(body.force, false); const b = decodeURIComponent(m[1]); if (commits.get(body.sha).parents[0] !== refs.get(b)) return say(422, { message: 'Update is not a fast forward' }); refs.set(b, body.sha); return say(200, {}); }
      if (key === 'POST /repos/kim/game/git/refs') { const b = body.ref.replace('refs/heads/', ''); if (refs.has(b)) return say(422, { message: 'Reference already exists' }); refs.set(b, body.sha); return say(201, {}); }
      if (key === 'POST /user/repos') { assert.equal(body.private, true); return say(201, { full_name: 'kim/' + body.name, private: true, default_branch: 'main' }); }
      if (key.startsWith('GET /user/repos')) return say(200, [{ full_name: 'kim/game', private: true, permissions: { push: true } }, { full_name: 'kim/old', archived: true }, { full_name: 'zed/read', permissions: { push: false } }, { full_name: 'kim/web', private: false }]);
      return say(404, { message: 'Not Found' });
    }
  };
  return S;
}
const hub = (s) => new G.GitHub(TOKEN, s.fetch, () => 1e12);
const job = (over = {}) => ({ repo: 'kim/game', branch: 'main', folder: '', message: 'Save', files: [text('index.html', '<h1>hi</h1>'), { path: 'img/a.png', bytes: Uint8Array.from([0, 255, 10]) }], ...over });
const fails = (p, why, re) => assert.rejects(p, (e) => { assert.equal(e.why, why, e.message); if (re) assert.match(e.message, re); assert.ok(!e.message.includes(TOKEN)); return true; });

test('first save adds to a repository, the next one changes and removes only our files', async () => {
  const s = server({ files: { 'LICENSE': 'free', 'docs/a.md': 'keep' } }), steps = [];
  const a = await hub(s).push(job(), (x) => { if (steps.at(-1) !== x) steps.push(x); });
  assert.deepEqual(steps, ['repo', 'files', 'commit', 'branch']);
  assert.deepEqual(Object.keys(s.at('main')).sort(), ['LICENSE', 'docs/a.md', 'img/a.png', 'index.html']);
  assert.equal(a.url, 'https://github.com/kim/game/commit/' + s.refs.get('main')); assert.equal(s.commits.get(a.saved.commit).parents.length, 1);
  assert.ok(!JSON.stringify(a).includes(TOKEN)); assert.deepEqual(G.readSaved(JSON.parse(JSON.stringify(a.saved))), a.saved);
  const b = await hub(s).push(job({ files: [text('index.html', 'two')], last: a.saved }));
  assert.deepEqual(s.at('main'), { 'LICENSE': 'free', 'docs/a.md': 'keep', 'index.html': 'two' });
  await fails(hub(s).push(job({ files: [text('index.html', 'two')], last: b.saved })), 'same');
  assert.equal(s.log.filter((x) => x.key.startsWith('PATCH')).length, 2);
});
test('a file that stays on the device this time is not deleted on GitHub', async () => {
  const s = server({ files: { 'LICENSE': 'free' } }), files = [text('app/a.js', '1'), text('app/b.js', '2')], a = await hub(s).push(job({ files, folder: 'x' }));
  const b = await hub(s).push(job({ files: [text('app/a.js', '3')], folder: 'x', last: a.saved, keep: ['app/b.js'] }));
  assert.equal(s.at('main')['x/app/b.js'], '2'); assert.ok(b.saved.paths.includes('x/app/b.js'));
  await hub(s).push(job({ files: [text('app/a.js', '3')], folder: 'x', last: b.saved })); assert.equal(s.at('main')['x/app/b.js'], undefined);
});
test('binary files arrive byte for byte, and a folder keeps everything inside it', async () => {
  const s = server({ files: { 'index.html': 'mine' } });
  await hub(s).push(job({ folder: 'web/app/' }));
  assert.deepEqual(Object.keys(s.at('main')).sort(), ['index.html', 'web/app/img/a.png', 'web/app/index.html']); assert.equal(s.at('main')['index.html'], 'mine');
  assert.equal(s.log.find((x) => x.key.endsWith('/blobs')).body.content, 'AP8K');
});
test('an empty repository, and a new private one', async () => {
  const s = server(), r = await hub(s).create('game'); assert.deepEqual(r, { name: 'kim/game', open: false, main: 'main' });
  const a = await hub(s).push(job()); assert.equal(s.refs.get('main'), a.saved.commit); assert.equal(Object.keys(s.at('main')).length, 2);
  const e = server(); await hub(e).push(job({ branch: 'dev', files: [text('one.txt', '1')] })); assert.deepEqual(e.at('dev'), { 'one.txt': '1' });
  const one = server(); const o = await hub(one).push(job({ files: [text('one.txt', '1')] })); assert.equal(one.refs.get('main'), o.saved.commit);
});
test('a branch that moved is never overwritten, and a new branch keeps both', async () => {
  const s = server({ files: { 'LICENSE': 'free' } }), a = await hub(s).push(job()), theirs = s.commit(s.tree({ 'index.html': s.blob('theirs') }), [a.saved.commit], 'theirs');
  s.refs.set('main', theirs);
  const n = s.log.length; await fails(hub(s).push(job({ files: [text('index.html', 'mine')], last: a.saved })), 'moved', /Nothing was overwritten/);
  assert.ok(s.log.slice(n).every((x) => x.key.startsWith('GET')), 'nothing was even sent');
  const b = await hub(s).push(job({ files: [text('index.html', 'mine')], branch: 'mine/try 1'.replace(' ', '-'), last: a.saved, fresh: true }));
  assert.equal(s.refs.get('main'), theirs); assert.equal(s.at('mine/try-1')['index.html'], 'mine'); assert.deepEqual(s.commits.get(b.saved.commit).parents, [theirs]);
  await fails(hub(s).push(job({ branch: 'mine/try-1', fresh: true })), 'exists');
  s.refs.delete('main'); await fails(hub(s).push(job({ last: a.saved })), 'moved', /gone/);
});
test('someone saves at the same moment: the last step refuses', async () => {
  const s = server({ files: { 'LICENSE': 'free' }, extra: { 'POST /repos/kim/game/git/commits': (_b, S) => { S.refs.set('main', S.commit(S.tree({}), [S.refs.get('main')], 'quick')); } } });
  await fails(hub(s).push(job()), 'moved', /while saving/);
});
test('the first save does not replace files that differ', async () => {
  const s = server({ files: { 'index.html': 'someone else' } }), before = s.refs.get('main');
  await fails(hub(s).push(job()), 'exists', /index\.html is already in main/); assert.equal(s.refs.get('main'), before);
  const same = server({ files: { 'index.html': '<h1>hi</h1>' } }); await hub(same).push(job()); assert.ok(same.at('main')['img/a.png']);
  const dir = server({ files: { 'img': 'a file' } }); await fails(hub(dir).push(job()), 'exists');
});
test('a public repository needs a yes, and an unclear answer counts as public', async () => {
  const s = server({ files: { a: 'b' }, open: true });
  await fails(hub(s).push(job()), 'public', /^kim\/game is public/); assert.equal(s.log.length, 1);
  assert.equal((await hub(s).push(job({ publicOk: true }))).saved.open, true);
  await fails(hub(server({ extra: { 'GET /repos/kim/game': () => Response.json({ default_branch: 'main' }) } })).push(job()), 'public');
});
test('refusals and limits, in words, without the token', async () => {
  const on = (status, message = '', headers = {}) => hub(server({ files: { a: 'b' }, extra: { 'POST /repos/kim/game/git/trees': () => new Response(JSON.stringify({ message }), { status, headers }) } })).push(job());
  await fails(on(401), 'token', /did not accept/);
  await fails(on(403, 'Resource not accessible by personal access token ' + TOKEN), 'access', /Contents: Read and write.*…/);
  await fails(on(404), 'missing'); await fails(on(422, 'tree.path contains a malformed path'), 'invalid', /malformed/); await fails(on(500), 'server', /500/);
  await fails(on(403, '', { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(1e9 + 600) }), 'rate', /in 10 minutes/);
  await fails(on(403, 'You have exceeded a secondary rate limit', { 'retry-after': '60' }), 'rate', /a minute/); await fails(on(429), 'rate');
  await fails(new G.GitHub(TOKEN, async () => { throw new TypeError('failed with ' + TOKEN); }).push(job()), 'network');
  await fails(new G.GitHub(TOKEN, async () => Response.json({ private: true })).push(job()), 'server');
  await fails(hub(server({ extra: { 'POST /user/repos': () => new Response('{}', { status: 403 }) } })).create('x'), 'access', /github\.com\/new/);
  await fails(hub(server({ extra: { 'POST /user/repos': () => new Response('{}', { status: 422 }) } })).create('x'), 'invalid', /already/);
  for (const t of ['', 'short', TOKEN + '\nx: y', TOKEN + ' ', 'ключ'.repeat(8)]) assert.throws(() => new G.GitHub(t, () => assert.fail()), (e) => e.why === 'token' && (!t || !e.message.includes(t)));
});
test('names are checked before anything is sent', async () => {
  const h = new G.GitHub(TOKEN, () => assert.fail('sent'));
  for (const repo of ['x', 'a/b/c', '../x', 'a/..', 'a/b?x=1', 'a b/c', '-a/b']) await fails(h.push(job({ repo })), 'input');
  for (const branch of ['', '/a', 'a/', 'a..b', 'a b', '-a', 'a.lock', 'HEAD', 'a/.b', 'a~1', 'a:b']) await fails(h.push(job({ branch })), 'input');
  for (const folder of ['../a', '.git', 'a//b']) await fails(h.push(job({ folder })), 'input');
  await fails(h.push(job({ files: [text('../x', '')] })), 'input'); await fails(h.push(job({ files: [] })), 'input'); await fails(h.create('../x'), 'input');
  assert.equal(G.repoFrom(' https://github.com/kim/game.git '), 'kim/game'); assert.equal(G.repoFrom('github.com/kim/game/'), 'kim/game');
  assert.ok(G.goodBranch(G.newBranch(new Date(0)))); assert.equal(G.newBranch(new Date(0)), 'pocketstudio-19700101-0000');
  assert.equal(G.readSaved({ repo: 'a/b', branch: 'main', commit: 'x' }), null); assert.equal(G.readSaved(null), null);
  assert.deepEqual((await hub(server()).repos()).map((r) => [r.name, r.open]), [['kim/game', false], ['kim/web', true]]);
});
