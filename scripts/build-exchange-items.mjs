// Builds src/core/pricing/exchange-items.json: item name -> game item path,
// for everything that can trade on the in-game Currency Exchange.
//
// GGG's Currency Exchange history (web.poecdn.com/api/currency-exchange)
// names items by their internal path (Metadata/Items/Currency/CurrencyModValues),
// while the trade site and price checks use names (Divine Orb). This table
// joins the two, so the 24 hour price chart can find an item's markets.
//
// Source: RePoE (repoe-fork), which exports the game's base item table
// (item data (c) Grinding Gear Games).
//
//   node scripts/build-exchange-items.mjs
//
// Re-run after a game patch adds new currency.
import { writeFile } from 'node:fs/promises';

const SOURCE = 'https://raw.githubusercontent.com/repoe-fork/poe2/master/data/base_items.json';

/** Item classes that trade on the Currency Exchange (checked against a live hourly digest). */
const CLASSES = new Set([
  'StackableCurrency',
  'Omen',
  'SoulCore',
  'UncutSkillGemStackable',
  'UncutSupportGemStackable',
  'UncutReservationGemStackable',
  'Support Skill Gem',
  'MapFragment',
  'AtlasCurrency',
  'Breachstone',
  'VaultKey',
  'PinnacleKeyStackable',
  'Expedition2Logbooks',
  'IncubatorStackable',
  'DelveStackableSocketableCurrency',
]);

const res = await fetch(SOURCE);
if (!res.ok) throw new Error(`${SOURCE}: HTTP ${res.status}`);
const items = await res.json();

/** Lowercase name -> path, or several paths when names repeat (the hourly data says which trades). */
const out = {};
for (const [path, item] of Object.entries(items)) {
  if (!CLASSES.has(item.item_class) || !item.name || item.release_state === 'unreleased') continue;
  if (item.name.startsWith('[')) continue; // [DNT], [UNUSED]...
  const key = item.name.toLowerCase();
  const prev = out[key];
  out[key] = prev === undefined ? path : [prev, path].flat();
}

const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
await writeFile('src/core/pricing/exchange-items.json', JSON.stringify(sorted, null, 0) + '\n');
console.log(`Wrote ${Object.keys(sorted).length} exchange items`);
