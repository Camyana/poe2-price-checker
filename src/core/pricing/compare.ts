import { extractNumbers } from '../item/parser';
import type { ListedItem, ListedModKind, Versus } from './listed-item';
import type { SearchDraft } from './types';

/**
 * Marks each line of a listed item better or worse than the same line on the
 * item being checked, for the up and down arrows on the hover card (added
 * 2026-12-13). Higher is better, counting "reduced" as negative, so 3%
 * reduced Attack Speed beats 5% reduced. Only stats both items have are
 * compared; defences and DPS at the quality the trade site compares them at.
 * Changes the item in place.
 */
export function compareWithYours(item: ListedItem, draft: SearchDraft): ListedItem {
  // The checked item's own lines, by stat (its pseudo totals aren't lines),
  // valued as the trade site values them.
  const yours = new Map<string, { value: number; text: string[]; flip: Flip }>();
  for (const stat of draft.stats) {
    if (stat.source === 'pseudo' || stat.itemValue === undefined || stat.seed) continue;
    // A listing may carry the stat under any of the ids the site words alike.
    const keys = [stat.id, ...(stat.anyOf ?? [])].map((id) => statKey(id, stat.source));
    const entry = keys.map((k) => yours.get(k)).find((e) => e !== undefined) ?? {
      value: 0,
      text: [],
      flip: flipFor(stat.label, stat.itemValue),
    };
    entry.value += stat.itemValue;
    entry.text.push(stat.label);
    for (const key of keys) yours.set(key, entry);
  }

  // The listing's lines, added up the same way.
  const listed = new Map<string, number>();
  for (const mod of item.mods) {
    const mine = mod.stat ? yours.get(statKey(mod.stat, mod.kind)) : undefined;
    if (!mine) continue;
    const key = statKey(mod.stat!, mod.kind);
    listed.set(key, (listed.get(key) ?? 0) + lineValue(mod.text, mine.flip));
  }
  for (const mod of item.mods) {
    if (!mod.stat) continue;
    const key = statKey(mod.stat, mod.kind);
    const mine = yours.get(key);
    if (mine) mod.vs = versus(listed.get(key)!, mine.value, mine.text.join(', '));
  }

  // Defences at 20% quality (corrupted items keep theirs), as the filters
  // compare them; a waystone's totals as shown.
  const quality = qualityOf(item);
  const locked = item.flags.some((f) => /^(Corrupted|Mirrored|Sanctified)$/.test(f.text));
  const target = locked ? quality : Math.max(20, quality);
  for (const prop of item.properties) {
    const mine = (draft.properties ?? []).find((p) => COMPARED_PROPERTIES[p.id]?.test(prop.label));
    const shown = prop.values[0] ? extractNumbers(prop.values[0].text)[0] : undefined;
    if (!mine || shown === undefined) continue;
    const value = mine.atQuality !== undefined ? Math.round((shown * (100 + target)) / (100 + quality)) : shown;
    prop.vs = versus(value, mine.itemValue, `${round(mine.itemValue)}${mine.atQuality !== undefined ? ` at ${mine.atQuality}% quality` : ''}`);
  }

  // The trade site's DPS figures are already at 20% quality.
  if (item.dps) {
    const mine = (id: string) => (draft.properties ?? []).find((p) => p.id === id);
    const vs: NonNullable<NonNullable<ListedItem['dps']>['vs']> = {};
    const pairs: ['dps' | 'pdps' | 'edps', number | undefined][] = [
      ['dps', item.dps.total],
      ['pdps', item.dps.physical],
      ['edps', item.dps.elemental],
    ];
    for (const [id, value] of pairs) {
      const p = mine(id);
      if (p && value !== undefined) vs[id] = versus(value, p.itemValue, round(p.itemValue));
    }
    if (Object.keys(vs).length) item.dps.vs = vs;
  }
  return item;
}

const COMPARED_PROPERTIES: Record<string, RegExp> = {
  ar: /^armour$/i,
  ev: /^evasion rating$/i,
  es: /^energy shield$/i,
  map_iir: /^item rarity$/i,
  map_packsize: /^pack size$/i,
  map_rare_monsters: /^monster rarity$/i,
  map_magic_monsters: /^monster effectiveness$/i,
  map_bonus: /^waystone drop chance$/i,
  map_revives: /^revives available$/i,
};

/** Kinds that share a stat: an explicit line compares with a fractured or crafted one, not an implicit. */
const AFFIX_KINDS = new Set(['explicit', 'fractured', 'desecrated', 'crafted', 'sanctified']);

function statKey(id: string, kind: ListedModKind | string): string {
  const [, ...rest] = id.split('.');
  return `${AFFIX_KINDS.has(kind) ? 'affix' : kind}.${rest.join('.')}`;
}

/**
 * Which wording the trade site counts as negative for a stat. Most stats are
 * "increased" ones, where 5% reduced is -5; a few are "reduced" ones (8%
 * reduced Mana Cost is 8), told apart by the sign of the item's own value.
 */
type Flip = 'reduced' | 'increased';
const REDUCED = /\b(reduced|less)\b/i;
const INCREASED = /\b(increased|more)\b/i;

function flipFor(label: string, itemValue: number): Flip {
  return REDUCED.test(label) && itemValue > 0 ? 'increased' : 'reduced';
}

/** A line's number: the average of "Adds # to #", negative for the stat's opposite wording. */
function lineValue(text: string, flip: Flip): number {
  const numbers = extractNumbers(text).map(Math.abs);
  const value = numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : 0;
  return (flip === 'reduced' ? REDUCED : INCREASED).test(text) ? -value : value;
}

function versus(listed: number, mine: number, yours: string): Versus {
  const diff = listed - mine;
  const dir = Math.abs(diff) < 0.005 ? 'same' : diff > 0 ? 'up' : 'down';
  return { dir, yours };
}

function qualityOf(item: ListedItem): number {
  const prop = item.properties.find((p) => /^quality/i.test(p.label));
  return prop?.values[0] ? Math.abs(extractNumbers(prop.values[0].text)[0] ?? 0) : 0;
}

function round(n: number): string {
  return String(Math.round(n * 100) / 100);
}
