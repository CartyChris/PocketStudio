/* Several tabs of the studio on one storage: they tell each other what they saved, and clean-up runs only when it is safe. */
export type TabMessage = { type: 'saved' | 'deleted' | 'restored' | 'purged'; id: string; rev: number } | { type: 'cleared' };
type Sent = TabMessage & { from: string };

const HERE = 'pocketstudio-tab-', SWEEP = 'pocketstudio-cleanup';

/** A phone can freeze a background tab in the middle of a clean-up. A clean-up older than CLEAN_MS deletes nothing any more,
    so a new tab that has waited longer than that may start writing. */
const CLEAN_MS = 20000, WAIT_MS = 25000;

export class Tabs {
  readonly id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  /** Resolved once the other tabs' clean-up knows about this tab. No file body may be written before it. */
  readonly ready: Promise<void>;
  private channel: BroadcastChannel | null = null;
  private locks: LockManager | null = null;

  constructor(onMessage: (m: TabMessage) => void) {
    try { this.locks = navigator.locks || null; } catch { /* a sandboxed page has none */ }
    try {
      this.channel = new BroadcastChannel('pocketstudio');
      this.channel.onmessage = (e: MessageEvent) => {
        const m = e.data as Sent | null;
        if (!m || typeof m !== 'object' || m.from === this.id) return;
        if (m.type === 'cleared') onMessage({ type: 'cleared' });
        else if (/^(saved|deleted|restored|purged)$/.test(m.type) && typeof m.id === 'string' && Number.isFinite(m.rev)) onMessage({ type: m.type, id: m.id, rev: m.rev });
      };
    } catch { /* no channel: a tab still checks its project when it is looked at again, and a save never overwrites a newer one */ }
    this.ready = this.locks ? this.announce(this.locks).catch(() => { this.locks = null; }) : Promise.resolve();
  }
  /** Holds a lock named after this tab for as long as the page lives; the browser lets go of it when the page is closed or crashes. */
  private async announce(locks: LockManager): Promise<void> {
    await new Promise<void>((held, failed) => { locks.request(HERE + this.id, () => { held(); return new Promise<void>(() => {}); }).catch(failed); });
    // A clean-up that did not see this tab yet finishes first.
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([locks.request(SWEEP, { mode: 'shared' }, () => {}), new Promise<void>((r) => { timer = setTimeout(r, WAIT_MS); })]);
    clearTimeout(timer);
  }
  tell(m: TabMessage): void { try { this.channel?.postMessage({ ...m, from: this.id }); } catch { /* closed */ } }

  /** Runs `job` (which must delete nothing after the time it is given) only while no other tab is open; false when one is (or when this browser cannot tell).
      Why this is safe: a tab first takes its own lock and then waits for SWEEP before it writes any file. The sweeper holds
      SWEEP while it looks for tab locks, so every other tab is either seen here (no clean-up) or still waiting there and
      therefore holds no unsaved data. An age limit could not promise that: a tab can sit with unsaved files for days. */
  async alone(job: (until: number) => Promise<void>): Promise<boolean> {
    await this.ready;
    const locks = this.locks; if (!locks) return false;
    return locks.request(SWEEP, async () => {
      const until = Date.now() + CLEAN_MS, held = (await locks.query()).held || [];
      if (held.some((l) => l.name?.startsWith(HERE) && l.name !== HERE + this.id)) return false;
      await job(until);
      return true;
    }) as Promise<boolean>;
  }
  close(): void { this.channel?.close(); this.channel = null; }
}
