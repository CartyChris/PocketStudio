// When the preview may use the copy of React this site ships (lib/preview/npm-local.ts), and when it must not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'npm-local.mjs');
await build({ stdin: { contents: "export * from './lib/preview/npm-local'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const N = await import(out);
const all = ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'];

test('the version named in the code is the one that is installed', () => {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
  assert.equal(N.REACT_VERSION, lock['node_modules/react'].version);
  assert.equal(N.REACT_VERSION, lock['node_modules/react-dom'].version);
});

test('only React: the local copy; one other package: the CDN for everything', () => {
  assert.equal(N.onlyLocalReact(all, {}), true);
  assert.equal(N.onlyLocalReact(['react'], { react: '^19.0.0', dom: '^19.0.0' }), true);
  for (const other of ['canvas-confetti', 'react-router', 'react-dom/server', 'react/jsx-dev-runtime', 'three', '@scope/react', 'constructor'])
    assert.equal(N.onlyLocalReact([...all, other], {}), false, other);
  assert.equal(N.onlyLocalReact([], {}), false, 'no React at all');
});

test('a version the project asks for is respected', () => {
  const yes = ['', '19', '19.3', '19.3.1', '^19', '^19.0.0', '^19.3.1', '~19.3.0'], no = ['18', '^18.3.1', '19.0.0', '19.2', '^19.4.0', '^19.3.2', '~19.2.0', '^20', '^19.0.0-rc.1'];
  for (const v of yes) assert.equal(N.allows(v, '19.3.1'), true, v);
  for (const v of no) assert.equal(N.allows(v, '19.3.1'), false, v);
  assert.equal(N.onlyLocalReact(all, { react: '^19.0.0', dom: '^18.0.0' }), false, 'react-dom counts too');
});

test('the files are fetched once, and a failure is tried again', async () => {
  const real = globalThis.fetch, asked = []; let up = false;
  globalThis.fetch = async (u) => { asked.push(u); return up ? new Response('// ' + u) : new Response('<!doctype html>'); };
  try {
    await assert.rejects(N.localReact('http://x/vendor/'));
    up = true; asked.length = 0;
    const f = await N.localReact('http://x/vendor'); await N.localReact('http://x/vendor/');
    assert.equal(asked.length, 5); assert.ok(asked.every((u) => u.startsWith('http://x/vendor/npm/react-' + N.REACT_VERSION + '/')));
    assert.deepEqual(Object.keys(f).sort(), ['core.js', 'jsx-runtime.js', 'react-dom-client.js', 'react-dom.js', 'react.js']);
  } finally { globalThis.fetch = real; }
});
