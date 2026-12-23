/**
 * Stash searches for the guides' tablets, to paste in the game's stash or
 * map device search. The search takes regular expressions; each "quoted"
 * piece must match some line of the item, so pieces side by side all have to
 * match, and a | inside one piece takes any of its parts. ^ ties a piece to
 * the start of a line.
 *
 * Each tablet mod is found by a short piece of its text that no other tablet
 * mod has (`test/farming.test.ts` checks every piece against every mod in
 * `TABLET_MOD_LINES`), so a search never takes a tablet for a mod it lacks.
 */
import type { TabletPlan } from './types';

/**
 * Every mod a Precursor Tablet can roll, as the game writes it on the item,
 * with # for each number (patch 1.0.0.5, from poe2.re's tablet list, 22 Dec
 * 2026). Only for checking that the pieces below are each one mod's own.
 */
export const TABLET_MOD_LINES: readonly string[] = [
  '# extra pack of Monsters around Vaal Beacons in Map',
  '# additional Rare Monsters are spawned from Abysses in Map',
  '#% chance for an extra packs of Monsters around Vaal Beacons in Map',
  '#% chance to add a Vaal Beacon Unique Monster to the Map',
  '#% chance to gain an additional Crystal from Vaal Beacons in Map',
  '#% increased chance for Abyssal monsters in Map to have Abyssal Modifiers',
  '#% increased chance for Desecrated Currency from Abysses in Map',
  '#% increased chance Vaal Beacon Chests are Rare in Map',
  '#% increased chance Vaal Beacons summon additional Monsters in Map',
  '#% increased Effectiveness of Rare Breach Monsters in Map',
  '#% increased Expedition Explosive Area of Effect in Map',
  '#% increased Expedition Monster Rarity in Map',
  '#% increased Experience gain in Map',
  '#% increased Gold found in Map',
  '#% increased Pack Size for Monsters around Vaal Beacons in Map',
  '#% increased Pack Size in Map',
  '#% increased Quantity of Expedition Logbooks dropped by Runic Monsters in Map',
  '#% increased Quantity of Hiveblood found in Map',
  '#% increased Quantity of Items dropped by Map Bosses',
  '#% increased Quantity of Waystones dropped by Map Bosses',
  '#% increased Quantity of Waystones found in Map',
  '#% increased Quantity of Wombgifts found in Map',
  '#% increased Rarity of Items dropped by Map Bosses',
  '#% increased Rarity of Items found in Map',
  '#% increased Stack size of Simulacrum Splinters found in Map',
  'Abyss Pits in Map are twice as likely to have Rewards',
  'Abyssal Monsters have #% increased Effectiveness for each closed Pit, up to #%',
  'Abysses in Map have #% increased chance to lead to an Abyssal Depths',
  'Abysses in Map spawn #% increased Monsters',
  'Breaches in Map have #% increased Pack Size',
  'Deferring Favours at Ritual Altars in Map costs #% reduced Tribute',
  'Delirium Encounters in Map are #% more likely to spawn Unique Bosses',
  'Delirium Fog in Map applies #% increased Deliriousness to Players',
  'Delirium Fog in Map dissipates #% slower',
  'Delirium Fog in Map lasts # additional seconds before dissipating',
  'Delirium Fog in Map spawns #% increased Fracturing Mirrors',
  'Delirium Fog in Map spawns #% increased Mirror Shards',
  'Delirium Monsters in Map have #% increased Pack Size',
  'Expeditions contain # Additional Boss encased in ice in Map',
  'Expeditions contain # Additional Verisium Sentries in Map',
  'Expeditions contain # buried Strongboxes in Map',
  'Expeditions contain # Vaal Relics in Map',
  'Expeditions have +#% Surpassing chance to contain an additional Verisium Remnant',
  'Expeditions have +#% Surpassing chance to Duplicate Runic Monsters in Map',
  'Favours Deferred at Ritual Altars in Map reappear #% sooner',
  'Favours Rerolled at Ritual Altars in Map have #% chance to cost no Tribute',
  'Map Bosses grant #% increased Experience',
  'Map contains # additional Azmeri Spirit',
  'Map contains # additional Azmeri Spirits',
  'Map contains # additional Essences',
  'Map contains # additional Rare Chests',
  'Map contains # additional Shrines',
  'Map contains # additional Strongboxes',
  'Map contains #% increased number of Runic Monster Markers',
  'Map contains an additional Abyss',
  'Map contains an additional Essence',
  'Map contains an additional Shrine',
  'Map contains an additional Strongbox',
  'Map contains an additional Summoning Circle',
  'Map has # additional random Modifier',
  'Map has #% chance to contain four additional Abysses',
  'Map has #% increased chance to contain a Summoning Circle',
  'Map has #% increased chance to contain Azmeri Spirits',
  'Map has #% increased chance to contain Essences',
  'Map has #% increased chance to contain Rogue Exiles',
  'Map has #% increased chance to contain Shrines',
  'Map has #% increased chance to contain Strongboxes',
  'Map has #% increased Magic Monsters',
  'Map has #% increased Monster Rarity',
  'Map has #% increased number of Rare Monsters',
  'Map is inhabited by # additional Rogue Exile',
  'Monsters from Verisium Remnants drop #% increased Verisium',
  'Monsters have #% increased Effectiveness',
  'Monsters Sacrificed at Ritual Altars in Map grant #% increased Tribute',
  'Rerolling Favours at Ritual Altars in Map costs #% reduced Tribute',
  'Revived Monsters from Ritual Altars in Map have #% increased chance to be Magic',
  'Revived Monsters from Ritual Altars in Map have #% increased chance to be Rare',
  'Ritual Altars in Map allow rerolling Favours # additional times',
  'Ritual Favours in Map have #% increased chance to be Omens',
  'Slaying Rare Monsters in Map pauses the Delirium Mirror Timer for # seconds',
  'The first # unearthed Runic Monsters will be Rare Monsters in Map',
  'Unique Monsters have # additional Rare Modifier',
  'Unstable Breaches in Map have #% increased chance to contain Vruun, Marshal of Xesht',
  'Unstable Breaches in Map spawn # additional Rare Monsters when Stabilised',
  'Verisium Remnants have +#% chance to add an additional Runic Modifier in Map',
  'Wombgifts have #% chance to drop one Level higher in Map',
];

export interface TabletMod {
  /** The mod as the game writes it, one of `TABLET_MOD_LINES`. */
  line: string;
  /** The piece of it the stash search looks for. */
  find: string;
  /** How the guides write it on a tablet card. */
  says: readonly string[];
}

/** The tablet mods the guides ask for. */
export const TABLET_MODS: readonly TabletMod[] = [
  { line: 'Map has # additional random Modifier', find: 'random mod', says: ['Map has 1 additional random Modifier', '1 additional random Modifier'] },
  {
    line: 'Map has #% increased number of Rare Monsters',
    find: 'number of rare',
    says: ['Map has 25-35% increased number of Rare Monsters', 'More Rare Monsters'],
  },
  // "Abyssal Monsters have ...% increased Effectiveness" is another mod: only a line that starts so.
  { line: 'Monsters have #% increased Effectiveness', find: '^monsters have', says: ['Monsters have increased Effectiveness'] },
  // Expedition tablets have "Expedition Monster Rarity".
  { line: 'Map has #% increased Monster Rarity', find: 'has.*monster rarity', says: ['Increased Monster Rarity'] },
  { line: '#% increased Rarity of Items found in Map', find: 'items found', says: ['Increased Item Rarity'] },
  { line: '#% increased Pack Size in Map', find: 'pack size in', says: ['Increased Pack Size'] },
  {
    line: 'Abysses in Map have #% increased chance to lead to an Abyssal Depths',
    find: 'abyssal depths',
    says: ['Abysses in Map have increased chance to lead to an Abyssal Depths'],
  },
  { line: 'Map is inhabited by # additional Rogue Exile', find: 'inhabited', says: ['Map is inhabited by 1 additional Rogue Exile'] },
  { line: 'Map has #% chance to contain four additional Abysses', find: 'four additional', says: ['30-40% chance to contain four additional Abysses'] },
  { line: 'Abyss Pits in Map are twice as likely to have Rewards', find: 'twice as likely', says: ['Abyss Pits in Map are twice as likely to have Rewards'] },
  {
    line: '#% increased Quantity of Waystones dropped by Map Bosses',
    find: 'waystones dropped',
    says: ['Increased Quantity of Waystones dropped by Map Bosses'],
  },
  { line: 'Ritual Favours in Map have #% increased chance to be Omens', find: 'be omens', says: ['Ritual Favours have increased chance to be Omens'] },
  // "Favours Rerolled at Ritual Altars ..." is another mod.
  { line: 'Rerolling Favours at Ritual Altars in Map costs #% reduced Tribute', find: '^rerolling', says: ['Rerolling Favours costs reduced Tribute'] },
  { line: 'Deferring Favours at Ritual Altars in Map costs #% reduced Tribute', find: '^deferring', says: ['Deferring Favours costs reduced Tribute'] },
  {
    line: 'Ritual Altars in Map allow rerolling Favours # additional times',
    find: 'allow rerolling',
    says: ['Ritual Altars allow rerolling Favours an additional time'],
  },
  {
    line: 'Unstable Breaches in Map spawn # additional Rare Monsters when Stabilised',
    find: 'when stabilised',
    says: ['Unstable Breaches spawn 2 additional Rare Monsters when Stabilised'],
  },
  {
    line: 'Delirium Encounters in Map are #% more likely to spawn Unique Bosses',
    find: 'unique bosses',
    says: ['Delirium Encounters more likely to spawn Unique Bosses'],
  },
  { line: 'Delirium Fog in Map spawns #% increased Mirror Shards', find: 'mirror shards', says: ['Delirium Fog spawns increased Mirror Shards'] },
  {
    line: '#% increased Stack size of Simulacrum Splinters found in Map',
    find: 'simulacrum',
    says: ['Increased Stack size of Simulacrum Splinters'],
  },
  {
    line: '#% increased Quantity of Expedition Logbooks dropped by Runic Monsters in Map',
    find: 'logbooks',
    says: ['Increased Quantity of Expedition Logbooks dropped by Runic Monsters'],
  },
  {
    line: 'Map contains #% increased number of Runic Monster Markers',
    find: 'monster markers',
    says: ['Increased number of Runic Monster Markers'],
  },
];

/** The search piece for a mod as a guide writes it, or undefined. */
export function tabletModFind(text: string): string | undefined {
  const want = text.trim().toLowerCase();
  return TABLET_MODS.find((m) => m.says.some((s) => s.toLowerCase() === want))?.find;
}

export interface StashSearch {
  label: string;
  value: string;
}

const piece = (s: string): string => `"${s}"`;

/**
 * The searches to copy for one tablet card: the unique by name; otherwise its
 * base and every must-have mod, and, when it has nice-to-haves, the same with
 * any one of them. None when a mod has no search piece, so a search never
 * finds less than the card asks for.
 */
export function tabletSearches(t: TabletPlan): StashSearch[] {
  if (t.unique) return [{ label: 'Find it', value: piece(t.unique.toLowerCase()) }];
  const must = (t.must ?? []).map(tabletModFind);
  const nice = (t.nice ?? []).map(tabletModFind);
  if ([...must, ...nice].some((f) => f === undefined)) return [];
  const base = [piece(t.type.toLowerCase()), ...(must as string[]).map(piece)];
  const out: StashSearch[] = [{ label: must.length ? 'Must have' : 'Any roll', value: base.join(' ') }];
  if (nice.length) {
    out.push({ label: must.length ? 'Must + a nice one' : 'Any nice one', value: [...base, piece(nice.join('|'))].join(' ') });
  }
  return out;
}
