/* OpenRouter model list slimming (shared by the API route, the client fallback and tests). */
export interface Raw { id: string; name?: string; context_length?: number; pricing?: { prompt?: string; completion?: string }; architecture?: { input_modalities?: string[] }; supported_parameters?: string[]; created?: number }
export interface Model { id: string; name: string; ctx: number; inPrice: number; outPrice: number; vision: boolean; free: boolean; created: number }

export function slim(list: Raw[]): Model[] {
  return list.filter((m) => m && typeof m.id === 'string').map((m) => {
    const inP = Number(m.pricing?.prompt) * 1e6, outP = Number(m.pricing?.completion) * 1e6;
    return {
      id: m.id, name: (m.name || m.id).slice(0, 80), ctx: m.context_length || 0,
      inPrice: Number.isFinite(inP) ? Math.round(inP * 100) / 100 : -1, outPrice: Number.isFinite(outP) ? Math.round(outP * 100) / 100 : -1,
      vision: !!m.architecture?.input_modalities?.includes('image'), free: m.id.endsWith(':free') || (inP === 0 && outP === 0), created: m.created || 0
    };
  });
}

