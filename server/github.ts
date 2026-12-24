/* Repository reference parsing for GitHub import. */
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const REF = /^[A-Za-z0-9._\/-]{1,200}$/;

/** Accepts owner/name, a github.com URL (optionally with /tree/<ref>), or owner/name@ref. */
export function parseRepo(input: string): { repo: string; ref: string } | null {
  let s = input.trim().replace(/\.git$/, '');
  let ref = '';
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/]+\/[^/#?]+)(?:\/tree\/([^#?]+))?/.exec(s);
  if (m) { s = m[1]; ref = m[2] || ''; }
  const at = s.indexOf('@'); if (at > 0) { ref = s.slice(at + 1); s = s.slice(0, at); }
  s = s.replace(/\.git$/, '');
  if (!REPO.test(s) || /\/\.+$/.test(s) || (ref && (!REF.test(ref) || ref.includes('..')))) return null;
  return { repo: s, ref };
}

