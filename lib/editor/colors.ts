/* Colours written in a style sheet: where they are, and how to change one and keep the way it was written. */
export interface ColorAt { from: number; to: number; hex: string }

// A # colour counts after a colon, comma, bracket or space inside a value, so #names and "#links" do not.
const RE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b(?![\w-])|\b(?:rgb|hsl)a?\(\s*[\d.]+(?:deg)?[\s,]+[\d.]+%?[\s,]+[\d.]+%?(?:\s*[,/]\s*[\d.]+%?)?\s*\)/gi;
const two = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const parts = (s: string) => s.slice(s.indexOf('(') + 1, -1).trim().split(/[\s,/]+/);

function hexOf(s: string): string {
  if (s[0] === '#') { const h = s.slice(1).toLowerCase(); return '#' + (h.length < 6 ? [...h.slice(0, 3)].map((c) => c + c).join('') : h.slice(0, 6)); }
  const [a, b, c] = parts(s).map((x) => parseFloat(x));
  if (/^rgb/i.test(s)) { const k = parts(s)[0].endsWith('%') ? 2.55 : 1; return '#' + two(a * k) + two(b * k) + two(c * k); }
  const l = c / 100, q = (b / 100) * Math.min(l, 1 - l), f = (n: number) => { const k = (n + a / 30) % 12; return 255 * (l - q * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return '#' + two(f(0)) + two(f(8)) + two(f(4));
}
export function findColors(text: string): ColorAt[] {
  const out: ColorAt[] = [];
  for (const m of text.matchAll(RE)) {
    const from = m.index!;
    if (m[0][0] === '#') { const before = text.slice(Math.max(0, from - 200), from), v = Math.max(before.lastIndexOf(':'), before.lastIndexOf(';'), before.lastIndexOf('{'), before.lastIndexOf('}')); if (before[v] !== ':' || /["'\w]$/.test(before) || /^[^;{}]*\{/.test(text.slice(from, from + 200))) continue; }
    out.push({ from, to: from + m[0].length, hex: hexOf(m[0]) });
  }
  return out;
}
/** The new colour, written like the old one; see-through colours stay as see-through as they were. */
export function recolor(old: string, hex: string): string {
  if (old[0] === '#') {
    const a = old.length === 9 ? old.slice(7) : old.length === 5 ? old[4] + old[4] : '', n = hex + a;
    return /[A-F]/.test(old) && !/[a-f]/.test(old) ? n.toUpperCase() : n;
  }
  if (!/^rgb/i.test(old)) return hex;
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', '), alpha = parts(old)[3];
  return alpha === undefined ? 'rgb(' + rgb + ')' : 'rgba(' + rgb + ', ' + alpha + ')';
}
