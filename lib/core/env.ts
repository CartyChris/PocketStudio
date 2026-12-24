/* Where PocketStudio is running.
   - The deployed site (Next.js on Vercel): files at the site root, server routes under /api.
   - A Claude artifact (static build from scripts/build-artifact.mjs): files next to the page, no server
     routes, network limited to the page's own files, AI through Claude itself (the `sample` capability). */
const g = globalThis as { __PF_ARTIFACT__?: boolean; location?: Location };

export const ARTIFACT = g.__PF_ARTIFACT__ === true;

/** Absolute URL of the folder that holds the app's static files (icons/, vendor/). */
export function assetBase(): string {
  try {
    if (ARTIFACT) return new URL('./', g.location!.href).href;
    return g.location!.origin + '/';
  } catch { return '/'; }
}
export const asset = (path: string): string => assetBase() + path.replace(/^\/+/, '');
export const vendorBase = (): string => asset('vendor/');

/** Shown wherever a feature needs the deployed site's server. */
export const NEEDS_SITE = 'This needs the deployed PocketStudio site (it uses a server). The Claude artifact version runs everything else in your browser.';
