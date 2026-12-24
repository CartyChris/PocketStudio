/* Themes: one table drives the app chrome, CodeMirror (via CSS variables) and
   Monaco (via defineTheme). Every theme states whether it is light or dark. */

export interface Theme {
  id: string; name: string; scheme: 'dark' | 'light'; accent: string;
  bg: string; panel: string; panel2: string; panel3: string; border: string; text: string; muted: string; faint: string;
  // syntax: keyword, string, number, comment, function, property, type, tag, attribute, operator
  kw: string; str: string; num: string; com: string; fn: string; prop: string; type: string; tag: string; attr: string; op: string;
}

export const THEMES: Theme[] = [
  { id: 'midnight', name: 'Midnight', scheme: 'dark', accent: '#5eead4', bg: '#0b0d12', panel: '#12151d', panel2: '#181c27', panel3: '#20263a', border: '#262c3b', text: '#e7eaf3', muted: '#8c95aa', faint: '#5b6378', kw: '#c4a7ff', str: '#a5e3a0', num: '#ffb38a', com: '#6b7592', fn: '#7cc4ff', prop: '#8fd8f0', type: '#ffd479', tag: '#ff8fa3', attr: '#ffd479', op: '#9aa6c4' },
  { id: 'oled', name: 'OLED black', scheme: 'dark', accent: '#5eead4', bg: '#000000', panel: '#08080a', panel2: '#101015', panel3: '#18181f', border: '#1f1f28', text: '#ececf1', muted: '#8a8a99', faint: '#55555f', kw: '#c4a7ff', str: '#a5e3a0', num: '#ffb38a', com: '#62626f', fn: '#7cc4ff', prop: '#8fd8f0', type: '#ffd479', tag: '#ff8fa3', attr: '#ffd479', op: '#9a9aab' },
  { id: 'slate', name: 'Slate', scheme: 'dark', accent: '#38bdf8', bg: '#1b2130', panel: '#212839', panel2: '#283146', panel3: '#323c55', border: '#3b4560', text: '#e6eaf4', muted: '#a3adc4', faint: '#6f7a96', kw: '#c4a7ff', str: '#a5e3a0', num: '#ffb38a', com: '#7f8aa8', fn: '#7cc4ff', prop: '#8fd8f0', type: '#ffd479', tag: '#ff8fa3', attr: '#ffd479', op: '#a7b2cc' },
  { id: 'tokyo', name: 'Tokyo Night', scheme: 'dark', accent: '#7aa2f7', bg: '#16161e', panel: '#1a1b26', panel2: '#1f2335', panel3: '#292e42', border: '#2f344d', text: '#c0caf5', muted: '#8089b3', faint: '#565f89', kw: '#bb9af7', str: '#9ece6a', num: '#ff9e64', com: '#565f89', fn: '#7aa2f7', prop: '#73daca', type: '#2ac3de', tag: '#f7768e', attr: '#e0af68', op: '#89ddff' },
  { id: 'dracula', name: 'Dracula', scheme: 'dark', accent: '#bd93f9', bg: '#1e1f29', panel: '#282a36', panel2: '#2f3241', panel3: '#3a3d4f', border: '#44475a', text: '#f8f8f2', muted: '#a4a7c0', faint: '#6272a4', kw: '#ff79c6', str: '#f1fa8c', num: '#bd93f9', com: '#6272a4', fn: '#50fa7b', prop: '#8be9fd', type: '#8be9fd', tag: '#ff79c6', attr: '#50fa7b', op: '#ff79c6' },
  { id: 'catppuccin', name: 'Catppuccin', scheme: 'dark', accent: '#cba6f7', bg: '#11111b', panel: '#1e1e2e', panel2: '#24243a', panel3: '#313244', border: '#3a3b52', text: '#cdd6f4', muted: '#a6adc8', faint: '#6c7086', kw: '#cba6f7', str: '#a6e3a1', num: '#fab387', com: '#6c7086', fn: '#89b4fa', prop: '#94e2d5', type: '#f9e2af', tag: '#f38ba8', attr: '#f9e2af', op: '#89dceb' },
  { id: 'nord', name: 'Nord', scheme: 'dark', accent: '#88c0d0', bg: '#242933', panel: '#2e3440', panel2: '#353c4a', panel3: '#3b4252', border: '#434c5e', text: '#eceff4', muted: '#aab3c5', faint: '#6c7a96', kw: '#81a1c1', str: '#a3be8c', num: '#b48ead', com: '#616e88', fn: '#88c0d0', prop: '#8fbcbb', type: '#8fbcbb', tag: '#81a1c1', attr: '#ebcb8b', op: '#81a1c1' },
  { id: 'gruvbox', name: 'Gruvbox', scheme: 'dark', accent: '#fabd2f', bg: '#1d2021', panel: '#282828', panel2: '#32302f', panel3: '#3c3836', border: '#504945', text: '#ebdbb2', muted: '#bdae93', faint: '#7c6f64', kw: '#fb4934', str: '#b8bb26', num: '#d3869b', com: '#928374', fn: '#fabd2f', prop: '#83a598', type: '#8ec07c', tag: '#fb4934', attr: '#fabd2f', op: '#fe8019' },
  { id: 'monokai', name: 'Monokai', scheme: 'dark', accent: '#a6e22e', bg: '#1e1f1c', panel: '#272822', panel2: '#2f302a', panel3: '#3e3d32', border: '#49483e', text: '#f8f8f2', muted: '#b4b2a3', faint: '#75715e', kw: '#f92672', str: '#e6db74', num: '#ae81ff', com: '#75715e', fn: '#a6e22e', prop: '#66d9ef', type: '#66d9ef', tag: '#f92672', attr: '#a6e22e', op: '#f92672' },
  { id: 'synthwave', name: 'Synthwave', scheme: 'dark', accent: '#ff7edb', bg: '#1a1029', panel: '#241b2f', panel2: '#2b2139', panel3: '#34294f', border: '#463465', text: '#f4eeff', muted: '#b9a8d9', faint: '#7c6aa0', kw: '#fede5d', str: '#ff8b39', num: '#f97e72', com: '#848bbd', fn: '#36f9f6', prop: '#ff7edb', type: '#fe4450', tag: '#72f1b8', attr: '#fede5d', op: '#fede5d' },
  { id: 'solarized', name: 'Solarized Dark', scheme: 'dark', accent: '#2aa198', bg: '#00212b', panel: '#002b36', panel2: '#073642', panel3: '#0b4251', border: '#164c5b', text: '#e1e6e0', muted: '#93a1a1', faint: '#657b83', kw: '#859900', str: '#2aa198', num: '#d33682', com: '#657b83', fn: '#268bd2', prop: '#b58900', type: '#cb4b16', tag: '#268bd2', attr: '#b58900', op: '#93a1a1' },
  { id: 'contrast', name: 'High contrast', scheme: 'dark', accent: '#ffd400', bg: '#000000', panel: '#000000', panel2: '#0d0d0d', panel3: '#1f1f1f', border: '#8a8a8a', text: '#ffffff', muted: '#d6d6d6', faint: '#a8a8a8', kw: '#ffd400', str: '#7dff9c', num: '#ff9cf5', com: '#bfbfbf', fn: '#6ee7ff', prop: '#9cdcfe', type: '#ffb86b', tag: '#ff7b7b', attr: '#ffd400', op: '#ffffff' },
  { id: 'paper', name: 'Paper', scheme: 'light', accent: '#0f766e', bg: '#f6f5f1', panel: '#ffffff', panel2: '#f1efe9', panel3: '#e7e4dc', border: '#d9d5cb', text: '#1f2328', muted: '#5f6670', faint: '#8c939d', kw: '#7c3aed', str: '#15803d', num: '#c2410c', com: '#8c939d', fn: '#1d4ed8', prop: '#0e7490', type: '#a16207', tag: '#be123c', attr: '#a16207', op: '#4b5563' },
  { id: 'github', name: 'GitHub Light', scheme: 'light', accent: '#0969da', bg: '#f6f8fa', panel: '#ffffff', panel2: '#f6f8fa', panel3: '#eaeef2', border: '#d0d7de', text: '#1f2328', muted: '#59636e', faint: '#8c959f', kw: '#cf222e', str: '#0a3069', num: '#0550ae', com: '#6e7781', fn: '#8250df', prop: '#0550ae', type: '#953800', tag: '#116329', attr: '#0550ae', op: '#1f2328' },
  { id: 'solarlight', name: 'Solarized Light', scheme: 'light', accent: '#268bd2', bg: '#f5efdc', panel: '#fdf6e3', panel2: '#f3ecd6', panel3: '#eee8d5', border: '#ddd6c1', text: '#3a4549', muted: '#586e75', faint: '#93a1a1', kw: '#738500', str: '#1d8a82', num: '#d33682', com: '#93a1a1', fn: '#268bd2', prop: '#9a7400', type: '#cb4b16', tag: '#268bd2', attr: '#9a7400', op: '#586e75' }
];

/** A theme by id, with text and syntax colours adjusted for legibility (see `accessible`). */
export function themeById(id: string): Theme { return accessible(THEMES.find((t) => t.id === id) || THEMES[0]); }

/* ----- legibility: WCAG 2 contrast ----- */
function channel(v: number): number { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
export function luminance(hex: string): number { const [r, g, b] = hexToRgb(hex); return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b); }
export function contrast(a: string, b: string): number { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
/** Moves `fg` toward white (dark themes) or black (light themes) just far enough to reach `ratio` on every background. */
export function ensureContrast(fg: string, bgs: string[], ratio: number, scheme: 'dark' | 'light'): string {
  const worst = (c: string) => Math.min(...bgs.map((b) => contrast(c, b)));
  if (worst(fg) >= ratio) return fg;
  const [r, g, b] = hexToRgb(fg), to = scheme === 'dark' ? 255 : 0;
  for (let k = 1; k <= 50; k++) {
    const t = k / 50, c = '#' + hex2(r + (to - r) * t) + hex2(g + (to - g) * t) + hex2(b + (to - b) * t);
    if (worst(c) >= ratio) return c;
  }
  return scheme === 'dark' ? '#ffffff' : '#000000';
}
/** Text, line numbers and syntax colours get at least 4.5:1 against every surface they sit on (WCAG AA).
    Hues stay; only lightness moves, so each theme keeps its character. */
const accessibleCache = new Map<string, Theme>();
export function accessible(t: Theme): Theme {
  const hit = accessibleCache.get(t.id); if (hit) return hit;
  const surfaces = [t.bg, t.panel, t.panel2, t.panel3], code = [t.panel];   // pills, tags and selected rows sit on panel3, so it counts
  const fix = (c: string, on: string[]) => ensureContrast(c, on, 4.5, t.scheme);
  const out: Theme = { ...t, text: fix(t.text, surfaces), muted: fix(t.muted, surfaces), faint: fix(t.faint, surfaces) };
  for (const k of ['kw', 'str', 'num', 'com', 'fn', 'prop', 'type', 'tag', 'attr', 'op'] as const) out[k] = fix(t[k], code);
  accessibleCache.set(t.id, out);
  return out;
}

/** Colours used AS TEXT: the accent and the status colours. Each is moved just far enough to reach 4.8:1 on every surface AND on the
    translucent tint it is drawn over (.btn.accent's 15% accent fill, .pill.ok's 12% fill). The extra 0.3 is headroom. */
const mix = (fg: string, bg: string, a: number): string => {
  const [r1, g1, b1] = hexToRgb(fg), [r2, g2, b2] = hexToRgb(bg);
  return '#' + hex2(r1 * a + r2 * (1 - a)) + hex2(g1 * a + g2 * (1 - a)) + hex2(b1 * a + b2 * (1 - a));
};
function settle(fg: string, surfaces: string[], tintOf: (candidate: string, surface: string) => string, ratio: number, scheme: 'dark' | 'light'): string {
  const ok = (c: string) => surfaces.every((s) => contrast(c, s) >= ratio && contrast(c, tintOf(c, s)) >= ratio);
  if (ok(fg)) return fg;
  const [r, g, b] = hexToRgb(fg), to = scheme === 'dark' ? 255 : 0;
  for (let k = 1; k <= 60; k++) { const t = k / 60, c = '#' + hex2(r + (to - r) * t) + hex2(g + (to - g) * t) + hex2(b + (to - b) * t); if (ok(c)) return c; }
  return scheme === 'dark' ? '#ffffff' : '#000000';
}
export function textColors(t: Theme, accent: string): Record<string, string> {
  const on = [t.bg, t.panel, t.panel2, t.panel3];
  const base = t.scheme === 'dark'
    ? { ok: '#4ade80', warn: '#fbbf24', danger: '#fb7185', spark: '#fbbf24' }
    : { ok: '#15803d', warn: '#a16207', danger: '#be123c', spark: '#b45309' };
  const status = (c: string) => settle(c, on, (cand, s) => mix(cand, s, 0.12), 4.8, t.scheme);
  return { '--accent-text': settle(accent, on, (_c, s) => mix(accent, s, 0.15), 4.8, t.scheme), '--ok': status(base.ok), '--warn': status(base.warn), '--danger': status(base.danger), '--spark': status(base.spark) };
}

function hexToRgb(h: string): [number, number, number] {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}
/** Text colour for a button filled with `hex`: whichever of near-black and white contrasts more. */
export function inkFor(hex: string): string {
  return contrast(hex, '#0b1210') >= contrast(hex, '#ffffff') ? '#0b1210' : '#ffffff';
}

/** Applies a theme (and optional custom accent) to the document as CSS variables. */
export function applyTheme(t: Theme, accentOverride?: string): void {
  const root = document.documentElement, st = root.style;
  const accent = accentOverride && /^#[0-9a-f]{6}$/i.test(accentOverride) ? accentOverride : t.accent;
  const [r, g, b] = hexToRgb(accent);
  const vars: Record<string, string> = {
    '--bg': t.bg, '--panel': t.panel, '--panel-2': t.panel2, '--panel-3': t.panel3, '--border': t.border,
    '--text': t.text, '--muted': t.muted, '--faint': t.faint,
    '--accent': accent, '--accent-ink': inkFor(accent), '--accent-soft': `rgba(${r},${g},${b},.15)`,
    '--sel': `rgba(${r},${g},${b},.25)`, '--active-line': t.scheme === 'dark' ? 'rgba(255,255,255,.04)' : 'rgba(0,0,0,.04)',
    '--sx-kw': t.kw, '--sx-str': t.str, '--sx-num': t.num, '--sx-com': t.com, '--sx-fn': t.fn, '--sx-def': t.text,
    '--sx-prop': t.prop, '--sx-type': t.type, '--sx-tag': t.tag, '--sx-attr': t.attr, '--sx-re': t.str, '--sx-op': t.op, '--sx-meta': t.muted
  };
  Object.assign(vars, textColors(t, accent));
  for (const k in vars) st.setProperty(k, vars[k]);
  root.dataset.scheme = t.scheme;
  root.style.colorScheme = t.scheme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t.panel);
}

/** Monaco theme data generated from the same table (rules use hex without '#'). */
export function monacoTheme(t: Theme) {
  const c = (h: string) => h.replace('#', '');
  return {
    base: t.scheme === 'dark' ? 'vs-dark' : 'vs', inherit: true,
    rules: [
      { token: 'keyword', foreground: c(t.kw) }, { token: 'string', foreground: c(t.str) }, { token: 'number', foreground: c(t.num) },
      { token: 'comment', foreground: c(t.com), fontStyle: 'italic' }, { token: 'type', foreground: c(t.type) }, { token: 'tag', foreground: c(t.tag) },
      { token: 'attribute.name', foreground: c(t.attr) }, { token: 'attribute.value', foreground: c(t.str) }, { token: 'delimiter', foreground: c(t.op) },
      { token: 'identifier', foreground: c(t.text) }, { token: 'variable', foreground: c(t.prop) }, { token: 'regexp', foreground: c(t.str) }
    ],
    colors: {
      'editor.background': t.panel, 'editor.foreground': t.text, 'editorLineNumber.foreground': t.faint, 'editorLineNumber.activeForeground': t.muted,
      'editor.lineHighlightBackground': t.scheme === 'dark' ? '#ffffff0a' : '#0000000a', 'editorCursor.foreground': t.accent,
      'editor.selectionBackground': t.accent + '40', 'editorWidget.background': t.panel2, 'editorWidget.border': t.border,
      'editorSuggestWidget.background': t.panel2, 'editorSuggestWidget.border': t.border, 'editorSuggestWidget.selectedBackground': t.panel3,
      'minimap.background': t.panel, 'scrollbarSlider.background': t.border + '88', 'editorGutter.background': t.panel
    }
  };
}
