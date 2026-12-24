// Mod safety check: does the changed game still behave like the original? Both are run with the same button
// presses; this compares what was seen. It covers starting up and the first few screens, not the whole game.
export interface Seen { frame: number; colors: number; thumb: number[] }   // thumb: RGB of a small copy, 0-255
export interface Verdict { verdict: 'safe' | 'review' | 'broken'; reasons: string[]; differences: number[] }

/** 0 = same picture, 1 = every pixel clearly different. */
export function difference(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length) / 3;
  if (!n) return 1;
  let changed = 0;
  for (let i = 0; i < n * 3; i += 3) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 48) changed++;
  return changed / n;
}

export function judge(original: Seen[], modded: Seen[], skipped: string[] = []): Verdict {
  const reasons: string[] = [], differences = original.map((o, i) => (modded[i] ? difference(o.thumb, modded[i].thumb) : 1));
  const out = (verdict: Verdict['verdict']): Verdict => ({ verdict, reasons, differences });
  if (!original.length) { reasons.push('The original game did not start here, so there is nothing to compare against.'); return out('review'); }
  if (modded.length < original.length) { reasons.push(modded.length ? 'The changed game stopped responding part way through.' : 'The changed game did not start.'); return out('broken'); }
  const advances = (s: Seen[]) => s.every((x, i) => !i || x.frame > s[i - 1].frame);
  if (advances(original) && !advances(modded)) { reasons.push('The changed game stopped drawing new frames.'); return out('broken'); }
  const blank = original.findIndex((o, i) => o.colors > 2 && modded[i].colors <= 1);
  if (blank >= 0) { reasons.push(`Screen ${blank + 1} is blank in the changed game but not in the original.`); return out('broken'); }
  const moves = (s: Seen[]) => s.some((x, i) => i > 0 && difference(x.thumb, s[i - 1].thumb) > 0.02);
  if (moves(original) && !moves(modded)) { reasons.push('The original reacts and moves on; the changed game stays on one picture (frozen).'); return out('broken'); }
  if (skipped.length) reasons.push(`${skipped.length} change${skipped.length > 1 ? 's were' : ' was'} not applied: ${skipped[0]}`);
  const worst = Math.max(...differences);
  if (worst > 0.35) reasons.push(`One screen differs from the original in ${Math.round(worst * 100)}% of the picture. Check that this is what you meant.`);
  if (reasons.length) return out('review');
  reasons.push('It starts, keeps running, reacts to the same buttons and looks close to the original.');
  return out('safe');
}
