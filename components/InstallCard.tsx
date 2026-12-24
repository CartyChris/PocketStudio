'use client';
/* Installing PocketStudio as an app. Chrome and Edge offer a button (beforeinstallprompt); Safari has no such event, so it gets the two steps.
   It is worth saying: Safari may clear a site's saved data after a week without a visit, and an installed app keeps its own storage. */
import { useEffect, useState } from 'react';
import { ARTIFACT } from '@/lib/core/env';
import { toast } from '@/lib/studio/actions';

type Prompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
type Way = 'button' | 'ios' | 'mac' | null;
const KEY = 'pf-install-hidden';
let waiting: Prompt | null = null;
if (typeof window !== 'undefined') addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); waiting = e as Prompt; dispatchEvent(new Event('pf-installable')); });

export const installed = (): boolean => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
function wayIn(): Way {
  if (ARTIFACT || installed()) return null;
  if (waiting) return 'button';
  const ua = navigator.userAgent, touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || touchMac) return 'ios';
  return /Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrom|Firefox|Edg/.test(ua) ? 'mac' : null;
}

export function InstallCard({ dismissible = false }: { dismissible?: boolean }) {
  const [way, setWay] = useState<Way>(null), [hidden, setHidden] = useState(true);
  useEffect(() => {
    let off = false; try { off = dismissible && localStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }
    setHidden(off); const look = () => setWay(wayIn()); look();
    addEventListener('pf-installable', look); addEventListener('appinstalled', look);
    return () => { removeEventListener('pf-installable', look); removeEventListener('appinstalled', look); };
  }, [dismissible]);
  if (!way || hidden) return null;
  async function install() {
    const p = waiting; if (!p) return;
    await p.prompt(); const r = await p.userChoice; waiting = null;
    if (r.outcome === 'accepted') { setWay(null); toast('PocketStudio is installed.', 'ok'); } else setWay(wayIn());
  }
  return (
    <div className="install" role="note" aria-label="Install PocketStudio">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" width={44} height={44} />
      <div className="install-text">
        <strong>Install PocketStudio as an app</strong>
        <span className="muted small">{way === 'ios' ? <>Tap <b>Share</b>, then <b>Add to Home Screen</b>. It opens full screen and works offline. Do this before you start a project: the app keeps its own projects, separate from the browser.</>
          : way === 'mac' ? <>In the menu bar choose <b>File</b>, then <b>Add to Dock</b>. The app keeps its own projects, separate from the browser.</>
            : <>It gets its own window and icon, and works offline.</>}</span>
      </div>
      {way === 'button' ? <button type="button" className="btn small primary" onClick={() => void install()}>Install</button> : null}
      {dismissible ? <button type="button" className="btn small" onClick={() => { setHidden(true); try { localStorage.setItem(KEY, '1'); } catch { /* not kept */ } }}>Not now</button> : null}
    </div>
  );
}
