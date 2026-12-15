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
   * pricing/local-stats.ts for which lines are local).
   */
  match(mod: ItemMod, options: { local?: boolean } = {}): StatMatch | undefined {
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

    for (const suffix of options.local ? [' (local)', ''] : ['']) {
      for (const t of tries) {
        const hit = this.lookup(mod.source, t.template + suffix);
        if (!hit) continue;
        const v = t.negated && value !== undefined ? -value : value;
        return { id: hit.id, tradeText: hit.text, value: v, negated: t.negated };
      }
    }

    // Last: the same words, ignoring spacing, punctuation and anything that
    // isn't a letter (an icon the game left in the copied text).
    const loose = this.byLetters.get(`${mod.source}|${letters(template)}`);
    if (loose) return { id: loose.id, tradeText: loose.text, value, negated: false };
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

function average(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sum = values.reduce((a, b) => a + b, 0);
  return Math.round((sum / values.length) * 100) / 100;
}
