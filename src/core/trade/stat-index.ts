import type { ItemMod } from '../item/types';
import type { TradeStatGroup } from './types';

export interface StatMatch {
  /** Trade stat id, e.g. "explicit.stat_3299347043". */
  id: string;
  /** The trade site's text for the stat, e.g. "+# to maximum Life". */
  tradeText: string;
  /** The single number the trade site filters on (ranges are averaged). */
  value?: number;
  /** True when the item line was "reduced"/"less" and was matched as negative. */
  negated: boolean;
  /**
   * The site's other stats worded the same way, in the same group. It gives
   * some lines several ids, one for each kind of mod that rolls them
   * (2026-12-19: "#% more Spell Fire Damage" is stat_1727490735 on a wand and
   * stat_2819922232 on a staff, so The Searing Touch searched as the wand's
   * found nothing), and the words don't say which one an item has. An item
   * carries only one of them, so the search asks for any of them.
   */
  alternatives?: string[];
}

/**
 * Strips what the game may put around a mod's words: keyword markup like
 * "[Resistances|Cold Resistance]" (the trade site's own text has it) and
 * inline icons, such as the logbook picture in "Quantity of [icon] Expedition
 * Logbooks", which can come through as a symbol or object character.
 */
export function cleanModText(text: string): string {
  return text
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2')
    .replace(/\[([^\]]*)\]/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[^\p{L}\p{N}\p{P}\p{Zs}\p{Sm}\s]/gu, ' ');
}

/** Replaces every number with "#" so "+82 to maximum Life" -> "+# to maximum Life". */
export function toTemplate(text: string): string {
  return cleanModText(text)
    .replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/\d+(?:\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Words the game turns around for a negative value, and the word the site
 * lists the stat by: "8% reduced Mana Cost" is "#% increased Mana Cost" at
 * -8. Checked against the 1.0 stat list (2026-12-19): "Leech Life 25%
 * slower", "Lose 10 Life per enemy killed", "Lose 2% of maximum Life on
 * Kill" and "Require 4 fewer enemies to be Surrounded" are only listed as
 * faster, Gain, Recover and additional.
 */
const NEGATION_SWAPS: [RegExp, string][] = [
  [/\breduced\b/, 'increased'],
  [/\bincreased\b/, 'reduced'],
  [/\bless\b/, 'more'],
  [/\bmore\b/, 'less'],
  [/\bslower\b/, 'faster'],
  [/\bfaster\b/, 'slower'],
  [/\bfewer\b/, 'additional'],
  [/^lose\b/, 'gain'],
  [/^lose\b/, 'recover'],
];

/**
 * Lines the site words differently from the game, item wording -> the
 * site's (2026-12-19, against /api/trade2/data/stats).
 */
const WORDINGS: Record<string, string> = {
  // Desecrated helmet, body armour and weapon suffixes, and The Watcher's
  // veiled mod: the site adds "of Skills".
  '#% increased spirit reservation efficiency': '#% increased spirit reservation efficiency of skills',
  '#% reduced spirit reservation efficiency': '#% reduced spirit reservation efficiency of skills',
  // A unique and a Vaal-mutated unique line.
  '+#% to amount of damage prevented by deflection': 'prevent #% of damage from deflected hits',
};

/**
 * Local stats the trade site words exactly like the global one, told apart
 * only by id: template -> the local stat's hash. 2026-12-18: a Nebuloch's
 * "40% increased Critical Hit Chance" searched as the global stat
 * (stat_587431675) found nothing; on weapons the site files it under
 * stat_2375316951.
 */
const LOCAL_TWINS: Record<string, string> = {
  '#% increased critical hit chance': 'stat_2375316951',
};

/** "Recover #% of maximum Mana on Kill (Jewel)" -> its tag, "jewel". */
const TAG = / \(([^)]+)\)$/;

/**
 * A stat id with fractured and desecrated mods filed under the plain
 * explicit stat. To a price check they are the same mod, and the site agrees:
 * its explicit filter also finds a stat on fractured and desecrated lines and
 * adds them up, while its fractured and desecrated filters find only their
 * own kind (2026-12-24: an amulet searched by both had 0 listings, by the
 * explicit stats 3). Every fractured and desecrated stat on the site's list
 * has an explicit one with the same hash (checked the same day).
 */
export function explicitId(id: string): string {
  return id.replace(/^(?:fractured|desecrated)\./, 'explicit.');
}

interface Entry {
  id: string;
  text: string;
}

/**
 * Maps item mod lines onto trade stat ids using the trade site's own stat
 * list (GET /api/trade2/data/stats).
 */
export class StatIndex {
  /** "explicit|+# to maximum life" -> every entry worded that way, in the site's order. */
  private readonly byTemplate = new Map<string, Entry[]>();
  /** The same keyed by letters and # only, for lines with stray characters. */
  private readonly byLetters = new Map<string, Entry[]>();
  /** Keyed by letters with counts and plurals evened out (see countKey). */
  private readonly byCount = new Map<string, Entry[]>();
  /** "explicit.stat_2375316951" -> entry, for LOCAL_TWINS. */
  private readonly byId = new Map<string, Entry>();

  constructor(groups: TradeStatGroup[]) {
    // Tagged variants go after every plain wording, so a plain stat comes first.
    const tagged: [string, string, Entry][] = [];
    for (const group of groups) {
      for (const entry of group.entries) {
        const e = { id: entry.id, text: entry.text };
        this.byId.set(entry.id, e);
        // Entries sometimes have line breaks for multi-line stats.
        const template = toTemplate(entry.text.replace(/\n/g, ' '));
        // A local twin is only found through LOCAL_TWINS, so its words always
        // lead to the global stat, whichever the site lists first.
        if (LOCAL_TWINS[template] && entry.id === `${group.id}.${LOCAL_TWINS[template]}`) continue;
        // Key by group id: entry types don't always match it (the "rune" group's
        // entries say "augment"), but the group id matches the stat id prefix.
        this.add(group.id, template, e);
        // "Recover #% of maximum Mana on Kill (Jewel)", "# Charm Slot (Global)",
        // "#% increased Duration (Charm)": the game copies the line without the
        // tag. "(Local)" stats are only found by a line that is local (match).
        const tag = TAG.exec(template);
        if (tag && tag[1] !== 'local') tagged.push([group.id, template.slice(0, tag.index), e]);
      }
    }
    for (const [group, template, e] of tagged) this.add(group, template, e);
  }

  private add(group: string, template: string, entry: Entry): void {
    push(this.byTemplate, `${group}|${template}`, entry);
    push(this.byLetters, `${group}|${letters(template)}`, entry);
    push(this.byCount, `${group}|${countKey(template)}`, entry);
  }

  get size(): number {
    return this.byTemplate.size;
  }

  /** A stat id's wording on the trade site ("+# to maximum Life"), for showing a search's filters. */
  text(id: string): string | undefined {
    return this.byId.get(id)?.text;
  }

  /** Every entry that shares a stat's hash and differs by its option ("explicit.stat_3418580811|21", "...|22"), in the site's order. */
  options(id: string): { id: string; text: string }[] {
    const hash = id.split('|', 1)[0]!;
    return id.includes('|') ? [...this.byId.values()].filter((e) => e.id.startsWith(`${hash}|`)) : [];
  }

  /**
   * Finds a stat of a given type by any of several wordings, e.g. a pseudo
   * stat ("+#% total Elemental Resistance"). Returns the first that exists.
   */
  find(type: string, texts: string[]): { id: string; text: string } | undefined {
    for (const text of texts) {
      const hit = this.lookup(type, toTemplate(text))?.[0];
      if (hit) return hit;
    }
    return undefined;
  }

  /**
   * The trade stat for a mod line. With `local`, a "(Local)" stat of the same
   * words wins: "+126 to Accuracy Rating" on a weapon is the weapon's own
   * accuracy, which the site keeps apart from the global stat (see
   * pricing/local-stats.ts for which lines are local). Where the site gives
   * the local stat no "(Local)" tag, LOCAL_TWINS names it by id. With
   * `sanctum`, the line is a relic's and the site's Sanctum stats come first.
   * With `exact`, only the site's own wording counts (no loose matches): for
   * joining lines into a stat the site words over several.
   */
  match(mod: ItemMod, options: { local?: boolean; sanctum?: boolean; exact?: boolean } = {}): StatMatch | undefined {
    if (options.sanctum && mod.source === 'explicit') {
      const relic = this.matchIn('sanctum', mod, false, !!options.exact);
      if (relic) return relic;
    }
    return this.matchIn(mod.source, mod, !!options.local, !!options.exact);
  }

  private matchIn(group: string, mod: ItemMod, local: boolean, exact: boolean): StatMatch | undefined {
    const template = toTemplate(mod.text);

    const tries: { template: string; negated: boolean }[] = [{ template, negated: false }];
    // "-10% to Fire Resistance" is listed as "+#% to Fire Resistance".
    if (template.startsWith('-#')) tries.push({ template: '+' + template.slice(1), negated: false });
    // Some stats are listed without the sign: "# to Accuracy Rating (Local)".
    if (template.startsWith('+#')) tries.push({ template: template.slice(1), negated: false });
    // "8% reduced Mana Cost" may only exist as "#% increased Mana Cost". A
    // stat of several lines can turn every one ("Take 40% less Damage from
    // Hits", "Take 40% less Damage over time": the site's "more" twice).
    for (const [pattern, replacement] of NEGATION_SWAPS) {
      if (!pattern.test(template)) continue;
      tries.push({ template: template.replace(pattern, replacement), negated: true });
      const all = template.replace(new RegExp(pattern.source, 'g'), replacement);
      if (all !== tries[tries.length - 1]!.template) tries.push({ template: all, negated: true });
    }
    for (const t of [...tries]) {
      const site = WORDINGS[t.template];
      if (site) tries.push({ template: site, negated: t.negated });
    }

    // A stat the site only has as "(Local)" is the item's own whatever its
    // class: "Culling Strike (Local)" on an axe's implicit (2026-12-19).
    for (const suffix of local ? [' (local)', ''] : ['', ' (local)']) {
      for (const t of tries) {
        const twin = suffix ? this.localTwin(group, t.template) : undefined;
        const hits = this.lookup(group, t.template + suffix) ?? (twin ? [twin] : undefined);
        if (hits) return pick(hits, mod, t.negated);
      }
    }
    if (exact) return undefined;

    // The same words, ignoring spacing, punctuation and anything that isn't
    // a letter (an icon the game left in the copied text).
    const loose = this.byLetters.get(`${group}|${letters(template)}`);
    if (loose) return pick(loose, mod, false);

    // The same words counted another way: the site lists one wording of a
    // stat and the game writes the one that fits the number (2026-12-15:
    // "Bow Attacks fire an additional Arrow" is the site's "Bow Attacks fire
    // # additional Arrows", "-0.3 seconds to base Energy Shield Recharge
    // delay" its "-# second to ...").
    const counted = this.byCount.get(`${group}|${countKey(template)}`);
    if (counted) {
      const hit = pick(counted, mod, false);
      if (hit.value === undefined && /\ban additional\b/.test(template)) hit.value = 1;
      return hit;
    }

    // At 100% the game leaves the chance out: "Intimidate enemies in your
    // Presence on kill" is the site's "#% chance to Intimidate enemies in
    // your Presence on kill" (2026-12-15, a Prospero's Coin suffix), "Always
    // Poison on Hit with this weapon" its "#% chance to Poison on Hit with
    // this weapon", and "Skill Mana Costs Converted to Life Costs" its "#% of
    // Skill Mana Costs Converted to Life Costs" (2026-12-19).
    if (mod.values.length === 0) {
      const certain = [`#% chance to ${template}`, `#% of ${template}`];
      if (template.startsWith('always ')) certain.push(`#% chance to ${template.slice('always '.length)}`);
      for (const text of certain) {
        const hits = this.byCount.get(`${group}|${countKey(text)}`);
        if (hits) return { ...pick(hits, mod, false), value: 100 };
      }
    }
    return undefined;
  }

  private lookup(source: string, template: string): Entry[] | undefined {
    return this.byTemplate.get(`${source}|${template}`);
  }

  private localTwin(group: string, template: string): Entry | undefined {
    const hash = LOCAL_TWINS[template];
    return hash ? this.byId.get(`${group}.${hash}`) : undefined;
  }
}

/**
 * The match among stats worded alike. Some differ only in a number the site
 * writes out ("#% increased Attack Speed per 10 Dexterity", "... per 20
 * Dexterity", "... per 25 Dexterity"): the one with the item's numbers wins.
 * Any left are the same stat under several ids (see StatMatch.alternatives).
 */
function pick(hits: Entry[], mod: ItemMod, negated: boolean): StatMatch {
  const fitting = hits.filter((e) => numberSlots(e.text, mod).fits);
  const pool = fitting.length ? fitting : hits;
  const first = pool[0]!;
  // Only the numbers in the site's # places are the stat's value: "1% ... per
  // 20 Dexterity" is 1, not the average of 1 and 20.
  const value = average(numberSlots(first.text, mod).values);
  const match: StatMatch = {
    id: first.id,
    tradeText: first.text,
    value: negated && value !== undefined ? -value : value,
    negated,
  };
  // Only stats worded exactly alike are one stat under several ids: a loose
  // match can also meet a stat that differs by a sign. And an option stat
  // ("explicit.stat_3831171903|4", a keystone) is never searched with a
  // plain one of the same words.
  const words = plainWords(first.text);
  const option = first.id.includes('|');
  const alternatives = pool
    .slice(1)
    .filter((e) => e.id.includes('|') === option && plainWords(e.text) === words)
    .map((e) => e.id);
  if (alternatives.length) match.alternatives = alternatives;
  return match;
}

/** A stat's template without a tag: "Recover #% of maximum Mana on Kill (Jewel)" and the plain stat meet. */
function plainWords(text: string): string {
  const template = toTemplate(text.replace(/\n/g, ' '));
  const tag = TAG.exec(template);
  return tag && tag[1] !== 'local' ? template.slice(0, tag.index) : template;
}

/**
 * The item's values in the places the site writes "#", and whether the
 * numbers the site writes out ("per 20 Dexterity") are the item's. When the
 * two don't line up number for number, every value counts.
 */
function numberSlots(siteText: string, mod: ItemMod): { fits: boolean; values: number[] } {
  const slots = cleanModText(siteText).replace(/(\d),(\d{3})/g, '$1$2').match(/#|\d+(?:\.\d+)?/g) ?? [];
  if (slots.length !== mod.values.length) return { fits: true, values: mod.values };
  let fits = true;
  const values: number[] = [];
  slots.forEach((slot, i) => {
    const value = mod.values[i]!;
    if (slot === '#') values.push(value);
    else if (Number(slot) !== Math.abs(value)) fits = false;
  });
  return { fits, values };
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (!list) map.set(key, [value]);
  else if (!list.includes(value)) list.push(value);
}

/** "#% increased quantity of expedition logbooks" -> "#increasedquantityofexpeditionlogbooks" */
function letters(template: string): string {
  return template.replace(/[^a-z#]/g, '');
}

/**
 * letters() with counts evened out, for stats the site words one way and the
 * game another: "an additional" reads as "# additional", and every word loses
 * a plural "s" ("+2 Charm Slots" and "Has # Charm Slot" meet as "#charmslot").
 * Both sides go through it, so a word cut short ("chaos" -> "chao") still meets
 * itself.
 */
function countKey(template: string): string {
  return letters(template.replace(/\ban additional\b/g, '# additional').replace(/\b([a-z]{3,})s\b/g, '$1'));
}

function average(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sum = values.reduce((a, b) => a + b, 0);
  return Math.round((sum / values.length) * 100) / 100;
}
