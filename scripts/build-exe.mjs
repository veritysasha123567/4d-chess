// Собирает dist/4DChess.exe (Node SEA). Перед запуском нужен `next build` (папка out).
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { build } from 'esbuild';
import { inject } from 'postject';

mkdirSync('dist', { recursive: true });

const assets = {};
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else assets[relative('out', p).split(sep).join('/')] = p;
  }
};
walk('out');

await build({
  entryPoints: ['server/exe.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: 'dist/server.cjs',
  external: ['bufferutil', 'utf-8-validate'],
});

writeFileSync('dist/sea.json', JSON.stringify({
  main: 'dist/server.cjs',
  output: 'dist/sea.blob',
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  useSnapshot: false,
  assets,
}));
execFileSync(process.execPath, ['--experimental-sea-config', 'dist/sea.json'], { stdio: 'inherit' });

// blob и node.exe обязаны быть одной версии
function windowsNode() {
  if (process.platform === 'win32' && process.arch === 'x64') return process.execPath;
  const version = process.versions.node;
  const dir = join('vendor', version);
  const file = join(dir, 'package', 'bin', 'node.exe');
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    execFileSync('npm', ['pack', `node-win-x64@${version}`, '--pack-destination', dir], { stdio: 'inherit' });
    execFileSync('tar', ['-xzf', join(dir, `node-win-x64-${version}.tgz`), '-C', dir], { stdio: 'inherit' });
  }
  return file;
}
const source = windowsNode();
const exe = 'dist/4DChess.exe';
copyFileSync(source, exe);
await inject(exe, 'NODE_SEA_BLOB', readFileSync('dist/sea.blob'), {
  sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
});
console.log(`Готово: ${exe}`);
