import { RARITIES } from './custom-rules';
import {
  blocks,
  findLine,
  hasContinue,
  insertCondition,
  parseFilter,
  serializeFilter,
  type BlockLine,
  type FilterBlock,
  type FilterDocument,
  type FilterNode,
} from './document';
import { BORDER_TAG, isBorderBlock, stripRules } from './generated';
import { rarityMatch, type ItemRarity } from './item-rules';
import { applyStyle, hexToRgba, type Rgba } from './style';

/**
 * Rarity borders: a rule's drops get a border in the colour of their rarity
 * (a magic Warmonger Bow a blue one, a rare one a yellow one). A rule ticked
 * for it carries one comment line, so the choice travels with the filter and
 * stays with the rule:
 *
 *   # @border rarity
 *
 * A rule has one border for everything it catches, so saving writes a
 * "[BORDER]" copy of the rule above it for each rarity it lets through, with
 * that rarity's border. Like [SAY] and [SOUND] rules, the copies come off
 * again when the filter is opened (generated.ts). A filter can only set a
 * border's colour: the game has no line for its width.
 */

/** The colours the game writes item names in. */
export const RARITY_COLORS: Record<ItemRarity, string> = { Normal: '#c8c8c8', Magic: '#8888ff', Rare: '#ffff77', Unique: '#af6025' };

const FLAG = '# @border rarity';
const isFlag = (l: BlockLine) => !l.keyword && l.raw?.trim() === FLAG;

export const hasRarityBorder = (block: FilterBlock): boolean => block.lines.some(isFlag);

/** The rarities a rule lets through. */
export function ruleRarities(block: FilterBlock): ItemRarity[] {
  const lines = block.lines.filter((l) => l.keyword === 'Rarity');
  return RARITIES.filter((r) => lines.every((l) => rarityMatch(l, r)));
}

/** Whether a rule can be ticked: one about gear (it says which rarities), that decides the look by itself. */
export const takesRarityBorder = (block: FilterBlock): boolean => !!findLine(block, 'Rarity') && !hasContinue(block);

export function setRarityBorder(block: FilterBlock, on: boolean): void {
  if (on === hasRarityBorder(block)) return;
  if (!on) {
    block.lines = block.lines.filter((l) => !isFlag(l));
    return;
  }
  const indent = block.lines.find((l) => l.keyword)?.indent ?? '\t';
  block.lines.push({ keyword: '', values: [], quoted: [], indent: '', raw: indent + FLAG });
}

/** The borders a rule's drops get, one per rarity it lets through; none when it isn't ticked. */
export function rarityBorders(block: FilterBlock): Rgba[] {
  if (!hasRarityBorder(block) || !takesRarityBorder(block)) return [];
  return ruleRarities(block).map((r) => hexToRgba(RARITY_COLORS[r]));
}

// ---------------------------------------------------------------------------
// Tiered gear: unidentified items the game marks "Tier 2" to "Tier 5"

export interface GearTier {
  tier: number;
  /** Its rules, in filter order (hidden and switched-off ones too, for when the loot level shows them). */
  rules: FilterBlock[];
}

/** The filter's rules for tiered gear by the lowest tier each asks for, best first. */
export function gearTiers(doc: FilterDocument): GearTier[] {
  const out = new Map<number, FilterBlock[]>();
  for (const block of blocks(doc)) {
    const line = findLine(block, 'UnidentifiedItemTier');
    if (!line || !takesRarityBorder(block) || !['>=', '==', '=', undefined].includes(line.operator)) continue;
    const tier = Number(line.values[0]);
    if (tier > 1) out.set(tier, [...(out.get(tier) ?? []), block]);
  }
  return [...out].map(([tier, rules]) => ({ tier, rules })).sort((a, b) => b.tier - a.tier);
}

// ---------------------------------------------------------------------------
// Writing the [BORDER] rules

function borderRule(source: FilterBlock, rarity: ItemRarity, id: number): FilterBlock {
  const own: BlockLine = { keyword: 'Rarity', values: [rarity], quoted: [false], indent: source.lines.find((l) => l.keyword)?.indent ?? '\t' };
  const lines = source.lines.filter((l) => l.keyword).map((l) => ({ ...l, values: [...l.values], quoted: [...l.quoted] }));
  const at = lines.findIndex((l) => l.keyword === 'Rarity');
  const block: FilterBlock = {
    ...source,
    id,
    // The rule's own tags stay in the header: spoken names are switched off by tier.
    headerComment: ` ${BORDER_TAG} ${rarity}${source.headerComment ?? ''}`,
    rawHeader: undefined,
    lines: lines.filter((l) => l.keyword !== 'Rarity'),
  };
  if (at < 0) insertCondition(block, own);
  else block.lines.splice(at, 0, own);
  applyStyle(block, { borderColor: hexToRgba(RARITY_COLORS[rarity]) });
  return block;
}

/** The filter text as it is saved: fresh [BORDER] rules above every ticked rule that shows. */
export function withRarityBorders(text: string): string {
  if (!text.includes(FLAG) && !text.includes(BORDER_TAG)) return text;
  const doc = parseFilter(text);
  stripRules(doc, isBorderBlock);
  const out: FilterNode[] = [];
  let id = -1;
  for (const node of doc.nodes) {
    if (node.kind === 'block' && node.enabled && node.visibility !== 'Hide' && hasRarityBorder(node) && takesRarityBorder(node)) {
      for (const rarity of ruleRarities(node)) out.push(borderRule(node, rarity, id--), { kind: 'raw', lines: [''] });
    }
    out.push(node);
  }
  doc.nodes = out;
  return serializeFilter(doc);
}
