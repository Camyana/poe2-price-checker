import { blocks, hasContinue, type FilterBlock, type FilterDocument } from './document';
import { isCustomRule, RARITIES } from './custom-rules';
import { mainValueList, valueLists } from './currency-tiers';
import { gemRuleAt, GEM_SHOWN_AT } from './gem-levels';
import { levelledGem } from './gem-names';
import { rarityMatch } from './item-rules';
import { placeDrop } from './loot-preview';
import { isOverride, leaveUniquesOut, overrideFor, removeOverride, setOverride, takesUniquesAlong } from './overrides';
import { PARENT_TIERS, parentTierOf, type ParentTier } from './parent-tiers';
import { applyStyle, hexToRgba, readStyle, type FilterStyle } from './style';
import { blocksListing, categoryKey, classItem, isLevelingOnly, placeItem } from './tiers';
import { uniqueBaseClass, uniqueDrop, UNIQUE_AREA_LEVEL } from './unique-search';

/**
 * The tier picker of the designer's Items page. Whatever list the filter has
 * an item in, and however that list is cut up (NeverSink's "Tier 1", "Mixed:
 * one is Tier 2", "Early league"…), the player picks from the same few: S to
 * E, Hide, or Default. A pick is an override at the top of the filter
 * (overrides.ts); the filter's own rules are never touched, so Default is
 * always there to go back to.
 */

/** What a tier is picked for: an item by name, or every unique on a base (a filter can't tell those apart). */
export interface TierTarget {
  name: string;
  unique?: boolean;
}

export type TierPick = ParentTier | 'hide' | 'default';
export const TIER_PICKS: readonly TierPick[] = [...PARENT_TIERS, 'hide', 'default'];

/** How the filter itself drops an item, the player's own pick left out. */
export interface DefaultTier {
  /** The rule that decides it; undefined when none names it. */
  block?: FilterBlock;
  style: FilterStyle;
  shown: boolean;
  /** Its letter, for a rule that has one (Tier 1 uniques are S). */
  letter?: ParentTier;
}

export interface ItemTiers {
  /** What the item is on now; undefined for a look an older version copied from a rule without a letter. */
  current?: TierPick;
  /** The player's pick, as the rule that makes it. */
  override?: FilterBlock;
  default: DefaultTier;
  /** The rule each letter takes its look from, for this kind of item. */
  looks: Record<ParentTier, FilterBlock>;
}

const withoutOverrides = (doc: FilterDocument): FilterDocument => ({ ...doc, nodes: doc.nodes.filter((n) => n.kind !== 'block' || !isOverride(n)) });

/** Whether a rule catches nothing but uniques. */
function onlyUniques(block: FilterBlock): boolean {
  const lines = block.lines.filter((l) => l.keyword === 'Rarity');
  return lines.length > 0 && RARITIES.every((r) => lines.every((l) => rarityMatch(l, r)) === (r === 'Unique'));
}

/** Whether uniques come on this base, so an ordinary drop of it needs telling apart from them. */
function hasUniques(doc: FilterDocument, name: string): boolean {
  return !!uniqueBaseClass(name) || blocksListing(doc, name).some((b) => !isOverride(b) && onlyUniques(b));
}

/** How the filter alone drops an item: its default, whatever the player picked for it. */
export function defaultTier(doc: FilterDocument, target: TierTarget): DefaultTier {
  const { name } = target;
  const gem = levelledGem(name);
  const from = (block: FilterBlock | undefined): DefaultTier => ({
    block,
    style: block ? readStyle(block) : {},
    shown: !block || block.visibility !== 'Hide',
    letter: block && parentTierOf(block),
  });
  if (gem) return from(gemRuleAt(doc, gem, GEM_SHOWN_AT));
  if (target.unique) {
    const placed = placeDrop(withoutOverrides(doc), uniqueDrop(name), UNIQUE_AREA_LEVEL);
    return { ...from(placed.block), style: placed.style, shown: placed.shown };
  }
  const skip = (b: FilterBlock) => isOverride(b) || onlyUniques(b);
  const placed = placeItem(doc, name, skip).block;
  // A base only its uniques are named by: how a plain white one drops.
  if (!placed && hasUniques(doc, name)) return from(placeDrop(withoutOverrides(doc), { ...uniqueDrop(name), rarity: 'Normal' }, UNIQUE_AREA_LEVEL).block);
  if (placed && placed.visibility !== 'Hide') return from(placed);
  // Hidden for the letter it is in: the loot level switched that tier off, and the list's Hide rule took over.
  const own = blocksListing(doc, name).find((b) => !skip(b) && !isCustomRule(b) && !isLevelingOnly(b) && parentTierOf(b));
  return own ? { ...from(own), shown: false } : from(placed);
}

/** The rule that decides how an item drops now: the player's pick, else the filter's own. */
export function tierShownBy(doc: FilterDocument, target: TierTarget): FilterBlock | undefined {
  return pickOf(doc, target) ?? defaultTier(doc, target).block;
}

/** The override that decides an item: its own, or for a unique an older one that took its whole base. */
function pickOf(doc: FilterDocument, { name, unique }: TierTarget): FilterBlock | undefined {
  const own = overrideFor(doc, name, unique);
  if (own || !unique) return own;
  const wide = overrideFor(doc, name);
  return wide && takesUniquesAlong(wide) ? wide : undefined;
}

// ---------------------------------------------------------------------------
// What each letter looks like

/** "!uniques_b" is the look "uniques", letter b: NeverSink names a look the same in every list that uses it. */
function styleTag(block: FilterBlock): { family: string; letter: ParentTier } | undefined {
  const m = /!(\w+?)_([a-e])(?:tier)?(?=\s|$)/.exec(block.headerComment ?? '');
  return m && m[1] !== 'custom' ? { family: m[1]!, letter: m[2] as ParentTier } : undefined;
}

type Letters = Map<ParentTier, FilterBlock>;

/** A rule per letter out of `rules`: the one tagged with the letter itself, else the first with its look. */
function lettersOf(rules: FilterBlock[], letterOf = parentTierOf): Letters {
  const out: Letters = new Map();
  for (const block of rules) {
    const letter = letterOf(block);
    if (letter && (!out.has(letter) || (block.tier === letter && out.get(letter)!.tier !== letter))) out.set(letter, block);
  }
  return out;
}

/** The same look a step down: smaller, and quiet. For a kind of item whose list has no tier that low. */
function quieter(block: FilterBlock, steps: number): FilterBlock {
  const copy: FilterBlock = { ...block, lines: block.lines.filter((l) => !/Sound|^PlayEffect$|^MinimapIcon$/.test(l.keyword)).map((l) => ({ ...l })) };
  applyStyle(copy, { fontSize: Math.max(26, (readStyle(block).fontSize ?? 40) - 4 * steps) });
  return copy;
}

/** NeverSink's currency looks (1.0.1a), for a filter that has no letter tiers at all. */
const BUILT_IN: Record<ParentTier | 'hide', FilterStyle> = (() => {
  const look = (fontSize: number, text: string, back: string | undefined, extra: FilterStyle = {}): FilterStyle => ({
    fontSize,
    textColor: hexToRgba(text),
    borderColor: hexToRgba(text),
    ...(back ? { backgroundColor: hexToRgba(back) } : {}),
    ...extra,
  });
  const loud = (id: string, color: string, size: number, iconColor: string, shape: string): FilterStyle => ({
    alertSound: { id, volume: 300 },
    effect: { color, temp: false },
    minimapIcon: { size, color: iconColor, shape },
  });
  return {
    s: look(45, '#ff0000', '#ffffff', loud('6', 'Red', 0, 'Red', 'Star')),
    a: look(45, '#ffffff', '#f5695a', loud('1', 'Red', 0, 'Red', 'Circle')),
    b: look(42, '#000000', '#f5695a', loud('2', 'Yellow', 1, 'Yellow', 'Circle')),
    c: look(42, '#000000', '#f58b57', loud('2', 'White', 1, 'Yellow', 'Circle')),
    d: look(40, '#000000', '#f0b464', loud('2', 'White', 2, 'White', 'Circle')),
    e: look(40, '#f0cf84', undefined, { effect: { color: 'White', temp: true }, minimapIcon: { size: 2, color: 'Grey', shape: 'Circle' } }),
    hide: { fontSize: 18, backgroundColor: hexToRgba('#141400', 0) },
  };
})();

function builtIn(key: ParentTier | 'hide'): FilterBlock {
  const block: FilterBlock = { kind: 'block', id: -1, visibility: key === 'hide' ? 'Hide' : 'Show', enabled: true, lines: [], line: 0 };
  applyStyle(block, BUILT_IN[key]);
  return block;
}

/** The tier lists an item takes its looks from, its own first. `guess` is the list its kind belongs in. */
function listsFor(target: TierTarget, own: DefaultTier, guess: string | undefined): string[] {
  const mine = own.block && categoryKey(own.block);
  const keys = levelledGem(target.name)
    ? ['gems->uncut', 'gems->special'] // NeverSink cuts uncut gems up by level; his gem looks by letter are in "special".
    : target.unique
      ? ['uniques', mine]
      : own.block && classItem(own.block) === target.name
        ? [guess, mine] // A rule for the item's class alone (logbooks) is no list to pick from.
        : [mine, guess];
  return [...new Set(keys)].filter((k): k is string => !!k);
}

/**
 * The look of each letter for this kind of item. A list seldom has all six,
 * so what it lacks comes from, in turn: rules elsewhere with the same family
 * of looks, the list its kind belongs in, the lowest tier it does have made
 * quieter (a D tier unique stays brown), and the filter's currency tiers.
 */
function letterLooks(doc: FilterDocument, target: TierTarget, own: DefaultTier, guess: string | undefined): Record<ParentTier, FilterBlock> {
  const rules = blocks(doc).filter((b) => !isCustomRule(b) && !hasContinue(b) && !isLevelingOnly(b));
  const [first, ...others] = listsFor(target, own, guess).map((key) => rules.filter((b) => categoryKey(b) === key));
  const inList = lettersOf(first ?? []);
  const family = (own.block && styleTag(own.block)?.family) ?? first?.map((b) => styleTag(b)?.family).find(Boolean);
  const alike = family ? lettersOf(rules, (b) => (styleTag(b)?.family === family ? styleTag(b)!.letter : undefined)) : new Map<ParentTier, FilterBlock>();
  const near = [inList, alike, ...others.map((o) => lettersOf(o))];
  const main = mainValueList(valueLists(doc))?.tiers;
  const any = lettersOf(rules);
  const lowest = [...PARENT_TIERS].reverse().find((l) => near.some((m) => m.has(l)));
  const out = {} as Record<ParentTier, FilterBlock>;
  PARENT_TIERS.forEach((letter, i) => {
    const found = near.find((m) => m.has(letter))?.get(letter);
    const below = lowest ? i - PARENT_TIERS.indexOf(lowest) : 0;
    const step = !found && below > 0 && lowest && lowest >= 'c' && lowest !== 's' ? quieter(out[lowest], below) : undefined;
    out[letter] = found ?? step ?? main?.get(letter) ?? any.get(letter) ?? builtIn(letter);
  });
  return out;
}

/** What a hidden item looks like while hidden drops are shown: as the filter hides things of its kind. */
function hiddenLook(doc: FilterDocument, target: TierTarget, own: DefaultTier, guess: string | undefined): FilterBlock {
  const hides = blocks(doc).filter((b) => b.enabled && b.visibility === 'Hide' && b.tier === 'exhide');
  const keys = listsFor(target, own, guess);
  return keys.flatMap((k) => hides.filter((b) => categoryKey(b) === k))[0] ?? mainValueList(valueLists(doc))?.hideFallback ?? builtIn('hide');
}

const styleKey = (block: FilterBlock): string => JSON.stringify(Object.entries(readStyle(block)).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)));

/** Everything the picker shows for an item. `guess` is the tier list its kind belongs in, if known. */
export function itemTiers(doc: FilterDocument, target: TierTarget, guess?: string): ItemTiers {
  const own = defaultTier(doc, target);
  const looks = letterLooks(doc, target, own, guess);
  const override = pickOf(doc, target);
  const current: TierPick | undefined = !override
    ? 'default'
    : override.visibility === 'Hide'
      ? 'hide'
      : (parentTierOf(override) ?? PARENT_TIERS.find((l) => styleKey(looks[l]) === styleKey(override)));
  return { current, override, default: own, looks };
}

/** Puts an item in a tier, hides it, or gives it its default back. */
export function pickTier(doc: FilterDocument, target: TierTarget, pick: TierPick, guess?: string): void {
  const { name, unique } = target;
  if (pick === 'default') {
    removeOverride(doc, name, unique);
    // An older pick for the whole base still has the unique: keep that one to the base.
    const left = unique && pickOf(doc, target);
    if (left) leaveUniquesOut(left);
    return;
  }
  const own = defaultTier(doc, target);
  const rarity = unique ? 'unique' : hasUniques(doc, name) ? 'ordinary' : undefined;
  if (pick === 'hide') setOverride(doc, name, { block: hiddenLook(doc, target, own, guess), hide: true, rarity });
  else setOverride(doc, name, { block: letterLooks(doc, target, own, guess)[pick], hide: false, letter: pick, rarity });
}
