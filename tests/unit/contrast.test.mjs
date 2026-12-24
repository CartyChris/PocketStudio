// Every colour the studio uses as text must reach WCAG AA (4.5:1) on every surface it can sit on, in every theme,
// including with any custom accent. (The rendered-page check is tests/audit/contrast.mjs / tests/artifact/contrast.test.mjs.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'themes.mjs');
await build({ stdin: { contents: "export * from './lib/core/themes'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
const { THEMES, themeById, textColors, contrast, inkFor } = await import(out);

const surfaces = (t) => ({ bg: t.bg, panel: t.panel, panel2: t.panel2, panel3: t.panel3 });
const blend = (fg, bg, a) => { const p = (h, i) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16); return '#' + [0, 1, 2].map((i) => Math.round(p(fg, i) * a + p(bg, i) * (1 - a)).toString(16).padStart(2, '0')).join(''); };

test('text, muted and faint reach 4.5:1 on every surface in every theme', () => {
  for (const raw of THEMES) {
    const t = themeById(raw.id);
    for (const [name, s] of Object.entries(surfaces(t))) for (const k of ['text', 'muted', 'faint']) {
      const c = contrast(t[k], s);
      assert.ok(c >= 4.5, `${t.id}: ${k} ${t[k]} on ${name} ${s} is ${c.toFixed(2)}:1`);
    }
  }
});

test('accent and status colours used as text reach 4.5:1, also on their own translucent tints', () => {
  for (const raw of THEMES) {
    const t = themeById(raw.id), v = textColors(t, t.accent);
    for (const k of ['--accent-text', '--ok', '--warn', '--danger', '--spark']) for (const [name, s] of Object.entries(surfaces(t))) {
      assert.ok(contrast(v[k], s) >= 4.5, `${t.id}: ${k} ${v[k]} on ${name} is ${contrast(v[k], s).toFixed(2)}:1`);
      const tint = blend(k === '--accent-text' ? t.accent : v[k], s, k === '--accent-text' ? 0.15 : 0.12);   // .btn.accent / .pill.ok fills
      assert.ok(contrast(v[k], tint) >= 4.5, `${t.id}: ${k} on its tint over ${name} is ${contrast(v[k], tint).toFixed(2)}:1`);
    }
  }
});

test('any custom accent still gives readable accent text and a readable button label', () => {
  const worst = ['#ffff00', '#00ffff', '#ffffff', '#000000', '#000080', '#888888', '#7f7f7f', '#ff00ff', '#123456', '#fedcba'];
  for (const id of ['midnight', 'github', 'solarlight', 'paper', 'oled']) {
    const t = themeById(id);
    for (const a of worst) {
      const v = textColors(t, a);
      for (const s of Object.values(surfaces(t))) assert.ok(contrast(v['--accent-text'], s) >= 4.5, `${id} + accent ${a}`);
      assert.ok(contrast(inkFor(a), a) >= 4.5, `button label on accent ${a}: ${contrast(inkFor(a), a).toFixed(2)}`);
    }
  }
});

test('syntax colours reach 4.5:1 on the code surface', () => {
  for (const raw of THEMES) {
    const t = themeById(raw.id);
    for (const k of ['kw', 'str', 'num', 'com', 'fn', 'prop', 'type', 'tag', 'attr', 'op']) assert.ok(contrast(t[k], t.panel) >= 4.5, `${t.id}.${k} ${contrast(t[k], t.panel).toFixed(2)}`);
  }
});

test('negative control: the metric does see a failing raw colour (Solarized Light accent on its panel)', () => {
  const raw = THEMES.find((t) => t.id === 'solarlight');
  assert.ok(contrast(raw.accent, raw.panel) < 4.5, 'if this passes the metric is blind');
});
