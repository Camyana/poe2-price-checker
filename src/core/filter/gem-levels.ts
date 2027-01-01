import { blocks, hasContinue, type FilterBlock, type FilterDocument } from './document';
import { deleteCustomRule, isCustomRule } from './custom-rules';
import { matches, type SampleDrop } from './loot-preview';
import { isOverride, overrideFor, removeOverride, setOverride } from './overrides';
import { parentTierOf } from './parent-tiers';
import { readStyle } from './style';
import { categoryKey, placeItem, removeBaseType } from './tiers';
import { levelledGem, UNCUT_GEM_BASES, type LevelledGem } from './gem-names';

/**
 * Uncut gems by level. A filter tiers them by gem level (`BaseType "Uncut
 * Skill Gem"` + `GemLevel 18`), never by name, so a look the player picks
 * for one level goes into an override of its own at the top of the filter
 * (overrides.ts), which no rule below can beat:
 *
 *   Hide # $type->overrides $tier->custom4 Uncut Skill Gem (Level 18)
 *   	BaseType "Uncut Skill Gem"
 *   	GemLevel 18
 */

/** The gem as the game hands it to a filter. Its item level is its gem level. */
function asDrop(gem: LevelledGem): SampleDrop {
  return { label: gem.name, baseType: gem.name, itemClass: gem.itemClass, kind: 'gem', props: { GemLevel: gem.level, ItemLevel: gem.level } };
}

/** Area levels the gem can drop in (campaign 1, maps up to 83, a margin for juiced areas). */
export const GEM_AREA_LEVELS = Array.from({ length: 90 }, (_, i) => i + 1);
/** The area level the designer shows a gem's look at: a mid-tier map. */
export const GEM_SHOWN_AT = 75;

const withoutArea = (block: FilterBlock): FilterBlock => ({ ...block, lines: block.lines.filter((l) => l.keyword !== 'AreaLevel') });

/** The filter's own switched-on rules that catch the gem in some area, in file order (Continue rules too; overrides left out). */
export function gemRules(doc: FilterDocument, gem: LevelledGem, skip?: (block: FilterBlock) => boolean): FilterBlock[] {
  const drop = asDrop(gem);
  return blocks(doc).filter(
    (b) => b.enabled && !isOverride(b) && !skip?.(b) && matches(withoutArea(b), drop, 1) && GEM_AREA_LEVELS.some((a) => matches(b, drop, a)),
  );
}

/** The filter's rule that decides how the gem drops at an area level, if any does (overrides left out). */
export function gemRuleAt(doc: FilterDocument, gem: LevelledGem, areaLevel: number, rules = gemRules(doc, gem)): FilterBlock | undefined {
  const drop = asDrop(gem);
  return rules.find((b) => !hasContinue(b) && matches(b, drop, areaLevel));
}

/** The rule the filter itself would show the item by, overrides left out. */
export function filterShownBy(doc: FilterDocument, name: string): FilterBlock | undefined {
  const gem = levelledGem(name);
  return gem ? gemRuleAt(doc, gem, GEM_SHOWN_AT) : placeItem(doc, name, isOverride).block;
}

/**
 * The rule that decides how an item shows: the player's override, else the
 * filter's own rule (for an uncut gem level, the one in a mid-tier map).
 */
export function itemShownBy(doc: FilterDocument, name: string): FilterBlock | undefined {
  return overrideFor(doc, name) ?? filterShownBy(doc, name);
}

/**
 * A rule an older designer made for one gem level in the middle of the
 * filter, with `BaseType == "Uncut Skill Gem"`: that exact name is no gem's
 * full name, so the rule never caught one.
 */
function isOldGemRule(block: FilterBlock): LevelledGem | undefined {
  if (!isCustomRule(block) || isOverride(block)) return undefined;
  const base = block.lines.filter((l) => l.keyword === 'BaseType');
  const level = block.lines.filter((l) => l.keyword === 'GemLevel');
  if (base.length !== 1 || base[0]!.operator !== '==' || base[0]!.values.length !== 1 || !UNCUT_GEM_BASES.includes(base[0]!.values[0]!)) return undefined;
  if (level.length !== 1 || level[0]!.values.length !== 1) return undefined;
  return levelledGem(`${base[0]!.values[0]} (Level ${Number(level[0]!.values[0])})`);
}

export interface GemLook {
  /** The rule whose look this is. */
  block: FilterBlock;
  hide: boolean;
  /** S..E when the look is a letter tier's ("!apex_stier" is S). */
  letter?: string;
  /** Short name: "Level 19", "Progression", "Hide"… */
  label: string;
}

/** A rule's look as text, to tell looks apart. */
const styleKey = (block: FilterBlock): string =>
  Object.entries(readStyle(block))
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join(';');

/** A gem rule's tier tag in a few words: "skill19" is "Level 19", "skillgemprogression18" "Levelling". */
function lookLabel(block: FilterBlock): string {
  const tier = (block.tier ?? '').toLowerCase();
  let m: RegExpExecArray | null;
  if ((m = /^(?:skill|spirit|support)(\d+)$/.exec(tier))) return `Level ${m[1]}`;
  if (/gemprogression|campaign|earlymaps/.test(tier)) return 'Levelling';
  if (/^other/.test(tier)) return 'Low';
  return block.visibility === 'Hide' ? 'Hide' : 'Shown';
}

/**
 * Looks the gem can take: each different look of its tier list's shown rules
 * for its kind of gem (top to bottom), then Hide.
 */
export function gemLooks(doc: FilterDocument, gem: LevelledGem): GemLook[] {
  const drop = asDrop(gem);
  const rules = gemRules(doc, gem).filter((b) => !isCustomRule(b));
  const list = rules.find((b) => !hasContinue(b))?.type ?? 'gems->uncut';
  // Rules of the list that name this kind of gem, at any level: "Uncut Skill Gem" rules for a skill gem.
  const sameKind = (b: FilterBlock) =>
    categoryKey(b) === list && !isCustomRule(b) && b.lines.some((l) => l.keyword === 'BaseType') &&
    matches({ ...b, lines: b.lines.filter((l) => l.keyword === 'BaseType' || l.keyword === 'Class') }, drop, 1);
  const out: GemLook[] = [];
  const seen = new Set<string>();
  let hide: FilterBlock | undefined;
  for (const b of blocks(doc)) {
    if (!b.enabled || hasContinue(b) || !sameKind(b)) continue;
    if (b.visibility === 'Hide') {
      hide ??= b;
      continue;
    }
    const key = styleKey(b);
    if (seen.has(key)) continue;
    seen.add(key);
    const letter = parentTierOf(b)?.toUpperCase();
    out.push({ block: b, hide: false, letter, label: letter ?? lookLabel(b) });
  }
  // No Hide rule of its own in the list: the hidden rule borrows the filter's look at that spot.
  const fallback = hide ?? gemRuleAt(doc, gem, GEM_SHOWN_AT, rules) ?? out[out.length - 1]?.block;
  if (fallback) out.push({ block: fallback, hide: true, label: 'Hide' });
  return out;
}

/** Which of the looks the gem has now (its override's, else the filter's at GEM_SHOWN_AT), if one fits. */
export function currentGemLook(doc: FilterDocument, gem: LevelledGem, looks = gemLooks(doc, gem)): GemLook | undefined {
  const decider = overrideFor(doc, gem.name) ?? gemRuleAt(doc, gem, GEM_SHOWN_AT);
  if (!decider) return undefined;
  if (decider.visibility === 'Hide') return looks.find((l) => l.hide);
  const key = styleKey(decider);
  return looks.find((l) => !l.hide && styleKey(l.block) === key);
}

/**
 * Gives the gem level a look: an override copying `look` (or hiding it).
 * Picking the look the filter already gives it takes the override out
 * again. Returns the override, if the gem has one now.
 */
export function setGemLook(doc: FilterDocument, gem: LevelledGem, look: { block: FilterBlock; hide: boolean }): FilterBlock | undefined {
  const rules = gemRules(doc, gem);
  const natural = gemRuleAt(doc, gem, GEM_SHOWN_AT, rules);
  // Back to the filter's own look: no override needed.
  const same =
    !!natural &&
    (look.hide
      ? GEM_AREA_LEVELS.every((a) => gemRuleAt(doc, gem, a, rules)?.visibility === 'Hide')
      : natural.visibility !== 'Hide' && styleKey(natural) === styleKey(look.block));
  if (same) {
    removeOverride(doc, gem.name);
    return undefined;
  }
  return setOverride(doc, gem.name, { block: look.block, hide: look.hide });
}

export interface GemNameRepair {
  name: string;
  /** Header line of the rule the name was in. */
  line: number;
  /** What the gem got instead: an override hiding it or copying the look, or nothing (the rule was off). */
  became: 'hidden' | 'styled' | 'dropped';
}

const renumber = (doc: FilterDocument) => blocks(doc).forEach((b, i) => (b.id = i));

/**
 * Repairs gem level looks an older designer saved, so the player's choice
 * holds:
 * - a name like "Uncut Skill Gem (Level 18)" in a tier list by name (the
 *   currency list's Hide rule, say), where the list's class kept it from
 *   ever catching the gem. The name leaves the list (a rule left naming
 *   nothing is switched off); where the rule was on, the gem level gets an
 *   override with that rule's look, or hidden for a Hide rule.
 * - a rule for one gem level saying `BaseType == "Uncut Skill Gem"`, which
 *   caught nothing. It becomes an override with the same look.
 */
export function repairGemLevelNames(doc: FilterDocument): GemNameRepair[] {
  const out: GemNameRepair[] = [];
  const looks: { gem: LevelledGem; block: FilterBlock; hide: boolean }[] = [];
  for (const block of blocks(doc)) {
    const gem = isOldGemRule(block);
    if (!gem) continue;
    const hide = block.visibility === 'Hide';
    out.push({ name: gem.name, line: block.line, became: !block.enabled ? 'dropped' : hide ? 'hidden' : 'styled' });
    if (block.enabled) looks.push({ gem, block, hide });
    deleteCustomRule(doc, block);
  }
  for (const block of blocks(doc)) {
    if (isOverride(block)) continue;
    for (const name of block.lines.filter((l) => l.keyword === 'BaseType').flatMap((l) => l.values)) {
      const gem = levelledGem(name);
      if (!gem) continue;
      const named = block.lines.some((l) => l.keyword === 'BaseType' && l.values.length);
      const wasOn = block.enabled;
      const line = block.line;
      removeBaseType(block, name);
      if (!block.lines.some((l) => l.keyword === 'BaseType' && l.values.length)) {
        block.lines = block.lines.filter((l) => l.keyword !== 'BaseType');
        block.enabled = false;
      }
      const hide = block.visibility === 'Hide';
      if (wasOn && named) looks.push({ gem, block, hide });
      out.push({ name, line, became: wasOn && named ? (hide ? 'hidden' : 'styled') : 'dropped' });
    }
  }
  if (!out.length) return [];
  renumber(doc);
  // The first rule naming a gem level won in the file (top to bottom), so it sets the look.
  const done = new Set<string>();
  for (const { gem, block, hide } of looks) {
    if (done.has(gem.name) || overrideFor(doc, gem.name)) continue;
    done.add(gem.name);
    // Hidden: the gem list's own hidden look, else the rule's. Shown: the look that was picked.
    const look = (hide && gemLooks(doc, gem).find((l) => l.hide)) || { block, hide };
    setGemLook(doc, gem, look);
  }
  renumber(doc);
  return out;
}
