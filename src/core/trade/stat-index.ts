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

const NEGATION_SWAPS: [RegExp, string][] = [
  [/\breduced\b/, 'increased'],
  [/\bincreased\b/, 'reduced'],
  [/\bless\b/, 'more'],
  [/\bmore\b/, 'less'],
];

/**
 * Maps item mod lines onto trade stat ids using the trade site's own stat
 * list (GET /api/trade2/data/stats).
 */
export class StatIndex {
  /** "explicit|+# to maximum life" -> entry */
  private readonly byTemplate = new Map<string, { id: string; text: string }>();
  /** The same keyed by letters and # only, for lines with stray characters. */
  private readonly byLetters = new Map<string, { id: string; text: string }>();
  /** Keyed by letters with counts and plurals evened out (see countKey). */
  private readonly byCount = new Map<string, { id: string; text: string }>();

  constructor(groups: TradeStatGroup[]) {
    for (const group of groups) {
      for (const entry of group.entries) {
        // Entries sometimes have line breaks for multi-line stats.
        // Key by group id: entry types don't always match it (the "rune" group's
        // entries say "augment"), but the group id matches the stat id prefix.
        const key = `${group.id}|${toTemplate(entry.text.replace(/\n/g, ' '))}`;
        if (!this.byTemplate.has(key)) this.byTemplate.set(key, { id: entry.id, text: entry.text });
        const loose = `${group.id}|${letters(toTemplate(entry.text.replace(/\n/g, ' ')))}`;
        if (!this.byLetters.has(loose)) this.byLetters.set(loose, { id: entry.id, text: entry.text });
        const counted = `${group.id}|${countKey(toTemplate(entry.text.replace(/\n/g, ' ')))}`;
        if (!this.byCount.has(counted)) this.byCount.set(counted, { id: entry.id, text: entry.text });
      }
    }
  }

  get size(): number {
    return this.byTemplate.size;
  }

  /**
   * Finds a stat of a given type by any of several wordings, e.g. a pseudo
   * stat ("+#% total Elemental Resistance"). Returns the first that exists.
   */
  find(type: string, texts: string[]): { id: string; text: string } | undefined {
    for (const text of texts) {
      const hit = this.lookup(type, toTemplate(text));
      if (hit) return hit;
    }
    return undefined;
  }

  /**
   * The trade stat for a mod line. With `local`, a "(Local)" stat of the same
   * words wins: "+126 to Accuracy Rating" on a weapon is the weapon's own
   * accuracy, which the site keeps apart from the global stat (see
   * pricing/local-stats.ts for which lines are local). With `sanctum`, the
   * line is a relic's and the site's Sanctum stats come first.
   */
  match(mod: ItemMod, options: { local?: boolean; sanctum?: boolean } = {}): StatMatch | undefined {
    if (options.sanctum && mod.source === 'explicit') {
      const relic = this.matchIn('sanctum', mod, false);
      if (relic) return relic;
    }
    return this.matchIn(mod.source, mod, !!options.local);
  }

  private matchIn(group: string, mod: ItemMod, local: boolean): StatMatch | undefined {
    const template = toTemplate(mod.text);
    const value = average(mod.values);

    const tries: { template: string; negated: boolean }[] = [{ template, negated: false }];
    // "-10% to Fire Resistance" is listed as "+#% to Fire Resistance".
    if (template.startsWith('-#')) tries.push({ template: '+' + template.slice(1), negated: false });
    // Some stats are listed without the sign: "# to Accuracy Rating (Local)".
    if (template.startsWith('+#')) tries.push({ template: template.slice(1), negated: false });
    // "8% reduced Mana Cost" may only exist as "#% increased Mana Cost".
    for (const [pattern, replacement] of NEGATION_SWAPS) {
      if (pattern.test(template)) tries.push({ template: template.replace(pattern, replacement), negated: true });
    }

    for (const suffix of local ? [' (local)', ''] : ['']) {
      for (const t of tries) {
        const hit = this.lookup(group, t.template + suffix);
        if (!hit) continue;
        const v = t.negated && value !== undefined ? -value : value;
        return { id: hit.id, tradeText: hit.text, value: v, negated: t.negated };
      }
    }

    // The same words, ignoring spacing, punctuation and anything that isn't
    // a letter (an icon the game left in the copied text).
    const loose = this.byLetters.get(`${group}|${letters(template)}`);
    if (loose) return { id: loose.id, tradeText: loose.text, value, negated: false };

    // The same words counted another way: the site lists one wording of a
    // stat and the game writes the one that fits the number (2026-12-15:
    // "Bow Attacks fire an additional Arrow" is the site's "Bow Attacks fire
    // # additional Arrows", "-0.3 seconds to base Energy Shield Recharge
    // delay" its "-# second to ...").
    const counted = this.byCount.get(`${group}|${countKey(template)}`);
    if (counted) {
      const one = value === undefined && /\ban additional\b/.test(template) ? 1 : value;
      return { id: counted.id, tradeText: counted.text, value: one, negated: false };
    }

    // At 100% the game leaves the chance out: "Intimidate enemies in your
    // Presence on kill" is the site's "#% chance to Intimidate enemies in
    // your Presence on kill" (2026-12-15, a Prospero's Coin suffix).
    if (mod.values.length === 0) {
      const certain = this.byCount.get(`${group}|${countKey(`#% chance to ${template}`)}`);
      if (certain) return { id: certain.id, tradeText: certain.text, value: 100, negated: false };
    }
    return undefined;
  }

  private lookup(source: string, template: string) {
    return this.byTemplate.get(`${source}|${template}`);
  }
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
