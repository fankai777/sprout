import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname, sep } from 'node:path';
const [input, destination] = process.argv.slice(2);
if (!input || !destination) {
  console.error('Usage: node scripts/export-project.mjs snapshot.json new-output-directory');
  process.exit(1);
}
const snapshot = JSON.parse(await readFile(input, 'utf8'));
const { validateFiles } = await import('../server/compiler.mjs');
const files = validateFiles(snapshot.files);
const target = resolve(destination);
await mkdir(target); // Intentionally requires a new directory; never overwrite an existing project.
for (const [name, content] of Object.entries(files)) {
  const path = resolve(target, name);
  if (!path.startsWith(target + sep)) throw new Error('Invalid file path');
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, { flag: 'wx' });
}
await writeFile(
  resolve(target, 'package.json'),
  JSON.stringify(
    {
      name: 'sprout-export',
      version: '1.0.0',
      type: 'module',
      scripts: { dev: 'vite', build: 'vite build' },
      dependencies: {
        react: '^19.2.0',
        'react-dom': '^19.2.0',
        'lucide-react': '^0.468.0',
        vite: '^8.4.0',
      },
    },
    null,
    2,
  ),
);
await writeFile(
  resolve(target, 'index.html'),
  '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/sprout-entry.jsx"></script></body></html>',
);
await writeFile(
  resolve(target, 'sprout-entry.jsx'),
  "import React from 'react';import {createRoot} from 'react-dom/client';import App from './src/App.tsx';createRoot(document.getElementById('root')).render(React.createElement(App));",
);
console.log(`Exported project to ${target}. Run pnpm install and pnpm dev in that directory.`);
