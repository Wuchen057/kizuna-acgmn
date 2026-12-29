import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isWatch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const mainOptions = {
  entryPoints: [path.join(rootDir, 'electron/main.ts')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(rootDir, 'dist-electron/main.cjs'),
  external: ['electron', 'sql.js', 'node:sqlite'],
  sourcemap: true,
};

/** @type {import('esbuild').BuildOptions} */
const preloadOptions = {
  entryPoints: [path.join(rootDir, 'electron/preload.ts')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(rootDir, 'dist-electron/preload.cjs'),
  external: ['electron'],
  sourcemap: true,
};

if (isWatch) {
  const [mainCtx, preloadCtx] = await Promise.all([
    esbuild.context(mainOptions),
    esbuild.context(preloadOptions),
  ]);
  await Promise.all([mainCtx.watch(), preloadCtx.watch()]);
  console.log('[electron] watching main & preload...');
} else {
  await Promise.all([esbuild.build(mainOptions), esbuild.build(preloadOptions)]);
  console.log('[electron] built main.cjs & preload.cjs');
}
