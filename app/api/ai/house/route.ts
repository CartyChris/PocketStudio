/* Whether this site offers built-in AI (the deployer set PF_FREE_AI_KEY), and which models. Never reveals the key. */
import { json } from '@/server/access';
import { house } from '@/server/ai';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const h = house();
  if (!h.enabled) return json({ enabled: false });
  return json({ enabled: true, provider: h.provider, label: h.label, models: h.models, anyFree: h.anyFree, needsCode: h.needsCode, limit: h.limit });
}
