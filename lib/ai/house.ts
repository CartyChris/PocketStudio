/* What the site offers itself, apart from lib/ai/client.ts because the studio asks for it when it starts. */
import { ARTIFACT } from '../core/env';
import type { ProviderId } from './providers';

export interface HouseInfo { enabled: boolean; provider: ProviderId; models: string[]; anyFree: boolean; needsCode: boolean; label: string; limit: number }
let house: Promise<HouseInfo> | null = null;
/** The site's built-in AI, if the deployer turned it on (PF_FREE_AI_KEY). */
export function houseInfo(): Promise<HouseInfo> {
  if (ARTIFACT) return Promise.resolve({ enabled: false, provider: 'openrouter' as ProviderId, models: [], anyFree: false, needsCode: false, label: '', limit: 0 });
  house ||= fetch('/api/ai/house').then((r) => (r.ok ? r.json() : { enabled: false })).catch(() => ({ enabled: false }))
    .then((j: Partial<HouseInfo>) => ({ enabled: !!j.enabled, provider: (j.provider || 'openrouter') as ProviderId, models: Array.isArray(j.models) ? j.models : [], anyFree: !!j.anyFree, needsCode: !!j.needsCode, label: j.label || '', limit: Number(j.limit) || 0 }));
  return house;
}
