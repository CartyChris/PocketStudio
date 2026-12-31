/* npm packages in the preview come from esm.sh. When that does not answer, jsDelivr steps in for the next few minutes. */
let last: { at: number; up: boolean } | null = null;
export async function esmShWorks(now = Date.now()): Promise<boolean> {
  if (last && now - last.at < (last.up ? 600_000 : 120_000)) return last.up;
  let up = false; try { up = (await fetch('https://esm.sh/ms@2.1.3', { signal: AbortSignal.timeout(4000) })).status < 500; } catch { up = typeof navigator !== 'undefined' && navigator.onLine === false; }   // offline: nothing to switch to
  last = { at: now, up }; return up;
}
export const forgetCdn = (): void => { last = null; };
