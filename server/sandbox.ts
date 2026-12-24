/* Vercel Sandbox control (server side only).
   Terminal: Sandbox.openInteractive() gives a WebSocket URL + token for a real
   PTY (the same mechanism as `sandbox connect`). The browser connects to it
   directly, because Vercel Functions cannot hold WebSockets.
   Companion: pfterm.py runs on port 8080 for file sync and as a terminal
   fallback (WebSocket or SSE) speaking the same protocol. */
import { randomBytes } from 'node:crypto';
import { PFTERM_SOURCE } from './pfterm-source.generated';

export const PORTS = [8080, 3000, 5173, 8000];
export const PROJECT_DIR = '/vercel/sandbox/project';

type SandboxMod = typeof import('@vercel/sandbox');
let mod: Promise<SandboxMod> | null = null;
const sdk = () => (mod ||= import('@vercel/sandbox'));

/** Credentials: OIDC is automatic on Vercel; locally use VERCEL_TOKEN + team + project. */
function creds(): Record<string, string> {
  const t = process.env.VERCEL_TOKEN, team = process.env.VERCEL_TEAM_ID, project = process.env.VERCEL_PROJECT_ID;
  return t && team && project ? { token: t, teamId: team, projectId: project } : {};
}
export function configured(): boolean {
  return !!(process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL || (process.env.VERCEL_TOKEN && process.env.VERCEL_TEAM_ID && process.env.VERCEL_PROJECT_ID));
}
export function validName(n: unknown): n is string { return typeof n === 'string' && /^pf-[a-z0-9]{10,24}$/.test(n); }

async function get(name: string) {
  const { Sandbox } = await sdk();
  return Sandbox.get({ name, ...creds() } as never);
}

async function waitHealthy(url: string, ms = 15000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(url + '/health', { cache: 'no-store' }); if (r.ok) return true; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

export interface Created { name: string; bridge: string | null; bridgeToken: string; ports: Record<number, string>; timeoutMs: number }

export async function createSandbox(opts: { minutes?: number; vcpus?: number } = {}): Promise<Created> {
  const { Sandbox } = await sdk();
  const name = 'pf-' + randomBytes(9).toString('hex').slice(0, 14);
  const minutes = Math.min(Math.max(opts.minutes || 30, 5), 300);
  const sb = await Sandbox.create({
    name, ports: PORTS, timeout: minutes * 60 * 1000,          // default image: vercel/sandbox/universal
    resources: { vcpus: Math.min(Math.max(opts.vcpus || 2, 1), 8) },
    tags: { app: 'pocketforge' },
    ...creds()
  } as never);
  const bridgeToken = randomBytes(24).toString('base64url');
  await sb.writeFiles([{ path: '/vercel/sandbox/.pfterm/pfterm.py', content: PFTERM_SOURCE, mode: 0o755 }]);
  await sb.mkDir(PROJECT_DIR).catch(() => {});
  // pfterm needs python3 (stdlib only). Install it if this image lacks it.
  const py = await sb.runCommand('python3', ['--version']).catch(() => null);
  if (!py || py.exitCode !== 0) await sb.runCommand({ cmd: 'dnf', args: ['install', '-y', 'python3'], sudo: true }).catch(() => null);
  await sb.runCommand({ cmd: 'python3', args: ['/vercel/sandbox/.pfterm/pfterm.py', '--port', '8080', '--root', PROJECT_DIR], env: { PFTERM_TOKEN: bridgeToken }, detached: true } as never);
  const ports: Record<number, string> = {};
  for (const p of PORTS) { try { ports[p] = sb.domain(p); } catch { /* not routed */ } }
  const bridge = ports[8080] && (await waitHealthy(ports[8080])) ? ports[8080] : null;
  return { name, bridge, bridgeToken, ports, timeoutMs: minutes * 60 * 1000 };
}

export async function openShell(name: string): Promise<{ url: string; token: string }> {
  const sb = await get(name);
  return sb.openInteractive();
}
export async function extend(name: string, minutes = 10): Promise<void> {
  const sb = await get(name);
  await sb.extendTimeout(Math.min(Math.max(minutes, 1), 60) * 60 * 1000);
}
export async function stop(name: string): Promise<void> {
  const sb = await get(name);
  await sb.stop();
}
export async function status(name: string): Promise<string> {
  const sb = await get(name);
  return String(sb.status);
}
