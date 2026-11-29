import { build } from 'esbuild';
import { posix } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const allowed = new Set(['react', 'react-dom/client', 'lucide-react']);

export function validateFiles(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('模型没有返回有效的文件集合。');
  const entries = Object.entries(input);
  if (!entries.length || entries.length > 16) throw new Error('文件数量必须为 1–16。');
  let total = 0;
  const files = {};
  for (const [name, content] of entries) {
    if (
      !/^[\w/-]+\.(tsx|ts|jsx|js|css)$/.test(name) ||
      name.includes('..') ||
      name.startsWith('/') ||
      name.includes('node_modules')
    )
      throw new Error(`不允许的文件路径：${name}`);
    if (typeof content !== 'string') throw new Error(`文件内容必须为文本：${name}`);
    total += Buffer.byteLength(content);
    files[name] = content;
  }
  if (total > 240000) throw new Error('项目代码超过 240 KB 限制。');
  if (!files['src/App.tsx']) throw new Error('缺少 src/App.tsx 入口文件。');
  return files;
}

export async function compileProject(input) {
  const files = validateFiles(input);
  const result = await build({
    stdin: {
      contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import App from './src/App.tsx'; createRoot(document.getElementById('root')).render(React.createElement(App));`,
      resolveDir: process.cwd(),
      sourcefile: 'entry.jsx',
      loader: 'jsx',
    },
    bundle: true,
    write: false,
    outdir: 'out',
    format: 'iife',
    minify: true,
    jsx: 'transform',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
    plugins: [
      {
        name: 'project-files',
        setup(ctx) {
          ctx.onResolve({ filter: /.*/ }, (args) => {
            if (
              args.namespace !== 'project' &&
              args.importer &&
              !/[\\/]entry\.jsx$/.test(args.importer) &&
              args.importer !== 'entry.jsx'
            )
              return;
            if (allowed.has(args.path)) return { path: require.resolve(args.path) };
            if (!args.path.startsWith('.'))
              return {
                errors: [
                  { text: `仅支持 React、react-dom/client、lucide-react，无法导入 ${args.path}` },
                ],
              };
            const base = posix.normalize(
              posix.join(
                args.namespace === 'project' ? posix.dirname(args.importer) : '',
                args.path,
              ),
            );
            const found = [
              base,
              `${base}.tsx`,
              `${base}.ts`,
              `${base}.jsx`,
              `${base}.js`,
              `${base}.css`,
              `${base}/index.tsx`,
            ].find((p) => p in files);
            return found
              ? { path: found, namespace: 'project' }
              : { errors: [{ text: `文件不存在：${base}` }] };
          });
          ctx.onLoad({ filter: /.*/, namespace: 'project' }, (args) => ({
            contents: files[args.path],
            loader: args.path.endsWith('.css')
              ? 'css'
              : args.path.endsWith('.tsx')
                ? 'tsx'
                : args.path.endsWith('.jsx')
                  ? 'jsx'
                  : 'ts',
          }));
        },
      },
    ],
  });
  const js = result.outputFiles.find((f) => f.path.endsWith('.js'))?.text || '';
  const css = result.outputFiles.find((f) => f.path.endsWith('.css'))?.text || '';
  const runtime = `
    const channel='sprout-preview';
    const emit=(type,payload)=>parent.postMessage({channel,type,...payload},'*');
    const values=/*SPROUT_DATA*/{};
    const storage={getItem:k=>Object.hasOwn(values,k)?String(values[k]):null,setItem:(k,v)=>{if(String(v).length>200000)return;values[k]=String(v);emit('storage',{values});},removeItem:k=>{delete values[k];emit('storage',{values});},clear:()=>{Object.keys(values).forEach(k=>delete values[k]);emit('storage',{values});},key:i=>Object.keys(values)[i]??null,get length(){return Object.keys(values).length;}};
    try{Object.defineProperty(window,'localStorage',{value:storage});}catch{}
    window.addEventListener('error',e=>emit('error',{message:String(e.message).slice(0,3000)}));
    window.addEventListener('unhandledrejection',e=>emit('error',{message:String(e.reason).slice(0,3000)}));
    window.addEventListener('load',()=>emit('ready',{}));
  `;
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https: data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"><style>html,body,#root{min-height:100%;margin:0}body{font-family:Inter,system-ui,-apple-system,'Segoe UI',sans-serif}*{box-sizing:border-box}${css.replace(/<\/style/gi, '<\\/style')}</style></head><body><div id="root"></div><script>${runtime}</script><script>${js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
}
