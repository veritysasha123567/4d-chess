// Готовит app-build/ для electron-builder: всё приложение в одном bundle, без node_modules.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const root = JSON.parse(readFileSync('package.json', 'utf8'));
rmSync('app-build', { recursive: true, force: true });
mkdirSync('app-build', { recursive: true });
cpSync('out', 'app-build/out', { recursive: true });

await build({
  entryPoints: ['electron/main.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: 'app-build/main.cjs',
  external: ['electron', 'bufferutil', 'utf-8-validate'],
});

writeFileSync('app-build/package.json', JSON.stringify({
  name: 'chess4d',
  productName: '4DChess',
  version: root.version,
  description: '4D Chess',
  author: 'veritysasha123567',
  main: 'main.cjs',
  build: {
    appId: 'com.veritysasha.chess4d',
    electronVersion: root.devDependencies.electron.replace(/^[^\d]*/, ''),
    directories: { output: '../dist' },
    files: ['main.cjs', 'out/**'],
    win: { target: 'portable' },
    portable: { artifactName: '4DChess.exe' },
  },
}, null, 2));
