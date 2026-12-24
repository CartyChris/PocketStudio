// node tests/audit/contrast.mjs <baseUrl> [themeId ...]   -> prints every low-contrast text it finds, exits 1 if any.
import { createRequire } from 'node:module';
import { auditTheme, summarize, engineFixtureDir } from './contrast-lib.mjs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }
const [base, ...only] = process.argv.slice(2);
const { THEME_IDS } = await import('./theme-ids.mjs');
const browser = await chromium.launch();
const engineDir = await engineFixtureDir();
let failures = 0;
for (const id of only.length ? only : THEME_IDS) {
  const s = summarize(id, await auditTheme(browser, base, id, { engineDir }));
  failures += s.bad.length;
  console.log(`${id.padEnd(11)} checked ${String(s.checked).padStart(4)}  unmeasured ${String(s.unmeasured).padStart(3)}  LOW ${s.bad.length}`);
  const seen = new Set();
  for (const b of s.bad) { const k = b.sel + b.ratio; if (seen.has(k)) continue; seen.add(k); if (seen.size <= 8) console.log(`   ${b.ratio}:${b.need}  ${b.where.padEnd(9)} ${b.sel}  "${b.text}"  fg ${b.fg} on ${b.bg}`); }
}
await browser.close();
process.exit(failures ? 1 : 0);
