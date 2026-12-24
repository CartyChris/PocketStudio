// Browser test harness: exposes the preview engine without the React UI.
import { PreviewHost, type LogEntry } from '../../lib/preview/host';
import { buildExport } from '../../lib/preview/exporter';
import { assemble } from '../../lib/preview/assemble';
import { detectTarget } from '../../lib/preview/runtimes';
import { marked } from 'marked';
import initBrotli, { decompress } from 'brotli-dec-wasm/web';

const blobs = new Map<string, Blob>();
const logs: LogEntry[] = [];
let status = '', kv: Record<string, string> = {}, nav: string[] = [];
const frame = document.getElementById('f') as HTMLIFrameElement;
const host = new PreviewHost(frame, {
  onLog: (e) => logs.push(e), onStatus: (s) => { status = s; }, onKv: (k) => { kv = { ...k }; }, onNav: (p) => nav.push(p)
});
let brotliReady: Promise<unknown> | null = null;
async function decompressFn(bytes: Uint8Array, kind: 'br' | 'gz') {
  if (kind === 'gz') { const s = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')); return new Uint8Array(await new Response(s).arrayBuffer()); }
  brotliReady ||= initBrotli('/vendor/brotli/brotli_dec_wasm_bg.wasm');
  await brotliReady; return decompress(bytes);
}
(window as any).H = {
  putBlob(id: string, b64: string, type: string) { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); blobs.set(id, new Blob([a], { type })); },
  putBigBlob(id: string, size: number, probeAt: number, probe: number) { const a = new Uint8Array(size); a[probeAt] = probe; blobs.set(id, new Blob([a])); },
  async run(files: any, opts: any = {}) {
    logs.length = 0; nav = []; status = '';
    const target = opts.page ? detectTarget(files, opts.page) : undefined;
    const r = await host.run({ files, target, kv: opts.kv || {}, vendor: location.origin + '/vendor/', getBlob: async (id) => blobs.get(id), renderMarkdown: (m) => marked.parse(m) as string, decompress: decompressFn, patchPath: opts.patch });
    return r ? { page: r.page, kind: r.target.kind, notes: r.notes, imports: r.imports } : null;
  },
  logs: () => logs.map((l) => ({ level: l.level, text: l.text, loc: l.loc ? l.loc.file + ':' + l.loc.line : null })),
  status: () => status, kv: () => kv, nav: () => nav,
  eval: (c: string) => host.eval(c),
  async exportHtml(files: any) { const r = await assemble({ files, mode: 'export', vendor: location.origin + '/vendor/', getBlob: async (id) => blobs.get(id), renderMarkdown: (m) => marked.parse(m) as string }); return (await buildExport(r, 'Export test')).html; }
};
(window as any).H_READY = true;
