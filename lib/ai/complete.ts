/* One whole answer, whatever happens on the way: waits out limits, tries again after a stall or a dropped line, asks for
   the rest of a reply that was cut off, and can go on with another provider from the same point. The network, the clock
   and the screen are passed in. */
import type { Msg, StreamHandlers } from './client';
import type { ProviderId } from './providers';
import { nextWait, noTries, ranOut, type Failure } from './retry';
import { continuePrompt, openBlock, stitch } from './stream';
import { addUsage, type Usage } from './usage';

export interface Seat { provider: ProviderId; model: string }
/** What the person sees while an answer is delayed. `until` is a time on the clock. */
export interface Notice { text: string; until?: number }
export type ChatFn = (id: ProviderId, model: string, messages: Msg[], h: StreamHandlers, signal: AbortSignal, opts: { inFile?: boolean }) => Promise<string>;
export interface CompleteOptions extends Seat {
  messages: Msg[]; signal: AbortSignal; chat: ChatFn;
  /** The whole visible answer so far. */
  onText?(full: string): void; onReasoning?(t: string): void;
  notice?(n: Notice | null): void;
  /** Called once per event worth keeping in the transcript. */
  note?(text: string): void;
  /** Asked when a provider has run out: another one to go on with, or null to give up. */
  another?(e: Error, from: Seat): Promise<Seat | null>;
  nap?(ms: number, signal: AbortSignal): Promise<void>; now?(): number;
  parts?: number;
}
export interface Answer extends Seat { text: string; finish: string; usedModel: string; usage?: Usage; parts: number }
export const MAX_PARTS = 4;

export async function complete(o: CompleteOptions): Promise<Answer> {
  const now = o.now || Date.now, nap = o.nap || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))), most = o.parts ?? MAX_PARTS;
  let seat: Seat = { provider: o.provider, model: o.model }, text = '', usage: Usage | undefined, usedModel = o.model, parts = 0, tries = noTries(), moved = 0;
  const stop = () => { if (o.signal.aborted) throw new DOMException('Stopped', 'AbortError'); };
  for (;;) {
    stop();
    // A few words are not worth keeping: the model starts over. More than that is continued.
    const from = text.trim().length > 40 ? text : '', messages: Msg[] = from ? [...o.messages, { role: 'assistant', content: from }, { role: 'user', content: continuePrompt(from) }] : o.messages;
    let part = '', finish = '', used: Usage | undefined;
    const keep = (whole: string) => { text = from ? stitch(from, whole) : whole; };
    try {
      const got = await o.chat(seat.provider, seat.model, messages, {
        onText: (t) => { part += t; o.onText?.(from ? stitch(from, part) : part); },
        onReasoning: (t) => o.onReasoning?.(t),
        onMeta: (m) => { if (m.finish) finish = m.finish; if (m.model) usedModel = m.model; if (m.usage) used = m.usage; }
      }, o.signal, { inFile: !!openBlock(from) });
      usage = addUsage(usage, used); keep(got); o.notice?.(null);
      if (finish === 'length' && got.trim() && parts < most) {
        parts++; tries = noTries(); o.onText?.(text);
        o.notice?.({ text: `The reply was too long for one answer. Fetching the rest (part ${parts + 1}).` }); continue;
      }
      return { ...seat, text, finish: finish || 'stop', usedModel, usage, parts: parts + 1 };
    } catch (e) {
      usage = addUsage(usage, used); if (part) keep(part);
      if (o.signal.aborted) { (e as { partial?: string }).partial = text; throw e; }
      const f = e as Failure & Error; let wait = nextWait(f, tries);
      if (wait !== null) {
        if (f.code === 'stall') o.notice?.({ text: 'No answer for a while. Asking again.' });
        else { o.notice?.({ text: f.status === 429 ? 'The AI provider asked us to slow down.' : 'The AI provider had a problem. Trying again.', until: now() + wait }); await nap(wait, o.signal); }
        stop(); o.notice?.(null); continue;
      }
      o.notice?.(null);
      if (o.another && moved < 6 && (ranOut(f) || f.code === 'stall' || (f.status ?? -1) >= 500)) {
        const next = await o.another(f, seat);
        stop(); if (next) { moved++; seat = next; usedModel = next.model; tries = noTries(); continue; }
      }
      // Never throw away what already arrived: it is shown as cut off, and can be continued by hand.
      Object.assign(f, { tried: true, partial: text, usage }); throw f;
    }
  }
}
