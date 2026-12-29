// Just enough of IndexedDB and Web Locks to run lib/core/store.ts in Node: several "tabs" on one database,
// readwrite transactions one after another, abort undoes, values are cloned. Not a general stand-in.
const later = (f) => setTimeout(f, 0);

export function fakeIDB() {
  const stores = new Map(), queue = [];
  const world = { stores, conns: new Set(), refuse: null, lose: null, version: 0 };       // refuse(store, value) -> true: this put fails as if storage were full; lose: an error the next request fails with, once
  let running = false;
  const pump = () => { if (running) return; const t = queue.shift(); if (!t) return; running = true; t.start(() => { running = false; pump(); }); };

  class Tx {
    constructor(names) { this.names = names; this.ops = []; this.done = false; this.began = false; this.undo = []; this.error = null; queue.push(this); later(pump); }
    start(end) { this.end = end; this.began = true; this.step(); }
    step() {
      if (this.done) return;
      const op = this.ops.shift();
      if (!op) { this.done = true; later(() => { this.oncomplete?.(); this.end(); }); return; }
      later(() => {
        if (this.done) return;
        try { if (world.lose) { const e = world.lose; world.lose = null; throw e; } op.req.result = op.run(); } catch (e) { op.req.error = e; this.fail(e); return; }
        op.req.onsuccess?.({ target: op.req });
        this.step();
      });
    }
    fail(e) { if (this.done) return; this.error = e; this.done = true; this.undo.reverse().forEach((f) => f()); later(() => { this.onabort?.(); this.end?.(); }); }
    abort() { this.fail(null); }
    objectStore(name) {
      if (!this.names.includes(name)) throw new DOMException('no store ' + name, 'NotFoundError');
      const st = stores.get(name), tx = this, m = st.rows;
      const ask = (run) => { if (tx.done) throw new DOMException('finished', 'TransactionInactiveError'); const req = {}; tx.ops.push({ req, run }); return req; };
      const save = (k) => { const had = m.has(k), old = m.get(k); tx.undo.push(() => { if (had) m.set(k, old); else m.delete(k); }); };
      const copy = (v) => (v instanceof Blob ? v : structuredClone(v));
      return {
        get: (k) => ask(() => copy(m.get(k))), getAll: () => ask(() => [...m.values()].map(copy)), getAllKeys: () => ask(() => [...m.keys()]),
        put: (v, key) => { if (world.refuse === 'at once') throw new DOMException('full', 'QuotaExceededError'); const c = copy(v); return ask(() => { if (typeof world.refuse === 'function' && world.refuse(name, c)) throw new DOMException('full', 'QuotaExceededError'); const k = st.keyPath ? c[st.keyPath] : key; save(k); m.set(k, c); return k; }); },
        delete: (k) => ask(() => { save(k); m.delete(k); }), clear: () => ask(() => { for (const k of [...m.keys()]) { save(k); m.delete(k); } }),
        index: (f) => ({ getAll: (v) => ask(() => [...m.values()].filter((x) => x[f] === v).map(copy)) })
      };
    }
  }
  const connect = () => {
    const db = {
      objectStoreNames: { contains: (n) => stores.has(n) }, closed: false,
      createObjectStore: (n, o) => { stores.set(n, { rows: new Map(), keyPath: o?.keyPath }); return { createIndex() {} }; },
      transaction: (names) => { if (db.closed) throw new DOMException('closed', 'InvalidStateError'); return new Tx(names); },
      close: () => { db.closed = true; world.conns.delete(db); }
    };
    return db;
  };
  /** What a browser does when the person clears the site's data, or runs short of space: everything goes and the connections end. */
  world.evict = () => { const open = [...world.conns]; open.forEach((d) => d.close()); stores.clear(); world.version = 0; open.forEach((d) => d.onclose?.()); };
  world.indexedDB = {
    open(_name, v) {
      const req = {};
      later(() => {
        const db = connect(); req.result = db;
        if ((v || world.version || 1) > world.version) { world.version = v || 1; req.onupgradeneeded?.({}); }
        world.conns.add(db);
        req.onsuccess?.({});
      });
      return req;
    }
  };
  return world;
}

/** navigator.locks for one origin. Each tab gets its own handle, so closing the tab frees its locks. */
export function fakeLocks() {
  const held = [], waiting = [];
  const free = (r) => { const rel = held.filter((h) => h.name === r.name); return r.mode === 'shared' ? rel.every((h) => h.mode === 'shared') : !rel.length; };
  const pump = () => { for (const r of [...waiting]) if (free(r) && !waiting.some((w) => w.name === r.name && waiting.indexOf(w) < waiting.indexOf(r))) { waiting.splice(waiting.indexOf(r), 1); r.go(); } };
  return {
    tab() {
      const mine = [];
      return {
        request(name, opts, cb) {
          if (typeof opts === 'function') { cb = opts; opts = {}; }
          return new Promise((resolve, reject) => {
            const lock = { name, mode: opts.mode || 'exclusive' };
            const drop = () => { const i = held.indexOf(lock); if (i >= 0) { held.splice(i, 1); pump(); } };
            waiting.push({ ...lock, go() { held.push(lock); mine.push(drop); Promise.resolve().then(() => cb(lock)).then((v) => { drop(); resolve(v); }, (e) => { drop(); reject(e); }); } });
            later(pump);
          });
        },
        async query() { return { held: held.map((h) => ({ name: h.name, mode: h.mode })), pending: [] }; },
        close() { mine.forEach((f) => f()); }
      };
    }
  };
}
