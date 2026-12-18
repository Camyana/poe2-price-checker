// Bundles the three Electron entry points with esbuild.
// Type checking is separate: run `npm run typecheck`.
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const common = { bundle: true, sourcemap: true, logLevel: 'info', target: 'es2022' };

await rm('dist', { recursive: true, force: true });
await mkdir('dist/renderer/guide', { recursive: true });
await mkdir('dist/renderer/tiers', { recursive: true });
await mkdir('dist/renderer/reveal', { recursive: true });
await mkdir('dist/renderer/money-guides', { recursive: true });
await mkdir('dist/renderer/currency-exchange', { recursive: true });
await mkdir('dist/renderer/sales', { recursive: true });
await mkdir('dist/renderer/appearance', { recursive: true });
await mkdir('dist/renderer/dashboard', { recursive: true });

await Promise.all([
  build({
    ...common,
    entryPoints: ['src/main/index.ts'],
    outfile: 'dist/main/index.js',
    platform: 'node',
    format: 'cjs',
    // Native / Electron modules must stay as runtime requires.
    external: ['electron', 'uiohook-napi', 'electron-updater'],
  }),
  build({
    ...common,
    entryPoints: ['src/preload/index.ts'],
    outfile: 'dist/preload/index.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/preload/filter-designer.ts'],
    outfile: 'dist/preload/filter-designer.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/filter-designer/designer.ts'],
    outfile: 'dist/renderer/filter-designer/designer.js',
    platform: 'browser',
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: ['src/preload/guide.ts'],
    outfile: 'dist/preload/guide.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/guide/guide.ts'],
    outfile: 'dist/renderer/guide/guide.js',
    platform: 'browser',
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: ['src/preload/reveal.ts'],
    outfile: 'dist/preload/reveal.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/reveal/reveal.ts'],
    outfile: 'dist/renderer/reveal/reveal.js',
    platform: 'browser',
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: ['src/preload/tiers.ts'],
    outfile: 'dist/preload/tiers.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/tiers/tiers.ts'],
    outfile: 'dist/renderer/tiers/tiers.js',
    platform: 'browser',
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: ['src/preload/money-guides.ts'],
    outfile: 'dist/preload/money-guides.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/money-guides/guides.ts'],
    outfile: 'dist/renderer/money-guides/guides.js',
    platform: 'browser',
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: ['src/preload/currency-exchange.ts'],
    outfile: 'dist/preload/currency-exchange.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/currency-exchange/exchange.ts'],
    outfile: 'dist/renderer/currency-exchange/exchange.js',
    platform: 'browser',
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: ['src/preload/sales.ts'],
    outfile: 'dist/preload/sales.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/sales/sales.ts'],
    outfile: 'dist/renderer/sales/sales.js',
    platform: 'browser',
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: ['src/preload/appearance.ts'],
    outfile: 'dist/preload/appearance.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/appearance/appearance.ts'],
    outfile: 'dist/renderer/appearance/appearance.js',
    platform: 'browser',
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: ['src/preload/dashboard.ts'],
    outfile: 'dist/preload/dashboard.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/dashboard/dashboard.ts'],
    outfile: 'dist/renderer/dashboard/dashboard.js',
    platform: 'browser',
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/overlay.ts'],
    outfile: 'dist/renderer/overlay.js',
    platform: 'browser',
    format: 'iife',
  }),
]);

await cp('src/renderer/index.html', 'dist/renderer/index.html');
await cp('src/renderer/styles.css', 'dist/renderer/styles.css');
// The price overlay's item font (Marcellus SC) and its licence.
await cp('src/renderer/fonts', 'dist/renderer/fonts', { recursive: true });
await cp('src/renderer/filter-designer/index.html', 'dist/renderer/filter-designer/index.html');
await cp('src/renderer/filter-designer/designer.css', 'dist/renderer/filter-designer/designer.css');
await cp('src/renderer/filter-designer/simple.css', 'dist/renderer/filter-designer/simple.css');
await cp('src/renderer/filter-designer/advanced.css', 'dist/renderer/filter-designer/advanced.css');
await cp('src/renderer/guide/index.html', 'dist/renderer/guide/index.html');
await cp('src/renderer/guide/guide.css', 'dist/renderer/guide/guide.css');
await cp('src/renderer/tiers/index.html', 'dist/renderer/tiers/index.html');
await cp('src/renderer/tiers/tiers.css', 'dist/renderer/tiers/tiers.css');
await cp('src/renderer/reveal/index.html', 'dist/renderer/reveal/index.html');
await cp('src/renderer/reveal/reveal.css', 'dist/renderer/reveal/reveal.css');
await cp('src/renderer/money-guides/index.html', 'dist/renderer/money-guides/index.html');
await cp('src/renderer/money-guides/guides.css', 'dist/renderer/money-guides/guides.css');
await cp('src/renderer/currency-exchange/index.html', 'dist/renderer/currency-exchange/index.html');
await cp('src/renderer/currency-exchange/exchange.css', 'dist/renderer/currency-exchange/exchange.css');
await cp('src/renderer/sales/index.html', 'dist/renderer/sales/index.html');
await cp('src/renderer/sales/sales.css', 'dist/renderer/sales/sales.css');
await cp('src/renderer/appearance/index.html', 'dist/renderer/appearance/index.html');
await cp('src/renderer/appearance/appearance.css', 'dist/renderer/appearance/appearance.css');
await cp('src/renderer/dashboard/index.html', 'dist/renderer/dashboard/index.html');
await cp('src/renderer/dashboard/dashboard.css', 'dist/renderer/dashboard/dashboard.css');
