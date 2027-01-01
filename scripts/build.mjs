// Bundles the three Electron entry points with esbuild.
// Type checking is separate: run `npm run typecheck`.
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const common = { bundle: true, sourcemap: true, logLevel: 'info', target: 'es2022' };

await rm('dist', { recursive: true, force: true });
await mkdir('dist/renderer/guide', { recursive: true });
await mkdir('dist/renderer/tiers', { recursive: true });
await mkdir('dist/renderer/listings', { recursive: true });
await mkdir('dist/renderer/reveal', { recursive: true });
await mkdir('dist/renderer/biomes', { recursive: true });
await mkdir('dist/renderer/temple', { recursive: true });
await mkdir('dist/renderer/crafting', { recursive: true });
await mkdir('dist/renderer/money-guides', { recursive: true });
await mkdir('dist/renderer/currency-exchange', { recursive: true });
await mkdir('dist/renderer/base-values', { recursive: true });
await mkdir('dist/renderer/sales', { recursive: true });
await mkdir('dist/renderer/appearance', { recursive: true });
await mkdir('dist/renderer/dashboard', { recursive: true });
await mkdir('dist/renderer/trade-market', { recursive: true });
await mkdir('dist/renderer/pob', { recursive: true });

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
  // Path of Building's engine host: runs in a utility process and loads PoB's LuaJIT through koffi.
  build({
    ...common,
    entryPoints: ['src/main/pob-engine/host.ts'],
    outfile: 'dist/main/pob-host.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron', 'koffi'],
  }),
  // One automatic price update of a loot filter, in a utility process so the app never stutters for it.
  build({
    ...common,
    entryPoints: ['src/main/price-update-host.ts'],
    outfile: 'dist/main/price-update-host.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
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
    entryPoints: ['src/preload/biomes.ts'],
    outfile: 'dist/preload/biomes.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/biomes/biomes.ts'],
    outfile: 'dist/renderer/biomes/biomes.js',
    platform: 'browser',
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: ['src/preload/temple.ts'],
    outfile: 'dist/preload/temple.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/temple/temple.ts', 'src/renderer/temple/plan-worker.ts'],
    outdir: 'dist/renderer/temple',
    platform: 'browser',
    format: 'iife',
  }),
  build({
    ...common,
    entryPoints: ['src/preload/crafting.ts'],
    outfile: 'dist/preload/crafting.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    // The page, and the worker that looks for the cheapest way.
    entryPoints: ['src/renderer/crafting/crafting.ts', 'src/renderer/crafting/plan-worker.ts'],
    outdir: 'dist/renderer/crafting',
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
    entryPoints: ['src/preload/listings.ts'],
    outfile: 'dist/preload/listings.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/listings/listings.ts'],
    outfile: 'dist/renderer/listings/listings.js',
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
    entryPoints: ['src/preload/base-values.ts'],
    outfile: 'dist/preload/base-values.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/base-values/bases.ts'],
    outfile: 'dist/renderer/base-values/bases.js',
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
    entryPoints: ['src/preload/trade-market.ts'],
    outfile: 'dist/preload/trade-market.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  // The trade site's own preload, inside the Trade market's <webview> (sandboxed).
  build({
    ...common,
    entryPoints: ['src/preload/trade-guest.ts'],
    outfile: 'dist/preload/trade-guest.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/trade-market/market.ts'],
    outfile: 'dist/renderer/trade-market/market.js',
    platform: 'browser',
    format: 'iife',
  }),
  // The Path of Building page: the Trade market's build and Compare, laid out like PoB (same preload).
  build({
    ...common,
    entryPoints: ['src/renderer/pob/pob.ts'],
    outfile: 'dist/renderer/pob/pob.js',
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
await cp('src/renderer/themes', 'dist/renderer/themes', { recursive: true });
// Painted pictures any page can use (../art/<name>.png).
await cp('src/renderer/art', 'dist/renderer/art', { recursive: true });
await cp('src/renderer/filter-designer/index.html', 'dist/renderer/filter-designer/index.html');
await cp('src/renderer/filter-designer/designer.css', 'dist/renderer/filter-designer/designer.css');
await cp('src/renderer/filter-designer/simple.css', 'dist/renderer/filter-designer/simple.css');
await cp('src/renderer/filter-designer/advanced.css', 'dist/renderer/filter-designer/advanced.css');
await cp('src/renderer/guide/index.html', 'dist/renderer/guide/index.html');
await cp('src/renderer/guide/guide.css', 'dist/renderer/guide/guide.css');
await cp('src/renderer/tiers/index.html', 'dist/renderer/tiers/index.html');
await cp('src/renderer/tiers/tiers.css', 'dist/renderer/tiers/tiers.css');
await cp('src/renderer/listings/index.html', 'dist/renderer/listings/index.html');
await cp('src/renderer/listings/listings.css', 'dist/renderer/listings/listings.css');
await cp('src/renderer/reveal/index.html', 'dist/renderer/reveal/index.html');
await cp('src/renderer/reveal/reveal.css', 'dist/renderer/reveal/reveal.css');
await cp('src/renderer/biomes/index.html', 'dist/renderer/biomes/index.html');
await cp('src/renderer/biomes/biomes.css', 'dist/renderer/biomes/biomes.css');
await cp('src/renderer/temple/index.html', 'dist/renderer/temple/index.html');
await cp('src/renderer/temple/temple.css', 'dist/renderer/temple/temple.css');
await cp('src/renderer/crafting/index.html', 'dist/renderer/crafting/index.html');
await cp('src/renderer/crafting/crafting.css', 'dist/renderer/crafting/crafting.css');
// Its data's licence asks for the notice in every copy.
await cp('src/core/crafting/CRAFTED-EXILE-LICENSE.txt', 'dist/renderer/crafting/CRAFTED-EXILE-LICENSE.txt');
await cp('src/renderer/money-guides/index.html', 'dist/renderer/money-guides/index.html');
await cp('src/renderer/money-guides/guides.css', 'dist/renderer/money-guides/guides.css');
await cp('src/renderer/currency-exchange/index.html', 'dist/renderer/currency-exchange/index.html');
await cp('src/renderer/currency-exchange/exchange.css', 'dist/renderer/currency-exchange/exchange.css');
// The Simple | Advanced switch the pages share.
await cp('src/renderer/view-switch.css', 'dist/renderer/view-switch.css');
await cp('src/renderer/base-values/index.html', 'dist/renderer/base-values/index.html');
await cp('src/renderer/base-values/bases.css', 'dist/renderer/base-values/bases.css');
await cp('src/renderer/sales/index.html', 'dist/renderer/sales/index.html');
await cp('src/renderer/sales/sales.css', 'dist/renderer/sales/sales.css');
await cp('src/renderer/appearance/index.html', 'dist/renderer/appearance/index.html');
await cp('src/renderer/appearance/appearance.css', 'dist/renderer/appearance/appearance.css');
await cp('src/renderer/dashboard/index.html', 'dist/renderer/dashboard/index.html');
await cp('src/renderer/dashboard/dashboard.css', 'dist/renderer/dashboard/dashboard.css');
// The rail's icons, one per tile.
await cp('src/renderer/dashboard/icons', 'dist/renderer/dashboard/icons', { recursive: true });
await cp('src/renderer/trade-market/index.html', 'dist/renderer/trade-market/index.html');
await cp('src/renderer/trade-market/market.css', 'dist/renderer/trade-market/market.css');
await cp('src/renderer/pob/index.html', 'dist/renderer/pob/index.html');
await cp('src/renderer/pob/pob.css', 'dist/renderer/pob/pob.css');
await cp('src/renderer/pob/simple.css', 'dist/renderer/pob/simple.css');
// What the PoB engine host runs inside Path of Building (Lua).
await cp('src/pob-engine', 'dist/pob', { recursive: true });
