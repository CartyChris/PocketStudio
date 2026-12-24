// Test double for @vercel/sandbox: records calls; mirrors the 3.9 API surface used by server/sandbox.ts.
export const calls = [];
const live = new Map();
class Sb {
  constructor(o) { this.name = o.name; this.status = 'running'; this.o = o; }
  async writeFiles(f) { calls.push(['writeFiles', f.map((x) => x.path)]); }
  async mkDir(p) { calls.push(['mkDir', p]); }
  async runCommand(a, b) { calls.push(['runCommand', typeof a === 'string' ? [a, ...(b || [])] : a]); return { exitCode: 0 }; }
  domain(p) { return 'https://sb-' + p + '.example.test'; }
  async openInteractive() { calls.push(['openInteractive', this.name]); return { url: 'wss://pty.example.test/x', token: 'tok-' + this.name }; }
  async extendTimeout(ms) { calls.push(['extend', ms]); }
  async stop() { calls.push(['stop', this.name]); this.status = 'stopped'; }
}
export const Sandbox = {
  async create(o) { calls.push(['create', o]); const s = new Sb(o); live.set(o.name, s); return s; },
  async get({ name }) { const s = live.get(name); if (!s) throw new Error('Sandbox not found (404)'); return s; }
};
