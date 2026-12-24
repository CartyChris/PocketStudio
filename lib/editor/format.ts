/* Formatting with js-beautify (MIT), loaded on first use. Returns null when unsupported. */
import { extOf } from '../core/paths';

export async function formatCode(path: string, src: string, tab: number): Promise<string | null> {
  const e = extOf(path);
  const opt = { indent_size: tab, indent_char: ' ', end_with_newline: true, preserve_newlines: true, max_preserve_newlines: 2, wrap_line_length: 0 };
  if (e === 'json' || e === 'webmanifest') return JSON.stringify(JSON.parse(src), null, tab) + '\n';
  if (!/^(js|mjs|cjs|jsx|ts|tsx|css|scss|less|html|htm|svg|xml)$/.test(e)) return null;
  const b = (await import('js-beautify')).default;
  if (/^(css|scss|less)$/.test(e)) return b.css(src, opt);
  if (/^(html|htm|svg|xml)$/.test(e)) return b.html(src, { ...opt, indent_inner_html: false, extra_liners: [], indent_scripts: 'normal', wrap_attributes: 'auto' });
  if (/^(ts|tsx|jsx)$/.test(e)) return b.js(src, { ...opt, e4x: true });
  return b.js(src, opt);
}

/** Smallest single change between two texts, so undo restores formatting in one step. */
export function minimalChange(a: string, b: string): { from: number; to: number; insert: string } | null {
  if (a === b) return null;
  let s = 0; const max = Math.min(a.length, b.length);
  while (s < max && a.charCodeAt(s) === b.charCodeAt(s)) s++;
  let e = 0; const maxE = max - s;
  while (e < maxE && a.charCodeAt(a.length - 1 - e) === b.charCodeAt(b.length - 1 - e)) e++;
  return { from: s, to: a.length - e, insert: b.slice(s, b.length - e) };
}
