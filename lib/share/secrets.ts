/* Finds keys and passwords in project files before they leave the device (share links, saving to GitHub).
   Only well-known key shapes count, so ordinary code is not flagged. This is a net, not a promise: a password written as
   plain words, or a key inside a ZIP, is not found, and the share sheet never says that a project is free of secrets.
   Nothing here returns the key itself, only its kind and line, so it cannot end up on the screen or in a log. */

export interface Secret { kind: string; line: number }

/** A real key looks random. This drops "sk-xxxxxxxx…", "AIzaYOUR_KEY_HERE…" style fillers. */
const random = (s: string): boolean => new Set(s).size >= 10 && !/(.)\1{5}/.test(s) && !/your|example|placeholder|dummy/i.test(s);
const digit = (s: string): boolean => /\d/.test(s) && /[a-z]/i.test(s);

/** A Supabase or other signed token whose role is the all-powerful one. The public "anon" kind is meant to be shared. */
function serviceRole(t: string): boolean {
  try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch { return false; }
}

const RULES: [string, RegExp, ((s: string) => boolean)?][] = [
  ['Private key', /-----BEGIN (?:[A-Z0-9]+ ){0,3}PRIVATE KEY(?: BLOCK)?-----/g],
  ['AI provider key', /(?<![\w-])sk-(?:ant|or-v1|proj|svcacct|admin)-[\w-]{20,}/g, random],
  ['AI provider key', /(?<![\w-])sk-[A-Za-z0-9]{20,}(?![\w-])/g, (s) => random(s) && digit(s.slice(3))],
  ['AI provider key', /(?<![\w-])(?:gsk_|xai-|r8_|hf_)[A-Za-z0-9]{30,}/g, random],
  ['GitHub token', /(?<!\w)(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})/g, random],
  ['GitLab token', /(?<!\w)glpat-[\w-]{20,}/g, random],
  ['Google key', /(?<![\w-])AIza[\w-]{35}(?![\w-])/g, random],
  ['Amazon key', /(?<!\w)(?:AKIA|ASIA)[A-Z0-9]{16}(?!\w)/g, random],
  ['Stripe key', /(?<!\w)[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/g, random],
  ['Slack token', /(?<!\w)xox[abeoprs]-[A-Za-z0-9-]{20,}/g, random],
  ['npm token', /(?<!\w)npm_[A-Za-z0-9]{36}(?!\w)/g, random],
  ['SendGrid key', /(?<!\w)SG\.[\w-]{16,}\.[\w-]{30,}/g, random],
  ['Discord webhook', /discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{40,}/g, random],
  ['Supabase service key', /(?<!\w)sb_secret_[\w-]{20,}/g, random],
  ['Supabase service key', /(?<![\w.-])eyJ[\w-]{10,2000}\.eyJ[\w-]{10,4000}\.[\w-]{20,}/g, serviceRole]
];

/** Keys found in a text, at most one per rule and line. */
export function findSecrets(text: string): Secret[] {
  const out: Secret[] = [];
  for (const [kind, re, ok] of RULES) {
    for (const m of text.matchAll(re)) {
      if (ok && !ok(m[0])) continue;
      let line = 1; for (let i = text.indexOf('\n'); i >= 0 && i < m.index; i = text.indexOf('\n', i + 1)) line++;
      if (!out.some((s) => s.kind === kind && s.line === line)) out.push({ kind, line });
      if (out.length >= 20) return out;
    }
  }
  return out;
}

/** Why a file never leaves the device because of its name, or ''. */
export function secretName(path: string): string {
  const base = (path.split('/').pop() || '').toLowerCase();
  if (/^\.env(\..*)?$/.test(base) || /\.env$/.test(base)) return 'holds settings and keys';
  if (/\.(pem|p12|pfx|jks|keystore|ppk)$/.test(base) || /^id_(rsa|dsa|ecdsa|ed25519)$/.test(base)) return 'is a private key file';
  if (/^\.(npmrc|netrc|pypirc|git-credentials)$/.test(base)) return 'holds sign-in details';
  return '';
}
