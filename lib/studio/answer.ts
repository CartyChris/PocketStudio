/* The studio's side of asking an AI: shows waits and reasons, offers another provider when one has run out, and counts
   tokens. Both the chat and the agent ask through here. */
import { complete, type Answer, type Seat } from '../ai/complete';
import { chat, houseInfo, modelsFor, withPrice, type Msg } from '../ai/client';
import { isPaid, providerById, takeOver, type ProviderId } from '../ai/providers';
import { readyProviders } from '../ai/keys';
import { napper } from '../ai/retry';
import { addUsage, type Usage } from '../ai/usage';
import { get, setAI } from './state';
import { defaultModel, markDirty, switchProvider } from './actions';

const naps = napper();
/** "Try now": ends the pause before the next try. */
export const tryNow = (): void => naps.wake();
let decide: ((id: ProviderId | null) => void) | null = null;
/** The answer to "this provider ran out": the provider to go on with, or null to stop. */
export const goOn = (id: ProviderId | null): void => decide?.(id);

const FREE = /qwen.*coder|gpt-oss-120b|deepseek|kimi|glm|llama-3\.3-70b/i;
/** Going on must not quietly cost money: on OpenRouter a free model is used. */
async function seatOn(id: ProviderId): Promise<Seat | null> {
  if (id !== 'openrouter') return { provider: id, model: await defaultModel(id) };
  const free = (await modelsFor(id).catch(() => [])).filter((m) => m.free && m.id.endsWith(':free')), pick = free.find((m) => FREE.test(m.id)) || free[0];
  return pick ? { provider: id, model: pick.id } : null;
}
export function countUsage(u: Usage | undefined, projectId: string): void {
  const p = get().project; if (!u || !p || p.id !== projectId) return;
  p.usage = addUsage(p.usage, u); markDirty();
}

export interface AnswerHandlers { onText(full: string): void; onReasoning(t: string): void; /** Something worth keeping in the transcript. */ note?(text: string): void; /** The answer is held up (true) or goes on (false). */ held?(on: boolean): void }
/** Asks the provider in use. Changes `seat` when another one takes over, so the next question goes there too. */
export async function answer(seat: Seat, messages: Msg[], signal: AbortSignal, h: AnswerHandlers): Promise<Answer> {
  const spent = new Set<ProviderId>();
  const another = async (e: Error, from: Seat): Promise<Seat | null> => {
    spent.add(from.provider);
    const to = takeOver(readyProviders((await houseInfo()).enabled), from.provider, spent); if (!to.length) return null;
    const move = async (id: ProviderId): Promise<Seat | null> => {
      const s = await seatOn(id); if (!s) return null;
      await switchProvider(s.provider, s.model); h.note?.((providerById(from.provider)?.name || from.provider) + ' ran out. Going on with ' + (providerById(id)?.name || id) + '.');
      return s;
    };
    if (get().prefs.aiAutoSwitch) for (const id of to) if (!isPaid(id)) { const s = await move(id); if (s) return s; }
    h.held?.(true);
    try { for (;;) {
      const id = await new Promise<ProviderId | null>((res) => {
        const quit = () => decide?.(null);
        decide = (x) => { decide = null; signal.removeEventListener('abort', quit); setAI({ offer: null }); res(x); };
        setAI({ offer: { text: e.message, from: from.provider, to: to.slice(0, 4) } });
        if (signal.aborted) quit(); else signal.addEventListener('abort', quit, { once: true });
      });
      if (!id) return null;
      if (id === from.provider) { spent.delete(id); return from; }              // "Try again"
      const s = await move(id); if (s) return s;
      to.splice(to.indexOf(id), 1); if (!to.length) return null;
    } } finally { h.held?.(false); }
  };
  try {
    const r = await complete({
      ...seat, messages, signal, onText: h.onText, onReasoning: h.onReasoning, notice: (notice) => setAI({ notice }), another,
      nap: async (ms, sig) => { h.held?.(true); try { await naps.nap(ms, sig); } finally { h.held?.(false); } },
      chat: (id, model, m, on, sig, opts) => { let real = model; return chat(id, model, m, { ...on, onMeta: (x) => { if (x.model) real = x.model; on.onMeta?.({ ...x, usage: withPrice(id, real, x.usage) }); } }, sig, opts); }
    });
    seat.provider = r.provider; seat.model = r.model; return r;
  } finally { setAI({ notice: null, offer: null }); }
}
