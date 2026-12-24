/* Real-parser diagnostics for the touch editor (Monaco has its own workers). */
import { parse } from 'acorn';
import { extOf } from '../core/paths';

export interface Diag { from: number; to: number; severity: 'error' | 'warning'; message: string; source: string }

const looksLikeModule = (code: string) => /(^|[\n;])\s*(import\s*[\w{*'"(]|export\s)/.test(code);

export function jsDiagnostics(code: string, offset = 0, module = looksLikeModule(code)): Diag[] {
  try { parse(code, { ecmaVersion: 'latest', sourceType: module ? 'module' : 'script', allowHashBang: true, allowAwaitOutsideFunction: true }); return []; }
  catch (e: any) {
    if (typeof e.pos !== 'number') return [];
    const from = offset + e.pos;
    return [{ from, to: from + (e.pos < code.length ? 1 : 0), severity: 'error', source: 'syntax', message: String(e.message).replace(/\s*\(\d+:\d+\)\s*$/, '') }];
  }
}
export function htmlDiagnostics(code: string): Diag[] {
  const out: Diag[] = [], re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    const attrs = m[1];
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const type = ((/\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs) || [])[1] || '').toLowerCase();
    if (type && type !== 'module' && type !== 'text/javascript' && type !== 'application/javascript') continue;
    out.push(...jsDiagnostics(m[2], m.index + m[0].indexOf('>') + 1, type === 'module'));
  }
  return out;
}
export function cssDiagnostics(code: string): Diag[] {
  const out: Diag[] = [], stack: number[] = [], n = code.length;
  const d = (from: number, message: string) => out.push({ from, to: Math.min(n, from + 1), severity: 'error', source: 'css', message });
  for (let i = 0; i < n; i++) {
    const c = code[i];
    if (c === '/' && code[i + 1] === '*') { const e = code.indexOf('*/', i + 2); if (e < 0) { d(i, 'This comment is never closed.'); break; } i = e + 1; continue; }
    if (c === '"' || c === "'") { let j = i + 1; while (j < n && code[j] !== c && code[j] !== '\n') { if (code[j] === '\\') j++; j++; } i = j; continue; }
    if (c === '{') stack.push(i);
    else if (c === '}') { if (stack.length) stack.pop(); else d(i, 'Unexpected "}" with no matching "{".'); }
  }
  stack.forEach((p) => d(p, 'This "{" is never closed.'));
  return out;
}
export function jsonDiagnostics(code: string): Diag[] {
  if (!code.trim()) return [];
  try { JSON.parse(code); return []; }
  catch (e: any) {
    const m = /position (\d+)/.exec(e.message), pos = m ? Math.min(Number(m[1]), code.length) : 0;
    return [{ from: pos, to: Math.min(code.length, pos + 1), severity: 'error', source: 'json', message: String(e.message) }];
  }
}
export function diagnosticsFor(path: string): ((code: string) => Diag[]) | null {
  const e = extOf(path);
  if (e === 'js' || e === 'mjs' || e === 'cjs') return (c) => jsDiagnostics(c, 0, looksLikeModule(c) || e === 'mjs');
  if (e === 'html' || e === 'htm') return htmlDiagnostics;
  if (e === 'css') return cssDiagnostics;
  if (e === 'json' || e === 'webmanifest') return jsonDiagnostics;
  return null;
}
