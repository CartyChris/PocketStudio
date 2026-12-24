import { Terminal } from '@xterm/xterm';
import { connectAny, connectWs, connectSse, FileBridge, type Connection } from '../../lib/terminal/client';
const el = document.getElementById('t')!;
const term = new Terminal({ cols: 80, rows: 24, convertEol: false });
term.open(el);
let conn: Connection | null = null, exitCode: number | null | undefined, out = '';
const dec = new TextDecoder();
const handlers = { onData: (d: Uint8Array) => { out += dec.decode(d, { stream: true }); term.write(d); }, onExit: (c: number | null) => { exitCode = c; }, onStatus: () => {} };
term.onData((d) => conn?.send(d));
(window as any).T = {
  async ws(url: string, token: string) { exitCode = undefined; out = ''; conn = await connectWs({ kind: 'ws', url, token }, { cols: 80, rows: 24, command: 'bash', args: ['--norc', '--noprofile'] }, handlers); return conn.transport; },
  async sse(base: string, token: string) { exitCode = undefined; out = ''; conn = await connectSse({ kind: 'sse', base, token }, { cols: 80, rows: 24, command: 'bash', args: ['--norc', '--noprofile'] }, handlers); return conn.transport; },
  async any(eps: any[]) { exitCode = undefined; out = ''; conn = await connectAny(eps, { cols: 80, rows: 24, command: 'bash', args: ['--norc', '--noprofile'] }, handlers); return conn.transport; },
  type(s: string) { conn!.send(s); },
  resize(c: number, r: number) { conn!.resize(c, r); term.resize(c, r); },
  out: () => out, exit: () => exitCode,
  screen() { const b = term.buffer.active, lines: string[] = []; for (let i = 0; i < b.length; i++) lines.push(b.getLine(i)!.translateToString(true)); return lines.join('\n'); },
  close() { conn?.close(); },
  async files(base: string, token: string) {
    const fb = new FileBridge(base, token);
    const bin = new Uint8Array(256); for (let i = 0; i < 256; i++) bin[i] = i;
    await fb.write([{ path: 'a.txt', bytes: new TextEncoder().encode('hello') }, { path: 'sub/b.bin', bytes: bin }]);
    const list = await fb.list();
    const back = await fb.read(['a.txt', 'sub/b.bin']);
    let traversal = 'allowed';
    try { await fb.write([{ path: '../escape.txt', bytes: new Uint8Array([1]) }]); } catch (e) { traversal = String((e as Error).message); }
    await fb.write([], ['a.txt']);
    const after = await fb.list();
    return { listed: list.files.map((f) => f.path + ':' + f.size).sort(), a: new TextDecoder().decode(back[0].bytes), binOk: back[1].bytes.length === 256 && back[1].bytes.every((v, i) => v === i), traversal, afterDelete: after.files.map((f) => f.path).sort() };
  }
};
(window as any).T_READY = true;
