/**
 * A readable name for a trade search, for the Trade market's history and
 * saved searches: "Topaz Ring" with "+# to maximum Life ≥ 60", "Instant
 * buyout" and the like under it. Works from the body the site sent, so the
 * names of stats and exchange items come from the site's own lists.
 */
import type { TradeKind } from './records';

export interface DescribeLookups {
  /** A stat id's wording on the trade site ("+# to maximum Life"). */
  stat?(id: string): string | undefined;
  /** An exchange item id's name ("divine" -> "Divine Orb"). */
  item?(id: string): string | undefined;
}

export interface SearchDescription {
  title: string;
  details: string[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** The site's listing status options (2026-12-21). */
const STATUS: Record<string, string> = {
  securable: 'Instant buyout',
  online: 'In person, online',
  onlineleague: 'In person, in league',
  available: 'Instant buyout and in person',
  any: 'Any status',
};

/** Item categories by the site's id, the ones a search usually names. */
const CATEGORIES: Record<string, string> = {
  weapon: 'Any weapon',
  'weapon.onemelee': 'One-handed melee weapon',
  'weapon.twomelee': 'Two-handed melee weapon',
  'weapon.bow': 'Bow',
  'weapon.crossbow': 'Crossbow',
  'weapon.wand': 'Wand',
  'weapon.sceptre': 'Sceptre',
  'weapon.staff': 'Staff',
  'weapon.warstaff': 'Quarterstaff',
  'weapon.spear': 'Spear',
  'weapon.trap': 'Trap',
  'weapon.talisman': 'Talisman',
  armour: 'Any armour',
  'armour.helmet': 'Helmet',
  'armour.chest': 'Body Armour',
  'armour.gloves': 'Gloves',
  'armour.boots': 'Boots',
  'armour.quiver': 'Quiver',
  'armour.shield': 'Shield',
  'armour.focus': 'Focus',
  'armour.buckler': 'Buckler',
  accessory: 'Any accessory',
  'accessory.amulet': 'Amulet',
  'accessory.ring': 'Ring',
  'accessory.belt': 'Belt',
  jewel: 'Any jewel',
  flask: 'Any flask',
  'flask.life': 'Life Flask',
  'flask.mana': 'Mana Flask',
  'azmeri.charm': 'Charm',
  'map.waystone': 'Waystone',
  'map.tablet': 'Tablet',
  gem: 'Any gem',
  'sanctum.relic': 'Relic',
};

/** Equipment and other number filters the site keys by short names. */
const NUMBER_FILTERS: Record<string, string> = {
  ar: 'Armour',
  ev: 'Evasion',
  es: 'Energy Shield',
  ward: 'Runic Ward',
  block: 'Block',
  spirit: 'Spirit',
  dps: 'DPS',
  pdps: 'Physical DPS',
  edps: 'Elemental DPS',
  aps: 'Attacks per second',
  crit: 'Critical hit chance',
  damage: 'Damage',
  rune_sockets: 'Rune sockets',
  ilvl: 'Item level',
  quality: 'Quality',
  gem_level: 'Gem level',
  gem_sockets: 'Gem sockets',
  area_level: 'Area level',
  map_tier: 'Waystone tier',
  lvl: 'Level requirement',
  str: 'Strength requirement',
  dex: 'Dexterity requirement',
  int: 'Intelligence requirement',
  total_augment_sockets: 'Augment sockets',
  unidentified_tier: 'Unidentified tier',
};

/** Yes/no filters, said the way the player would. */
const FLAGS: Record<string, [string, string]> = {
  corrupted: ['Corrupted', 'Not corrupted'],
  identified: ['Identified', 'Unidentified'],
  mirrored: ['Mirrored', 'Not mirrored'],
  sanctified: ['Sanctified', 'Not sanctified'],
  fractured_item: ['Fractured', 'Not fractured'],
  desecrated: ['Desecrated', 'Not desecrated'],
  twice_corrupted: ['Twice corrupted', 'Not twice corrupted'],
};

/** Price options: what currency an asking price must be in. */
const PRICE_OPTIONS: Record<string, string> = {
  exalted_divine: 'ex or div',
  exalted: 'ex',
  divine: 'div',
  chaos: 'chaos',
};

/** "≥ 60", "≤ 80" or "60-80". */
function bounds(value: unknown): string {
  if (!isObj(value)) return '';
  const min = num(value.min);
  const max = num(value.max);
  if (min !== undefined && max !== undefined) return min === max ? `= ${min}` : `${min}-${max}`;
  if (min !== undefined) return `≥ ${min}`;
  if (max !== undefined) return `≤ ${max}`;
  return '';
}

/** The `type` or `name` of a query: a string, or { option } on items the site tells apart. */
function optionText(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (isObj(value) && typeof value.option === 'string' && value.option.trim()) return value.option.trim();
  return undefined;
}

function filterOption(filters: Obj | undefined, key: string): string | undefined {
  const f = filters?.[key];
  return isObj(f) && typeof f.option === 'string' ? f.option : undefined;
}

/** The filters of one of the query's filter groups (type_filters, misc_filters...), unless switched off. */
function group(query: Obj, name: string): Obj | undefined {
  const g = isObj(query.filters) ? query.filters[name] : undefined;
  if (!isObj(g) || g.disabled === true) return undefined;
  return isObj(g.filters) ? g.filters : undefined;
}

function categoryName(id: string): string {
  if (CATEGORIES[id]) return CATEGORIES[id];
  const last = id.split('.').pop() ?? id;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

function statLine(filter: unknown, lookups: DescribeLookups): string | undefined {
  if (!isObj(filter) || filter.disabled === true || typeof filter.id !== 'string') return undefined;
  const text = lookups.stat?.(filter.id) ?? filter.id;
  const b = bounds(filter.value);
  return b ? `${text.replace(/\n/g, ' ')} ${b}` : text.replace(/\n/g, ' ');
}

function statDetails(query: Obj, lookups: DescribeLookups): string[] {
  const out: string[] = [];
  for (const g of list(query.stats)) {
    if (!isObj(g) || g.disabled === true) continue;
    const lines = list(g.filters)
      .map((f) => statLine(f, lookups))
      .filter((l): l is string => !!l);
    if (!lines.length) continue;
    const type = typeof g.type === 'string' ? g.type : 'and';
    if (type === 'and') out.push(...lines);
    else if (type === 'not') out.push(...lines.map((l) => `Not: ${l}`));
    else if (type === 'count') {
      const min = isObj(g.value) ? num(g.value.min) : undefined;
      out.push(`${min ?? 1} of: ${lines.join('; ')}`);
    } else if (type.startsWith('weight')) {
      const b = bounds(g.value);
      out.push(`Weighted sum${b ? ` ${b}` : ''}: ${lines.length} stats`);
    } else out.push(...lines);
  }
  return out;
}

function filterDetails(query: Obj): string[] {
  const out: string[] = [];
  for (const name of ['equipment_filters', 'req_filters', 'misc_filters', 'map_filters', 'socket_filters']) {
    const filters = group(query, name);
    if (!filters) continue;
    for (const [key, value] of Object.entries(filters)) {
      if (!isObj(value)) continue;
      const flag = FLAGS[key];
      if (flag && typeof value.option === 'string') {
        if (value.option === 'true') out.push(flag[0]);
        else if (value.option === 'false') out.push(flag[1]);
        continue;
      }
      const b = bounds(value);
      if (b) out.push(`${NUMBER_FILTERS[key] ?? key} ${b}`);
    }
  }
  const trade = group(query, 'trade_filters');
  const price = isObj(trade?.price) ? trade.price : undefined;
  if (price) {
    const b = bounds(price);
    const unit = typeof price.option === 'string' ? (PRICE_OPTIONS[price.option] ?? price.option) : '';
    if (b) out.push(`Price ${b}${unit ? ` ${unit}` : ''}`);
    else if (unit) out.push(`Priced in ${unit}`);
  }
  return out;
}

/** The search's name and its filters as short lines, most telling first. */
export function describeSearch(kind: TradeKind, body: Record<string, unknown>, lookups: DescribeLookups = {}): SearchDescription {
  const query = isObj(body.query) ? body.query : {};
  const status = isObj(query.status) && typeof query.status.option === 'string' ? STATUS[query.status.option] : undefined;

  if (kind === 'exchange') {
    const names = (ids: unknown) =>
      list(ids)
        .filter((id): id is string => typeof id === 'string')
        .map((id) => lookups.item?.(id) ?? id);
    const want = names(query.want);
    const have = names(query.have);
    const title = want.length ? `Buy ${want.join(', ')}` : have.length ? `Sell ${have.join(', ')}` : 'Currency exchange';
    const details: string[] = [];
    if (want.length && have.length) details.push(`Pay with ${have.join(', ')}`);
    if (status) details.push(status);
    return { title, details };
  }

  const types = group(query, 'type_filters');
  const category = filterOption(types, 'category');
  const rarity = filterOption(types, 'rarity');
  const name = optionText(query.name);
  const type = optionText(query.type);
  const term = optionText(query.term);
  let title: string;
  if (name) title = name;
  else if (type) title = type;
  else if (term) title = `"${term}"`;
  else if (category) title = categoryName(category);
  else title = 'Any item';
  // Say what the search leaves open: a rare of any helmet base, a unique of a kind.
  if (!name && rarity && rarity !== 'any') {
    const word = rarity === 'nonunique' ? 'Non-unique' : rarity.charAt(0).toUpperCase() + rarity.slice(1);
    if (title === 'Any item') title = `Any ${word.toLowerCase()} item`;
    else title = `${word} ${title}`;
  }
  if (name && type && !title.includes(type)) title = `${name}, ${type}`;
  const details = [...statDetails(query, lookups), ...filterDetails(query)];
  if (status) details.push(status);
  return { title, details };
}
