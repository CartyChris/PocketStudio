// The copy of React that previews use when a project needs no other npm package (lib/preview/npm-local.ts):
//   public/vendor/npm/react-<version>/core.js   React, ReactDOM and the JSX runtime in one file, production mode
//   ... react.js, react-dom.js, react-dom-client.js, jsx-runtime.js   what "import { useState } from 'react'" gets
// The small files import "./core.js"; the preview replaces that address when it hands them to the frame.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const PARTS = [['React', 'react', 'react.js'], ['ReactDOM', 'react-dom', 'react-dom.js'], ['Client', 'react-dom/client', 'react-dom-client.js'], ['JSX', 'react/jsx-runtime', 'jsx-runtime.js']];

export async function buildReact(root, out) {
  const require = createRequire(join(root, 'package.json')), version = require('react/package.json').version;
  const wanted = /REACT_VERSION = '([^']+)'/.exec(readFileSync(join(root, 'lib', 'preview', 'npm-local.ts'), 'utf8'))[1];
  if (version !== wanted || require('react-dom/package.json').version !== version) throw new Error('React ' + version + ' is installed, but lib/preview/npm-local.ts names ' + wanted + '. Change REACT_VERSION there.');
  const dir = join(out, 'npm', 'react-' + version);
  rmSync(join(out, 'npm'), { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  await build({
    stdin: { contents: PARTS.map(([n, pkg]) => `import ${n} from '${pkg}';`).join('\n') + '\nexport { ' + PARTS.map(([n]) => n).join(', ') + ' };', resolveDir: root, loader: 'js' },
    bundle: true, format: 'esm', platform: 'browser', target: 'es2020', minify: true, outfile: join(dir, 'core.js'), define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning'
  });
  for (const [n, pkg, file] of PARTS) {
    const names = Object.keys(require(pkg)).filter((k) => /^[A-Za-z][\w$]*$/.test(k) && k !== 'default');
    writeFileSync(join(dir, file), `import { ${n} } from './core.js';\nexport default ${n};\nexport const { ${names.join(', ')} } = ${n};\n`);
  }
}
