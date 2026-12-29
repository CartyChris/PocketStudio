/* Where browsers differ and the studio has to know. Nothing here touches the page: callers pass in what they see. */

/** What the on-screen keyboard leaves. `pin`: keep the studio to this part of the window. */
export interface Room { up: boolean; pin: { top: number; height: number } | null }
/** iPhone and iPad lay the keyboard over the page and move the page up under it, so the message box or the line being typed
    ends up out of sight; only visualViewport knows (Android makes the window smaller: see interactiveWidget in app/layout.tsx).
    `tall` is the most height seen at this width. Pinching in makes the visible part smaller too, and that is not a keyboard. */
export function keyboardRoom(v: { height: number; offsetTop: number; scale: number }, tall: number, touch: boolean): Room {
  const up = touch && tall - v.height * v.scale > 140;
  return { up, pin: up && v.scale < 1.02 ? { top: Math.round(v.offsetTop), height: Math.floor(v.height) } : null };
}

/** The engine, for the few differences that cannot be asked about. Every browser on iPhone and iPad is WebKit. */
export function engineOf(ua: string): 'gecko' | 'webkit' | 'blink' { return /Firefox\//.test(ua) ? 'gecko' : /AppleWebKit\//.test(ua) && !/Chrome\/|Chromium\//.test(ua) ? 'webkit' : 'blink'; }

/** Asks the browser not to clear the projects when it needs room. Chromium and Safari decide without a question; Firefox shows
    one, so there only the button in Settings asks. WebKit also clears a site's data after seven days of use without a visit
    to it, unless it said yes or the site is an installed app: `tell` says so, once. */
export async function keepProjects(o: { ua: string; installed: boolean; told: boolean; persisted(): Promise<boolean>; persist(): Promise<boolean>; tell(): void }): Promise<void> {
  const engine = engineOf(o.ua); if (engine === 'gecko') return;
  if (await o.persisted().catch(() => false)) return;
  if (!(await o.persist().catch(() => false)) && engine === 'webkit' && !o.installed && !o.told) o.tell();
}

/** Whether to leave out downloads nobody asked for yet: the person saves data, or the connection is slow. Only Chromium tells. */
export function thrifty(nav: object = navigator): boolean {
  const c = (nav as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !!c && (c.saveData === true || /^(slow-2g|2g|3g)$/.test(c.effectiveType || ''));
}

/** Whether the preview can show the page of another server (a dev server in the cloud computer). The studio is cross-origin
    isolated, and then a browser refuses such pages unless its frames can load "credentialless"; Firefox has no such frames.
    `frame` is HTMLIFrameElement.prototype. */
export const canFrameOthers = (isolated: boolean, frame: object): boolean => !isolated || 'credentialless' in frame;
