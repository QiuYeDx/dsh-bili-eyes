// DSH 只加载一个浏览器脚本。React 与基础组件由宿主提供，无需把依赖一起打包。
import { buildSync } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'src/client.js');
export function bundleClient() {
  const result = buildSync({
    absWorkingDir: root, entryPoints: ['ui/index.js'], bundle: true, write: false,
    platform: 'browser', format: 'cjs', target: 'es2022', charset: 'utf8',
    external: ['react', '@deepseek-ai/dsh-client-ui-primitives'],
    loader: { '.css': 'text' },
    banner: { js: "// 由 ui/index.js 生成。请编辑 ui/ 后运行 npm run build:client。\nwindow.__ModuleLoader__.load({ id: 'dsh-bili-eyes', factory: (require) => {\nconst module = { exports: {} };" },
    footer: { js: 'return module.exports;\n}});' },
  });
  return result.outputFiles[0].text.replaceAll('\r\n', '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const js = bundleClient();
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(output, 'utf8').replaceAll('\r\n', '\n') !== js)
      throw new Error('设置页产物已过期，请运行 npm run build:client');
  } else fs.writeFileSync(output, js);
}
