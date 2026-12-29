/* What the running page reports besides its console: requests and performance numbers. A small store of its own, so
   sixty updates a second never re-render the studio. */
import { useSyncExternalStore } from 'react';
import type { Perf } from './host';
import type { NetEntry } from './logs';

export interface Feed { net: NetEntry[]; perf: Perf | null; /** Recent frame rates, oldest first. */ trail: number[] }
let feed: Feed = { net: [], perf: null, trail: [] };
const subs = new Set<() => void>();
function put(p: Partial<Feed>) { feed = { ...feed, ...p }; subs.forEach((f) => f()); }
export const addNet = (list: NetEntry[]) => put({ net: [...feed.net, ...list].slice(-400) });
export const addPerf = (perf: Perf) => put({ perf, trail: [...feed.trail, perf.fps].slice(-40) });
export const clearFeed = () => put({ net: [], perf: null, trail: [] });
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useFeed<T>(sel: (f: Feed) => T): T { return useSyncExternalStore(subscribe, () => sel(feed), () => sel(feed)); }
