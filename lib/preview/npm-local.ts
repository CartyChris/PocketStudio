/* React without the internet: the copy of React this site ships (public/vendor/npm, made by scripts/build-assets.mjs).
   It is used only when React is the project's single npm dependency. Any other package from a CDN brings its own idea of
   where React lives, and a page with two Reacts breaks, so then everything comes from the CDN as before. */
import { sturdy } from '../core/sturdy';

/** Must match the react package in package-lock.json (checked by tests/unit/npm-local.test.mjs and by the asset build). */
export const REACT_VERSION = '19.3.1';
/** What may be imported, and the file that answers it. They all read from core.js, so there is one React. */
export const LOCAL_REACT: Record<string, string> = { 'react': 'react.js', 'react-dom': 'react-dom.js', 'react-dom/client': 'react-dom-client.js', 'react/jsx-runtime': 'jsx-runtime.js' };

/** Whether a version from package.json, already cleaned to "^1.2.3", "~1.2", "1" or "", allows the copy we have. */
export function allows(want: string, have = REACT_VERSION): boolean {
  if (!want) return true;
  if (want.includes('-')) return false;
  const w = want.replace(/^[\^~]/, '').split('.').map(Number), h = have.split('.').map(Number);
  const fixed = want[0] === '^' ? 1 : want[0] === '~' ? 2 : w.length;
  for (let i = 0; i < w.length; i++) { if (w[i] === h[i]) continue; return i >= fixed && w[i] < h[i]; }
  return true;
}
/** True when these bare imports can all come from the copy we ship. */
export function onlyLocalReact(specs: string[], versions: { react?: string; dom?: string }): boolean {
  return specs.length > 0 && specs.every((s) => Object.prototype.hasOwnProperty.call(LOCAL_REACT, s)) && allows(versions.react || '') && allows(versions.dom || '');
}

const loaded = new Map<string, Promise<Record<string, string>>>();
/** The text of the files, by name. Fetched once per visit; a failure is forgotten so the next run tries again. */
export function localReact(vendor: string): Promise<Record<string, string>> {
  const base = vendor.replace(/\/?$/, '/') + 'npm/react-' + REACT_VERSION + '/';
  let p = loaded.get(base);
  if (!p) {
    p = Promise.all(['core.js', ...Object.values(LOCAL_REACT)].map(async (n) => {
      const r = await sturdy(base + n), text = r.ok ? await r.text() : '';
      if (!text || text.trimStart().startsWith('<')) throw new Error(n + ' is not on this server');
      return [n, text] as const;
    })).then((l) => Object.fromEntries(l) as Record<string, string>);
    loaded.set(base, p);
    p.catch(() => loaded.delete(base));
  }
  return p;
}
