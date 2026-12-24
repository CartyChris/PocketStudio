/* A tiny WebAssembly assembler, by hand (LEB128 + sections), so PocketStudio can ship a real WASI program without a toolchain:
   prints a message through fd_write and exits with a code. Used by the WebAssembly template and the Engine Lab's "Try a sample". */
const leb = (n: number): number[] => { const o: number[] = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b); } while (n); return o; };
const sleb = (n: number): number[] => { const o: number[] = []; for (;;) { const b = n & 0x7f; n >>= 7; if ((n === 0 && !(b & 0x40)) || (n === -1 && (b & 0x40))) { o.push(b); return o; } o.push(b | 0x80); } };
const str = (s: string): number[] => { const e = new TextEncoder().encode(s); return [...leb(e.length), ...e]; };
const section = (id: number, body: number[]): number[] => [id, ...leb(body.length), ...body];
const vec = (items: number[][]): number[] => [...leb(items.length), ...items.flat()];

/** (module (import fd_write) (import proc_exit) (memory) (data msg) (func _start: write msg to stdout, exit with `code`)) */
export function helloWasm(message = 'Hello from a hand-assembled WASI module!\n', code = 0): Uint8Array {
  const msg = new TextEncoder().encode(message), base = 16;                      // iovec lives at 0..8, the message at 16
  const types = section(1, vec([[0x60, ...vec([[0x7f], [0x7f], [0x7f], [0x7f]]), ...vec([[0x7f]])], [0x60, ...vec([[0x7f]]), 0x00], [0x60, 0x00, 0x00]]));
  const imports = section(2, vec([[...str('wasi_snapshot_preview1'), ...str('fd_write'), 0x00, ...leb(0)], [...str('wasi_snapshot_preview1'), ...str('proc_exit'), 0x00, ...leb(1)]]));
  const funcs = section(3, vec([[...leb(2)]]));
  const mem = section(5, vec([[0x00, ...leb(1)]]));
  const exports = section(7, vec([[...str('memory'), 0x02, ...leb(0)], [...str('_start'), 0x00, ...leb(2)]]));
  const i32c = (v: number) => [0x41, ...sleb(v)], store = [0x36, 0x02, 0x00];
  const body = [0x00,                                                           // no locals
    ...i32c(0), ...i32c(base), ...store,                                        // iov.base
    ...i32c(4), ...i32c(msg.length), ...store,                                  // iov.len
    ...i32c(1), ...i32c(0), ...i32c(1), ...i32c(8), 0x10, ...leb(0), 0x1a,      // drop(fd_write(1, iov, 1, &written))
    ...i32c(code), 0x10, ...leb(1), 0x0b];                                      // proc_exit(code); end
  const code_ = section(10, vec([[...leb(body.length), ...body]]));
  const data = section(11, vec([[0x00, ...i32c(base), 0x0b, ...leb(msg.length), ...msg]]));
  return new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, ...types, ...imports, ...funcs, ...mem, ...exports, ...code_, ...data]);
}

/** A library-style module with no _start: exports add(a, b) and mul(a, b), so the runner's "call an export" panel can be tested and shown. */
export function mathWasm(): Uint8Array {
  const types = section(1, vec([[0x60, ...vec([[0x7f], [0x7f]]), ...vec([[0x7f]])]]));
  const funcs = section(3, vec([[...leb(0)], [...leb(0)]]));
  const exports = section(7, vec([[...str('add'), 0x00, ...leb(0)], [...str('mul'), 0x00, ...leb(1)]]));
  const fn = (op: number) => { const b = [0x00, 0x20, 0x00, 0x20, 0x01, op, 0x0b]; return [...leb(b.length), ...b]; };
  return new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, ...types, ...funcs, ...exports, ...section(10, vec([fn(0x6a), fn(0x6c)]))]);
}
