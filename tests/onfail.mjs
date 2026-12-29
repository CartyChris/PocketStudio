// After a failed browser test: a picture of every page still open and what its AI pane, sheet or dialog says, so a failure on GitHub
// can be understood without running it again. The leftover contexts are closed. Usage: onFail(() => browser, 'name').
import { afterEach } from 'node:test';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const out = join(dirname(fileURLToPath(import.meta.url)), '.out', 'failed'); let n = 0;
export const onFail = (browser, name) => afterEach(async (t) => {
  if (t.passed !== false) return; mkdirSync(out, { recursive: true });
  for (const c of browser()?.contexts() || []) {
    for (const p of c.pages()) try {
      const file = name + '-' + ++n + '.png'; await p.screenshot({ path: join(out, file), timeout: 8000 });
      console.log(file + ' shows "' + t.name + '": ' + (await p.evaluate(() => [...document.querySelectorAll('.app, .sheet, .dialog, .toast')].map((e) => e.innerText).join(' | ').replace(/\s+/g, ' ').slice(0, 1500))));
    } catch { /* already closed */ }
    await c.close().catch(() => {});
  }
});
