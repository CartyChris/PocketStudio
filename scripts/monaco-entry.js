// Monaco entry for the self-hosted bundle. Workers are resolved relative to this file.
import * as monaco from 'monaco-editor';
const base = new URL('.', import.meta.url).href;
self.MonacoEnvironment = {
  getWorker(_id, label) {
    const name = label === 'json' ? 'json' : (label === 'css' || label === 'scss' || label === 'less') ? 'css'
      : (label === 'html' || label === 'handlebars' || label === 'razor') ? 'html'
      : (label === 'typescript' || label === 'javascript') ? 'ts' : 'editor';
    return new Worker(base + name + '.worker.js', { type: 'module' });
  }
};
export { monaco };
