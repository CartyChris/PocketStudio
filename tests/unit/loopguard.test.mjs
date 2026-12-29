// The endless-loop guard (lib/preview/loopguard.ts): every loop shape behaves the same with and without it, lines never
// move, columns map back, endless loops stop with a clear error, and the cost is small.
// The parser is acorn. Where it is not installed, the tests that need it are skipped; they run on GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'loopguard.mjs');
await build({ stdin: { contents: "export * from './lib/preview/loopguard'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const G = await import(out);
const acorn = await import('acorn').catch(() => null), skip = !acorn && 'acorn is not installed here';
const parse = (code) => acorn.Parser.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowAwaitOutsideFunction: true });
const guard = (code, all = false) => G.applyEdits(code, G.loopEdits(parse(code), code, (l) => 'app.js:' + l, all));
/** Runs a script in its own realm, like a page. `now` replaces the clock. */
function run(code, { now, guarded = false } = {}) {
  let tick = () => {};
  const ctx = vm.createContext({ log: [], setTimeout, performance: now ? { now } : performance, MessageChannel: class { constructor() { this.port1 = { onmessage: null }; tick = () => this.port1.onmessage(); this.port2 = { postMessage() {} }; } } });
  if (guarded) vm.runInContext(G.GUARD_JS, ctx);
  let error = null; const result = (() => { try { return vm.runInContext(code, ctx); } catch (e) { error = e; return undefined; } })();
  return { log: ctx.log, error, result, tick: () => tick(), ctx };
}

const SHAPES = {
  'for with block': 'for (let i = 0; i < 5; i++) { log.push(i); }',
  'for without block': 'for (let i = 0; i < 5; i++) log.push(i);\nlog.push("end")',
  'no semicolon, next line': 'let i = 0\nwhile (i < 3) i++\nlog.push(i)',
  'empty statement': 'let i = 0; while (i++ < 4); log.push(i); for (;i-- > 0;);\nlog.push(i)',
  'empty block': 'let i = 0; while (i++ < 4) {} log.push(i)',
  'do block': 'let i = 0; do { log.push(i) } while (++i < 3) log.push("x")',
  'do without block': 'let i = 0; do i++; while (i < 3); log.push(i)',
  'do without block or semicolon': 'let i = 0; do i++\nwhile (i < 3)\nlog.push(i)',
  'nested without blocks': 'for (let a = 0; a < 3; a++) for (let b = 0; b < 2; b++) while (b < 1) { b++; log.push(a + ":" + b) }',
  'nested, all bare': 'let n = 0; for (const a of [1, 2]) for (const b in { x: 1, y: 2 }) do n++; while (n % 3)\nlog.push(n)',
  'else belongs to the right if': 'for (const x of [1, 2, 3]) if (x > 1) if (x > 2) log.push("big"); else log.push("mid"); else log.push("small")',
  'loop as the body of if else': 'let i = 0; if (i) while (i < 9) i++; else for (; i < 2;) i++; log.push(i)',
  'labels, break and continue': 'outer: for (let i = 0; i < 4; i++) { inner: for (let j = 0; j < 4; j++) { if (j === 2) continue outer; if (i === 2) break outer; if (j === 0) continue inner; log.push(i * 10 + j) } }',
  'label on a bare loop': 'a: for (let i = 0; i < 3; i++) for (;;) { log.push(i); continue a }',
  'closures in a for header': 'const f = []; for (let i = 0, get = () => i; i < 3; i++) f.push(() => i + ":" + get()); log.push(...f.map((x) => x()))',
  'closures in the body': 'const f = []; for (const k in { a: 1, b: 2 }) f.push(() => k); for (const v of [1, 2]) { let w = v * 2; f.push(() => w) } log.push(...f.map((x) => x()))',
  'var and hoisting': 'log.push(typeof v, typeof g); for (var v = 0; v < 2; v++) { function g() { return 7 } } log.push(v, g())',
  'directive kept': 'function s() { "use strict"; for (const x of [1]) { try { undeclared = x } catch (e) { log.push(e.name) } } return this } log.push(s() === undefined)',
  'generators': 'function* g() { let i = 0; while (true) { const back = yield i++; if (back) return "done" } } const it = g(); log.push(it.next().value, it.next().value, it.next(1).value); for (const x of g()) { if (x > 2) break; log.push(x) }',
  'destructuring and try/finally': 'for (const [k, { v = 3 }] of Object.entries({ a: {}, b: { v: 1 } })) try { if (v === 1) continue; log.push(k, v) } finally { log.push("f") }',
  'return from a loop': 'const f = (n) => { while (true) { if (n-- < 0) return n } }; log.push(f(3)); const g = () => { for (;;) return 5 }; log.push(g())',
  'switch inside a loop': 'for (let i = 0; i < 4; i++) switch (i) { case 1: continue; case 2: break; default: log.push(i) }',
  'loop inside a switch case': 'switch (1) { case 1: for (const x of [1, 2]) log.push(x); case 2: while (log.length < 4) log.push("w") }',
  'loop in a class, template and arrow': 'class A { static { for (let i = 0; i < 2; i++) log.push(i) } m() { return `${(() => { let s = ""; for (const c of "ab") s = c + s; return s })()}` } } log.push(new A().m())',
  'regular expressions and comments': 'for (const s of ["a}b", "{"]) /* } */ log.push(s.replace(/[{}]/g, "")) // for (;;)\nlog.push("while (1) {}")',
  'strings with line breaks': 'for (const s of [`x\ny`]) log.push(s.length); while (log.length < 3) log.push(`\n`)',
  'an error inside': 'for (const x of [1, 2]) { log.push(x); if (x === 2) null.boom }',
  'with a comma and assignment body': 'let a = 0, b = 9; while (a < b) a++, b--; log.push(a, b); for (a = 0; a < 2; a++) [b] = [a]; log.push(b)',
  'unicode': 'const é = "→😀"; for (const c of é) log.push(c)'
};
for (const [name, code] of Object.entries(SHAPES)) test('same behaviour: ' + name, { skip }, () => {
  const a = run(code); for (const all of [true, false]) { const g = guard(code, all), b = run(g.code, { guarded: true });
  if (all) assert.match(g.code, /--__pfN\[0\]/); assert.equal(g.code.split('\n').length, code.split('\n').length, 'no lines added');
  assert.deepEqual([...b.log], [...a.log]); assert.equal(b.error?.name + ': ' + b.error?.message, a.error?.name + ': ' + a.error?.message); }
});

test('async loops: await, for await and async generators', { skip }, async () => {
  const code = 'async function* g() { for (let i = 0; i < 3; i++) { await null; yield i } }\n(async () => { for await (const x of g()) log.push(x); for (const p of [1, 2]) log.push(await Promise.resolve(p)); let n = 0; while (n < 3) { await null; n++ } log.push("n" + n) })()';
  const a = run(code), b = run(guard(code).code, { guarded: true }); await a.result; await b.result; assert.deepEqual([...b.log], [...a.log]); assert.equal(a.log.length, 6);
});

test('an endless loop stops after about four seconds and names its line', { skip }, () => {
  for (const code of ['let i = 0;\nwhile (true) { i++ }', 'let i = 0;\nfor (;;);', '\ndo {} while (true)', '\nfor (const x of (function* () { while (1) yield 1 })()) ;', '\nfor (let i = 0; i < 10; i--) for (let j = 0; j < 3; j++) ;']) {
    let t = 0; const r = run(guard(code).code, { guarded: true, now: () => (t += 50) });
    assert.match(r.error?.message || 'no error', /^This loop ran for 4 seconds without stopping \(app\.js:2\)\./, code); assert.equal(r.error.name, 'Error'); assert.ok(t >= 4000 && t < 5000, 'after ' + t + ' ms');
  }
});

test('in real time too', { skip }, () => { const at = performance.now(), r = run(guard('let n = 0; while (true) n++').code, { guarded: true }), ms = performance.now() - at; assert.match(r.error.message, /4 seconds/); assert.ok(ms > 3800 && ms < 6000, ms + ' ms'); });

test('catching the error does not keep the page hung', { skip }, () => {
  let t = 0; const r = run(guard('let c = 0; while (true) { try { while (true) ; } catch (e) { c++ } }').code, { guarded: true, now: () => (t += 50) }); assert.match(r.error.message, /without stopping/);
});

test('giving control back starts the clock again; awaiting alone does not', { skip }, () => {
  let t = 0; const r = run('', { guarded: true, now: () => (t += 10) }), again = guard('{ let i = 0; while (i < 20000) i++; }').code;
  for (let i = 0; i < 60; i++) { vm.runInContext(again, r.ctx); r.tick(); }
  assert.ok(t > 5000, 'worked for longer than the limit in total: ' + t);
  assert.throws(() => { for (let i = 0; i < 400; i++) vm.runInContext(again, r.ctx); }, /without stopping/, 'without giving control back it adds up');
});

test('a dialog or a sleeping computer is not a busy loop', { skip }, () => {
  let t = 0, n = 0; const r = run(guard('{ let i = 0; while (i < 9000) i++; }').code, { guarded: true, now: () => (t += ++n === 2 ? 600000 : 1) }); assert.equal(r.error, null);
});

test('columns map back to the code before the guard', { skip }, () => {
  const code = 'a(); while (x) b.c(); for (;;) { d.e() }\nwhile (y) z()', g = guard(code), lines = g.code.split('\n'), before = code.split('\n');
  for (const [line, word] of [[1, 'a()'], [1, 'b.c'], [1, 'd.e'], [1, 'x)'], [2, 'z()'], [2, 'y)']]) assert.equal(G.unshift(g.shifts, line, lines[line - 1].indexOf(word) + 1), before[line - 1].indexOf(word) + 1, word);
  assert.equal(G.unshift(g.shifts, 1, lines[0].indexOf('__pfL') + 1), before[0].indexOf('b.c') + 1, 'inside the guard: the loop body'); assert.equal(G.unshift(undefined, 3, 8), 8);
});

test('works with a hand-made tree, so the parser is replaceable', () => {
  const code = 'while(1)x()', e = G.loopEdits({ type: 'Program', body: [{ type: 'WhileStatement', start: 0, end: 11, body: { type: 'ExpressionStatement', start: 8, end: 11 } }] }, code, (l) => 'f:' + l);
  assert.equal(G.applyEdits(code, e).code, 'while(1){if(--__pfN[0]<0)__pfL("f:1");x()}');
});

test('the runtime half takes one line, so worker lines keep their numbers', () => { assert.ok(!/\n/.test(G.GUARD_JS)); assert.doesNotThrow(() => new vm.Script(G.GUARD_JS)); });

test('what is left alone: large, minified, vendor and engine files', () => {
  const loop = 'for (;;) {}\n';
  assert.ok(G.guardable('src/game.js', loop)); assert.ok(G.guardable('lib/util.ts', loop)); assert.ok(!G.guardable('a.js', 'const x = 1;'));
  for (const p of ['vendor/three.js', 'js/phaser.min.js', 'Build/game.framework.js', 'node_modules/a/i.js', 'dist/x.js', 'a.bundle.js']) assert.ok(!G.guardable(p, loop), p);
  assert.ok(!G.guardable('a.js', 'function job() { ' + loop + ' }\nnew Worker(URL.createObjectURL(new Blob(["(" + job + ")()"])));'), 'its text runs where the countdown does not exist'); assert.ok(G.guardable('a.js', loop + 'save(new Blob([text]));'));
  assert.ok(!G.guardable('a.js', loop.repeat(50000))); assert.ok(!G.guardable('a.js', ('for(;;){' + 'a=1;'.repeat(300) + '}\n').repeat(10)));
});

test('short counted loops get no check; anything that could run on does', { skip }, () => {
  const has = (code) => /__pfL/.test(guard(code).code);
  for (const c of ['for (let i = 0; i < 8; i++) a[i] = i;', 'for (let y = 143; y >= 0; y--) { draw(y); s += y }', 'for (let i = 0; i <= 255; ++i) { t[i]++; const [q] = p; }']) assert.ok(!has(c), c);
  for (const c of ['for (let i = 0; i < n; i++) ;', 'for (let i = 0; i < 8; i--) ;', 'for (let i = 9; i > 0; i++) ;', 'for (let i = 0; i < 8; i++) { if (x) i = 0; }', 'for (let i = 0; i < 8; i++) { (() => i--)(); }', 'for (let i = 0; i < 8; i++) { [i] = [0]; }', 'for (var i = 0; i < 8; i++) f();', 'for (let i = 0; i < 1e9; i++) ;', 'for (let i = 0; i < 8; j++) ;', 'for (let i = 0; i < Infinity; i++) ;', 'for (let i = 0; ; i++) ;']) assert.ok(has(c), c);
  assert.equal(guard('for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) p(x, y)').code.split('__pfL').length, 2, 'the outer one of two keeps its check');
});

test('the cost of the guard', { skip }, () => {
  // A small, realistic inner loop. The share differs by machine, so the test only fails when it is clearly out of line.
  const body = 'n, a) { let s = 0; for (let i = 0; i < n; i++) { s = (s * 31 + a[i & 1023]) % 1000003; } return s }', g = guard('function costG(' + body).code;
  vm.runInThisContext(G.GUARD_JS); vm.runInThisContext('function costP(' + body + ';' + g);
  const data = Float64Array.from({ length: 1024 }, (_, i) => i / 7), time = (f) => { const t = performance.now(); f(5e6, data); return performance.now() - t; };
  let a = Infinity, b = Infinity; for (let i = 0; i < 12; i++) { a = Math.min(a, time(globalThis.costP)); b = Math.min(b, time(globalThis.costG)); }
  console.log('# guard cost: ' + ((b / a - 1) * 100).toFixed(1) + '% (' + a.toFixed(1) + ' ms -> ' + b.toFixed(1) + ' ms)'); assert.ok(b / a < 1.25, 'cost ' + (b / a));
});

const asm = acorn && await (async () => { const o = join(root, 'tests', '.out', 'loopguard-asm.mjs'); await build({ stdin: { contents: "export * from './lib/preview/assemble'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: o, logLevel: 'error', external: ['esbuild-wasm'] }); return import(o); })();
const make = (files, more = {}) => asm.assemble({ files, mode: 'preview', vendor: 'http://x/', getBlob: async () => undefined, ...more });

test('in a project: page scripts, modules and workers are guarded; your files, exports and the switch are not', { skip }, async () => {
  const files = {
    'index.html': '<!doctype html><html><head></head><body><script src="a.js"></script>\n<script>\nlet z = 0; while (z < 3) z++;\n</script><script type="module" src="m.js"></script></body></html>',
    'a.js': 'for (;;) break;\nnew Worker("w.js");', 'm.js': 'import "./n.js";\nnew Worker(new URL("./sub/mod.js", import.meta.url), { type: "module" });\nwhile (0);', 'n.js': 'export {}',
    'w.js': 'onmessage = () => { while (true) ; };', 'sub/mod.js': 'import { x } from "../dep.js"; for (const a of x) postMessage(a);', 'dep.js': 'export const x = [1]; do {} while (0);', 'vendor/big.js': 'for (;;) {}'
  };
  const r = await make(files), t = (k) => r.files[k]?.text || '';
  assert.match(t('@c/a.js'), /for \(;;\) \{if\(--__pfN\[0\]<0\)__pfL\("a\.js:1"\);break;\}/); assert.match(r.html, /__pfL\("index\.html:3"\)/); assert.match(t('@m/m.js'), /__pfL\("m\.js:3"\)/);
  assert.match(t('@m/m.js'), /new URL\("\.\/sub\/mod\.js", "https:\/\/pocketforge\.invalid\/m\.js"\)/, 'the address of a module is its place in the project');
  assert.match(t('@w/w.js'), /^const __pfN=.*__pfL\("w\.js:1"\)/); assert.match(t('@w/sub/mod.js'), /from "__PFURL__\(@w\/dep\.js\)"/); assert.match(t('@w/dep.js'), /__pfL\("dep\.js:1"\)/);
  assert.match(t('@rt/boot.js'), /^const __pfN=/); assert.ok(!/__pf[NL]/.test(t('a.js') + t('w.js')), 'the files the page can read are untouched');
  const col = t('@c/a.js').split('\n')[0].indexOf('break') + 1; assert.deepEqual(asm.mapLocation(r, 'a.js', 1, col), { file: 'a.js', line: 1, col: 10 });
  const own = await make({ 'index.html': '<body>\n<script defer id="s" async="">\nlet z = 0; while (z < 3) z++;\n</script><script type="module" async>\nlet q;\n</script>' }, { apart: true });
  assert.match(own.html, /<script id="s" src="__PFURL__\(@inline\/1\.js\)">\n\n<\/script><script type="module" async src="__PFURL__\(@inline\/2\.js\)">/); assert.match(own.files['@inline/1.js'].text, /^\nlet z = 0; while \(z < 3\).*__pfL\("index\.html:3"\)/);
  assert.deepEqual(asm.mapLocation(own, '@inline/1.js', 2, 1), { file: 'index.html', line: 3, col: 1 }); assert.deepEqual(asm.mapLocation(own, '@inline/2.js', 2, 1), { file: 'index.html', line: 5, col: 1 });
  const off = await make(files, { guard: false }), exp = await make(files, { mode: 'export' }); for (const x of [off, exp]) assert.ok(!/__pf[NL]\b/.test(JSON.stringify(x.files) + x.html));
});
