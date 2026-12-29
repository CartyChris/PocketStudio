// Browser test harness: exposes the preview engine without the React UI.
import { PreviewHost, type LogEntry, type Perf } from '../../lib/preview/host';
import type { NetEntry } from '../../lib/preview/logs';
import { buildExport } from '../../lib/preview/exporter';
import { assemble } from '../../lib/preview/assemble';
import { detectTarget } from '../../lib/preview/runtimes';
import { marked } from 'marked';
import initBrotli, { decompress } from 'brotli-dec-wasm/web';

const blobs = new Map<string, Blob>();
const logs: LogEntry[] = [], net: NetEntry[] = [], perf: Perf[] = [], rec: { state: string; type?: string; size?: number; why?: string }[] = [], outside: string[] = [];
let lastFiles: any = {}, canRecord = false;
let status = '', kv: Record<string, string> = {}, nav: string[] = [];
const frame = document.getElementById('f') as HTMLIFrameElement;
const host = new PreviewHost(frame, {
  onLog: (e) => logs.push(e), onStatus: (s) => { status = s; }, onKv: (k) => { kv = { ...k }; }, onNav: (p) => nav.push(p),
  onClearLogs: () => { logs.length = 0; }, onNet: (l) => net.push(...l), onPerf: (p) => perf.push(p), onExternal: (u) => outside.push(u), onReady: (i) => { canRecord = i.rec; },
  onRecord: (r) => rec.push(r.state === 'done' ? { state: r.state, type: r.blob.type, size: r.blob.size } : r)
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
    logs.length = net.length = perf.length = rec.length = outside.length = 0; nav = []; status = ''; lastFiles = files;
    const target = opts.page ? detectTarget(files, opts.page) : undefined;
    const r = await host.run({ files, target, kv: opts.kv || {}, vendor: location.origin + '/vendor/', getBlob: async (id) => blobs.get(id), renderMarkdown: (m) => marked.parse(m) as string, decompress: decompressFn, patchPath: opts.patch, guard: opts.guard }, opts.keep);
    return r ? { page: r.page, kind: r.target.kind, notes: r.notes, imports: r.imports } : null;
  },
  logs: () => logs.map((l) => ({ level: l.level, text: l.text, loc: l.loc ? l.loc.file + ':' + l.loc.line : null })),
  status: () => status, kv: () => kv, nav: () => nav,
  net: () => net, perfs: () => perf, rec: () => rec, outside: () => outside, canRecord: () => canRecord, entries: () => logs,
  perf: (on: boolean) => host.perf(on), record: (on: boolean) => host.record(on), swapCss: (more: any) => host.swapCss({ ...lastFiles, ...more }), shot: (max: number) => host.shot(max),
  eval: (c: string) => host.eval(c),
  async exportHtml(files: any) { const r = await assemble({ files, mode: 'export', vendor: location.origin + '/vendor/', getBlob: async (id) => blobs.get(id), renderMarkdown: (m) => marked.parse(m) as string }); return (await buildExport(r, 'Export test')).html; }
};
(window as any).H_READY = true;
