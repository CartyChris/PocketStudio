// Go to symbol (lib/editor/outline.ts) and colours in style sheets (lib/editor/colors.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'outline.mjs');
await build({ stdin: { contents: "export * from './lib/editor/outline'; export * from './lib/editor/colors'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const O = await import(out);
const o = (path, text) => O.outline(path, text).map((s) => s.line + ' ' + s.name);

test('JavaScript and TypeScript', () => {
  assert.deepEqual(o('a.ts', `export async function load(x) {
  if (x) { go(); }
}
// function no() {}
const s = 'function no2() {';
class Hero extends Thing {
  constructor() { super(); }
  static jump(by: number): void {
    while (by) { by--; }
  }
  #hit = () => {};
}
export const draw = (ctx) => { };
const loud = async function () {};
interface Pos { x: number }
export type Way = 'a' | 'b';
const n = 3;
/*
function no3() {}
*/
let t = \`
function no4() {}
\`;
export default function () {}`), ['1 load', '6 Hero', '7 constructor', '8 jump', '11 #hit', '13 draw', '14 loud', '15 Pos', '16 Way']);
  assert.deepEqual(O.outline('a.js', 'class A {\n  b() {\n  }\n}').map((s) => s.depth), [0, 1]);
});
test('styles', () => {
  assert.deepEqual(o('a.css', '/* .no { } */\n.a,\n.b > c { color: red; }\n@media (max-width: 3px) {\n  .d { }\n}\n@keyframes spin { to { } }\n:root{--x:url("a{b")}'), ['2 .a, .b > c', '4 @media (max-width: 3px)', '5 .d', '7 @keyframes spin', '7 to', '8 :root']);
});
test('pages, with their scripts', () => {
  assert.deepEqual(o('a.html', '<main id="app">\n<h1>Hello <b>you</b></h1>\n<canvas id=game></canvas>\n<p>x</p>\n<script>\nfunction go() {}\n</script>'), ['1 main #app', '2 Hello you', '3 canvas #game', '6 go']);
});
test('Python, C and assembly', () => {
  assert.deepEqual(o('a.py', 'class A:\n  def b(self):\n    pass\nasync def c(): pass\n# def no(): pass'), ['1 A', '2 b', '4 c']); assert.deepEqual(O.outline('a.py', 'class A:\n    def b(self):\n        pass').map((s) => s.depth), [0, 1]);
  assert.deepEqual(o('main.c', '#include "x.h"\n#define SPEED 3\nstatic unsigned char x;\nvoid draw(void);\nstatic void move_hero(int by)\n{\n  if (by) { go(); }\n}\nint main(void) {\n  while (1) { }\n}\ntypedef struct {\n int a;\n} Pos;\nstruct Foe { int hp; };'), ['2 SPEED', '5 move_hero', '9 main', '12 Pos', '15 Foe']);
  assert.deepEqual(o('main.asm', 'Start:\n  lda #0 ; no:\n@loop:\n  bne @loop\n.proc nmi\n.endproc\n.macro ppu\nmain: jsr go\nSPEED = 3'), ['1 Start', '3 @loop', '5 nmi', '7 ppu', '8 main', '9 SPEED']);
  assert.deepEqual(o('a.md', '# One\ntext\n```\n# no\n```\n## Two'), ['1 One', '6 Two']); assert.deepEqual(o('a.json', '{}'), []);
});
test('big input stays quick', () => {
  const t = Date.now(); O.outline('a.js', 'function a() { return "x"; }\n'.repeat(20000)); O.outline('a.css', '.a { b: c; }\n'.repeat(20000)); O.outline('a.html', '<div id="a">\n'.repeat(20000)); O.outline('a.c', 'int a(int b) {\n}\n'.repeat(20000)); assert.ok(Date.now() - t < 2500, String(Date.now() - t));
});
test('go to line: numbers people type', () => {
  assert.deepEqual(O.parseLine('12', 100), [12, 1]); assert.deepEqual(O.parseLine(' 12:7 ', 100), [12, 7]); assert.deepEqual(O.parseLine('500', 100), [100, 1]); assert.deepEqual(O.parseLine('-1', 100), [100, 1], 'from the end'); assert.equal(O.parseLine('x', 100), null); assert.deepEqual(O.parseLine('0', 9), [1, 1]);
});

test('the picture a line points at', () => {
  const l = `<img src="art/a b.png"> url(x.webp) 'no.txt'`; assert.deepEqual(O.refAt(l, 12), { ref: 'art/a b.png', from: 11, to: 22 }); assert.equal(O.refAt(l, 30).ref, 'x.webp'); assert.equal(O.refAt(l, 3), null); assert.equal(O.refAt(l, 40), null);
});

test('colours: found with their place, turned into picker values and back in the same form', () => {
  const f = (t) => O.findColors(t).map((c) => t.slice(c.from, c.to) + '=' + c.hex);
  assert.deepEqual(f('a{color:#fff;b:#12abEF;c:#11223344;d:rgb(255, 0,10);e:rgba(1,2,3,.5);f:hsl(120 100% 50%)}'), ['#fff=#ffffff', '#12abEF=#12abef', '#11223344=#112233', 'rgb(255, 0,10)=#ff000a', 'rgba(1,2,3,.5)=#010203', 'hsl(120 100% 50%)=#00ff00']);
  assert.deepEqual(f('#header{} a[href="#abc"]{} .x{background:#ab} a:hover #abc{} '), [], 'names and links are not colours'); assert.deepEqual(f('a { --c: #0f0; }'), ['#0f0=#00ff00']);
  assert.equal(O.recolor('#fff', '#112233'), '#112233'); assert.equal(O.recolor('#FFF', '#aabbcc'), '#AABBCC'); assert.equal(O.recolor('#11223344', '#aabbcc'), '#aabbcc44'); assert.equal(O.recolor('#1234', '#aabbcc'), '#aabbcc44'); assert.equal(O.recolor('rgba(1,2,3,.5)', '#ff0000'), 'rgba(255, 0, 0, .5)'); assert.equal(O.recolor('rgb(1 2 3 / 50%)', '#ff0000'), 'rgba(255, 0, 0, 50%)'); assert.equal(O.recolor('rgb(1,2,3)', '#ff0000'), 'rgb(255, 0, 0)'); assert.equal(O.recolor('hsl(1 2% 3%)', '#ff0000'), '#ff0000');
});
