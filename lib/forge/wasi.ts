/* Just enough of WASI preview 1, over an in-memory file system, to run the compiler. */
export interface RunResult { code: number; output: string; files: Map<string, Uint8Array> }

interface Fd { path: string; data: Uint8Array; size: number; pos: number; write: boolean; append: boolean }
const ENOENT = 44, EBADF = 8, EEXIST = 20;

export async function runWasi(module: WebAssembly.Module, args: string[], files: Map<string, Uint8Array>): Promise<RunResult> {
  const fds = new Map<number, Fd>(), ENC = new TextEncoder(), dec = new TextDecoder();
  let next = 4, output = '';
  let mem!: WebAssembly.Memory;
  const view = () => new DataView(mem.buffer), bytes = () => new Uint8Array(mem.buffer);
  const EXIT = { code: 0 };
  const norm = (p: string) => p.split('/').reduce<string[]>((a, s) => { if (s === '..') a.pop(); else if (s && s !== '.') a.push(s); return a; }, []).join('/');
  const str = (ptr: number, len: number) => dec.decode(bytes().slice(ptr, ptr + len));
  const flush = (f: Fd) => { if (f.write) files.set(f.path, f.data.slice(0, f.size)); };
  const writeList = (list: string[], ptrs: number, buf: number) => {
    for (const s of list) { const e = ENC.encode(s); view().setUint32(ptrs, buf, true); ptrs += 4; bytes().set(e, buf); bytes()[buf + e.length] = 0; buf += e.length + 1; }
  };
  const wasi: Record<string, (...a: any[]) => number> = {
    args_sizes_get: (c: number, s: number) => { view().setUint32(c, args.length, true); view().setUint32(s, args.reduce((n, a) => n + ENC.encode(a).length + 1, 0), true); return 0; },
    args_get: (ptrs: number, buf: number) => { writeList(args, ptrs, buf); return 0; },
    environ_sizes_get: (c: number, s: number) => { view().setUint32(c, 0, true); view().setUint32(s, 0, true); return 0; },
    environ_get: () => 0,
    clock_time_get: (_id: number, _precision: bigint, p: number) => { view().setBigUint64(p, BigInt(Date.now()) * BigInt(1000000), true); return 0; },
    fd_prestat_get: (fd: number, p: number) => { if (fd !== 3) return EBADF; view().setUint8(p, 0); view().setUint32(p + 4, 1, true); return 0; },
    fd_prestat_dir_name: (fd: number, p: number) => { if (fd !== 3) return EBADF; bytes()[p] = 47; return 0; },
    fd_fdstat_get: (fd: number, p: number) => {
      if (fd > 3 && !fds.has(fd)) return EBADF;
      bytes().fill(0, p, p + 24); view().setUint8(p, fd === 3 ? 3 : fd < 3 ? 2 : 4);
      view().setBigUint64(p + 8, BigInt('0x1fffffff'), true); view().setBigUint64(p + 16, BigInt('0x1fffffff'), true); return 0;
    },
    fd_fdstat_set_flags: () => 0,
    path_open: (_dir: number, _df: number, pp: number, pl: number, oflags: number, rights: bigint, _ri: bigint, fdflags: number, out: number) => {
      const path = norm(str(pp, pl)), have = files.get(path);
      if (!have && !(oflags & 1)) return ENOENT;
      if (have && (oflags & 4)) return EEXIST;
      const write = !!(rights & BigInt(64));                                 // the fd_write right
      const data = !have || (oflags & 8) ? new Uint8Array(1024) : have.slice();
      const size = !have || (oflags & 8) ? 0 : have.length;
      fds.set(next, { path, data, size, pos: 0, write, append: !!(fdflags & 1) });
      if (write) files.set(path, data.slice(0, size));
      view().setUint32(out, next++, true); return 0;
    },
    fd_close: (fd: number) => { const f = fds.get(fd); if (!f) return fd < 4 ? 0 : EBADF; flush(f); fds.delete(fd); return 0; },
    fd_seek: (fd: number, offset: bigint, whence: number, out: number) => {
      const f = fds.get(fd); if (!f) return EBADF;
      f.pos = Math.max(0, Number(offset) + (whence === 1 ? f.pos : whence === 2 ? f.size : 0));
      view().setBigUint64(out, BigInt(f.pos), true); return 0;
    },
    fd_read: (fd: number, iovs: number, n: number, out: number) => {
      const f = fds.get(fd); if (!f) { if (fd !== 0) return EBADF; view().setUint32(out, 0, true); return 0; }
      let total = 0;
      for (let i = 0; i < n; i++) {
        const p = view().getUint32(iovs + i * 8, true), l = view().getUint32(iovs + i * 8 + 4, true), k = Math.max(0, Math.min(l, f.size - f.pos));
        bytes().set(f.data.subarray(f.pos, f.pos + k), p); f.pos += k; total += k;
      }
      view().setUint32(out, total, true); return 0;
    },
    fd_write: (fd: number, iovs: number, n: number, out: number) => {
      const f = fds.get(fd); if (!f && fd !== 1 && fd !== 2) return EBADF;
      let total = 0;
      for (let i = 0; i < n; i++) {
        const p = view().getUint32(iovs + i * 8, true), l = view().getUint32(iovs + i * 8 + 4, true), chunk = bytes().slice(p, p + l);
        if (!f) { if (output.length < 200_000) output += dec.decode(chunk); }
        else {
          if (f.append) f.pos = f.size;
          if (f.pos + l > 16 * 1024 * 1024) return 22;                        // EFBIG: nothing legitimate is this large
          if (f.pos + l > f.data.length) { const bigger = new Uint8Array(Math.max(f.data.length * 2, f.pos + l)); bigger.set(f.data.subarray(0, f.size)); f.data = bigger; }
          f.data.set(chunk, f.pos); f.pos += l; f.size = Math.max(f.size, f.pos);
        }
        total += l;
      }
      view().setUint32(out, total, true); return 0;
    },
    path_readlink: () => 28,
    path_remove_directory: () => 0,
    path_unlink_file: (_d: number, pp: number, pl: number) => (files.delete(norm(str(pp, pl))) ? 0 : ENOENT),
    proc_exit: (code: number) => { EXIT.code = code; throw EXIT; }
  };
  const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi as WebAssembly.ModuleImports });
  mem = instance.exports.memory as WebAssembly.Memory;
  try { (instance.exports._start as () => void)(); }
  catch (e) { if (e !== EXIT) { fds.forEach(flush); return { code: 134, output: output + '\nThe compiler stopped unexpectedly: ' + (e as Error).message, files }; } }
  fds.forEach(flush);
  return { code: EXIT.code, output, files };
}
