/* Endless-loop guard. Project scripts get a tiny countdown at the start of every loop body:
     while (busy) { …  ->  while (busy) {if(--__pfN[0]<0)__pfL("app.js:12"); …
   Every few thousand turns __pfL looks at the clock. When one task has kept the page busy for about four seconds, it
   throws an ordinary Error that names the file and line, so the page and the studio stay usable. Nothing is moved to
   another line, and `Shift` records the added columns so error positions still point at the code the user wrote. */

export interface Edit { from: number; to: number; text: string }
/** On this (1-based) line, `len` columns were added after 0-based column `col` of the original. */
export interface Shift { line: number; col: number; len: number }

const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);
const GUARD_MAX = 500_000;

/** Engine builds, minified files and large libraries are left alone: they are not where a beginner's loop hangs, and they are slow to rewrite. */
export function guardable(path: string, code: string): boolean {
  if (code.length > GUARD_MAX || !/\b(for|while|do)\b/.test(code)) return false;
  if (/(^|\/)(node_modules|vendor|vendors|third[_-]?party|bower_components|Build|TemplateData|dist)\//.test(path) || /[.-](min|bundle|prod|production)\.[cm]?js$/i.test(path)) return false;
  // A function whose text is made into a worker or a frame runs where the countdown does not exist, and would stop at its first loop.
  if (/\bnew\s+Blob\b/.test(code) && /\b(Shared)?Worker\b|\baddModule\b/.test(code)) return false;
  if (/^\s*(\/\*!|\/\/!)/.test(code) && code.length > 100_000) return false;
  const lines = code.split('\n').length;
  return !(code.length > 5000 && code.length / lines > 300) && !/[^\n]{20000}/.test(code);
}

const kids = (n: any): any[] => { const out: any[] = []; for (const k in n) { const v = n[k]; if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === 'string') out.push(x); } else if (v && typeof v === 'object' && typeof v.type === 'string') out.push(v); } return out; };
/** `for (let i = 0; i < 8; i++)` with no loop inside and `i` left alone always ends, and soon. These are the hottest loops in games, so they get no check. */
function surelyShort(n: any): boolean {
  const d = n.type === 'ForStatement' && n.init?.type === 'VariableDeclaration' && n.init.kind === 'let' && n.init.declarations.length === 1 && n.init.declarations[0], t = n.test, u = n.update;
  if (!d || d.id.type !== 'Identifier' || typeof d.init?.value !== 'number' || t?.type !== 'BinaryExpression' || t.left.name !== d.id.name || typeof t.right.value !== 'number' || Math.abs(t.right.value - d.init.value) > 65536) return false;
  const i = d.id.name, up = t.operator === '<' || t.operator === '<=', down = t.operator === '>' || t.operator === '>=';
  if (!(u?.type === 'UpdateExpression' && u.argument.name === i && (up ? u.operator === '++' : down && u.operator === '--'))) return false;
  const todo = [n.body];
  while (todo.length) {
    const x = todo.pop();
    if (LOOPS.has(x.type)) return false;
    const to = x.type === 'AssignmentExpression' ? x.left : x.type === 'UpdateExpression' ? x.argument : null;
    if (to && to.type !== 'MemberExpression' && (to.type !== 'Identifier' || to.name === i)) return false;
    todo.push(...kids(x));
  }
  return true;
}

/** The insertions for every loop in a parsed script. `where(line)` names the place in the user's own file. `ast` is ESTree with start/end (acorn). */
export function loopEdits(ast: unknown, code: string, where: (line: number) => string, /** Also the loops that surely end (for tests). */ all = false): Edit[] {
  const out: Edit[] = [], starts = [0];
  for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineAt = (pos: number) => { let lo = 0, hi = starts.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (starts[m] <= pos) lo = m; else hi = m; } return lo + 1; };
  const todo: any[] = [ast];
  while (todo.length) {
    const n = todo.pop();
    if (LOOPS.has(n.type) && (all || !surelyShort(n))) {
      const check = 'if(--__pfN[0]<0)__pfL(' + JSON.stringify(where(lineAt(n.start))) + ');', b = n.body;
      if (b.type === 'BlockStatement') out.push({ from: b.start + 1, to: b.start + 1, text: check });
      else out.push({ from: b.start, to: b.start, text: '{' + check }, { from: b.end, to: b.end, text: '}' });
    }
    todo.push(...kids(n));
  }
  return out;
}

/** Applies non-overlapping edits. */
export function applyEdits(code: string, edits: Edit[]): { code: string; shifts: Shift[] } {
  if (!edits.length) return { code, shifts: [] };
  // At one position, a closing brace belongs before whatever opens next.
  const list = edits.map((e, i) => ({ ...e, i })).sort((a, b) => a.from - b.from || (a.text === '}' ? 0 : 1) - (b.text === '}' ? 0 : 1) || a.i - b.i);
  const shifts: Shift[] = [], parts: string[] = [];
  let at = 0, line = 1, lineStart = 0;
  for (const e of list) {
    for (let i = code.indexOf('\n', lineStart); i >= 0 && i < e.from; i = code.indexOf('\n', lineStart)) { line++; lineStart = i + 1; }
    parts.push(code.slice(at, e.from), e.text); at = e.to;
    shifts.push({ line, col: e.from - lineStart, len: e.text.length - (e.to - e.from) });
  }
  parts.push(code.slice(at));
  return { code: parts.join(''), shifts };
}

/** A 1-based column in the changed code, as a column of the code before the edits. */
export function unshift(shifts: Shift[] | undefined, line: number, col: number): number {
  let c = col - 1;
  for (const s of shifts || []) {
    if (s.line !== line) { if (s.line > line) break; continue; }
    if (c < s.col) break;
    c = Math.max(s.col, c - s.len);
  }
  return c + 1;
}

/** The runtime half, as plain source (it also goes at the top of worker scripts, where nothing else of ours runs).
    One countdown is shared by all loops (a typed array was the cheapest counter measured): a top-level `const` in a classic script is visible to every later script and module. */
export const GUARD_JS = 'const __pfN=new Int32Array([2000]),__pfL=(' + guardRuntime.toString().replace(/\s*\n\s*/g, ' ') + ')();';

// Its text is put on one line, so that a worker's own lines keep their numbers: only /* */ comments and explicit semicolons here.
function guardRuntime() {
  let left = 2000, spent = 0, last = 0, busy = false, seen: Record<string, boolean> = {};
  const clock = performance, chan = new MessageChannel();
  /* This message arrives only when the page gives control back to the browser. Awaiting inside a loop is not enough: that hangs a page too. */
  chan.port1.onmessage = function () { busy = false; };
  if ((chan.port1 as any).unref) (chan.port1 as any).unref();
  return function (at: string) {
    const now = clock.now();
    if (!busy) { busy = true; spent = 0; last = now; chan.port2.postMessage(0); __pfN[0] = left; return; }
    const d = now - last; last = now;
    spent += Math.min(d, 1000);   /* a dialog, a breakpoint or a sleeping laptop is not a busy loop */
    const limit = seen[at] ? 1 : 4;   /* a loop that already hung once gets less time */
    if (spent > limit * 1000) {
      __pfN[0] = 0; seen[at] = true;   /* the next loop in this task stops at once, whatever catches this error */
      throw new Error('This loop ran for ' + limit + ' second' + (limit > 1 ? 's' : '') + ' without stopping (' + at + '). If it is meant to, turn off "Stop endless loops" in Settings.');
    }
    left = d < 2 ? Math.min(left * 2, 65536) : d > 20 ? Math.max(left >> 2, 1) : left;
    __pfN[0] = left;
  };
}
declare const __pfN: Int32Array;
