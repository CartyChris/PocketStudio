/* Deployment health: what this deployment offers, for monitors and for checking a new deploy.
   Reports switches only (never keys, codes or provider names that are secret). */
import { json, accessCode } from '@/server/access';
import { configured } from '@/server/sandbox';
import { house } from '@/server/ai';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const started = Date.now();
export async function GET() {
  const h = house();
  return json({
    ok: true,
    app: 'pocketstudio',
    version: process.env.npm_package_version || '3.0.0',
    commit: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 12) || null,
    uptimeSeconds: Math.round((Date.now() - started) / 1000),
    features: {
      terminal: !!accessCode() && configured(),
      builtInAI: h.enabled,
      builtInAIProvider: h.enabled ? h.provider : null,
      crossOriginIsolation: process.env.PF_ISOLATION !== '0'
    }
  });
}
