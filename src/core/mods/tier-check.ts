import { parseItem, parseModLine, splitSections } from '../item/parser';
import type { ModSource, ParsedItem } from '../item/types';
import { lineRanges, ModDatabase, type ResolvedBase } from './mod-db';
import type {
  AbyssReport,
  AffixType,
  BoneKind,
  LadderStep,
  LordModOption,
  ModEntry,
  ModTierRow,
  RollValue,
  TierReport,
} from './types';

/**
 * Abyss crafting numbers. Community-tested in PoE2 0.3-0.5; PoE2 1.0
 * (11 Dec 2026) may change them. They only drive hints, never tier maths.
 */
export const ABYSS_RULES = {
  /** Gnawed bones only work on items up to this item level. */
  gnawedMaxItemLevel: 64,
  /** Ancient bones only roll modifiers of at least this level. */
  ancientMinModLevel: 40,
};

/** One mod as found on the item: its lines plus what the advanced header said. */
export interface ModBlock {
  lines: string[];
  values: number[][];
  source: ModSource;
  type?: AffixType;
  affix?: string;
  gameTier?: number;
}

const HEADER = /^\{\s*(.*?)\s*\}$/;

/** Reads "{ Desecrated Prefix Modifier "Amanamu's" (Tier: 2) — Life }". */
function parseHeader(inner: string): Pick<ModBlock, 'type' | 'affix' | 'gameTier'> & { kind: string; source?: ModSource } {
  const kindMatch = /^(.*?)\bModifier\b/i.exec(inner);
  const kind = (kindMatch?.[1] ?? inner).trim();
  const type = /\bprefix\b/i.test(kind) ? 'Prefix' : /\bsuffix\b/i.test(kind) ? 'Suffix' : undefined;
  const affix = /"([^"]*)"/.exec(inner)?.[1] || undefined;
  const tier = /\b(?:Tier|Rank):\s*(\d+)/i.exec(inner);
  let source: ModSource | undefined;
  if (/desecrated/i.test(kind)) source = 'desecrated';
  else if (/fractured/i.test(kind)) source = 'fractured';
  else if (/crafted|essence/i.test(kind)) source = 'crafted';
  return { kind, type, affix, gameTier: tier ? Number(tier[1]) : undefined, source };
}

/**
 * Splits the item's explicit mods into blocks. With Ctrl+Alt+C text each
 * "{ ... Modifier ... }" header starts a block; with plain Ctrl+C text every
 * line is its own block and hybrid mods are joined later.
 */
export function modBlocks(text: string, item: ParsedItem): { blocks: ModBlock[]; advanced: boolean; unrevealed: number } {
  const sections = splitSections(text);
  const blocks: ModBlock[] = [];
  const plain: ModBlock[] = [];
  let advanced = false;
  let unrevealed = 0;
  let afterItemLevel = false;
  for (const section of sections.slice(1)) {
    let current: (ModBlock & { skip: boolean }) | null = null;
    for (const line of section) {
      if (/^Item Level:/i.test(line)) {
        afterItemLevel = true;
        continue;
      }
      if (!afterItemLevel) continue;
      const header = HEADER.exec(line);
      if (header) {
        advanced = true;
        const h = parseHeader(header[1]!);
        const isAffix = !!h.type;
        current = {
          lines: [],
          values: [],
          source: h.source ?? 'explicit',
          type: h.type,
          affix: h.affix,
          gameTier: h.gameTier,
          skip: !isAffix,
        };
        if (isAffix) blocks.push(current);
        continue;
      }
      if (/^unrevealed\b/i.test(line) || /\bunrevealed (desecrated )?(prefix|suffix)/i.test(line)) {
        unrevealed++;
        continue;
      }
      if (line.startsWith('(') || /^(Corrupted|Mirrored|Unidentified|Sanctified|Fractured Item$|Note:)/i.test(line)) continue;
      const mod = parseModLine(line);
      if (current) {
        if (current.skip) continue;
        current.lines.push(mod.text);
        current.values.push(mod.values);
        if (mod.source === 'desecrated' || mod.source === 'fractured') current.source = mod.source;
      } else if (['explicit', 'desecrated', 'fractured', 'crafted'].includes(mod.source)) {
        // Plain text: implicits/runes carry a suffix; explicit lines have none.
        plain.push({ lines: [mod.text], values: [mod.values], source: mod.source });
      }
    }
    current = null;
  }
  // Plain text can't tell an explicit mod line from a property line, so only
  // keep lines the parser also counted as mods.
  if (!advanced) {
    const modTexts = new Set(item.mods.map((m) => m.text));
    return { blocks: plain.filter((b) => b.lines.every((l) => modTexts.has(l))), advanced, unrevealed };
  }
  return { blocks: blocks.filter((b) => b.lines.length > 0), advanced, unrevealed };
}

function fits(mod: ModEntry, values: number[][]): boolean {
  return mod.lines.every((line, i) => {
    const ranges = lineRanges(line);
    const vals = values[i] ?? [];
    return ranges.every(([min, max], j) => {
      const v = vals[j];
      return v !== undefined && v >= min - 1e-9 && v <= max + 1e-9;
    });
  });
}

function rollValues(mod: ModEntry | undefined, values: number[][]): RollValue[] {
  const out: RollValue[] = [];
  values.forEach((vals, i) => {
    const ranges = mod ? lineRanges(mod.lines[i] ?? '') : [];
    vals.forEach((value, j) => {
      const [min, max] = ranges[j] ?? [value, value];
      out.push({ value, min, max });
    });
  });
  return out;
}

function rollPercent(values: RollValue[]): number | undefined {
  const rolled = values.filter((v) => v.max > v.min);
  if (!rolled.length) return values.length ? 100 : undefined;
  const avg = rolled.reduce((sum, v) => sum + (v.value - v.min) / (v.max - v.min), 0) / rolled.length;
  return Math.round(Math.min(1, Math.max(0, avg)) * 100);
}

/** Picks the mod that best explains a block, preferring exact affix + in-range values. */
function pickMod(db: ModDatabase, block: ModBlock, base: ResolvedBase): { mod?: ModEntry; inRange: boolean } {
  let list = db.candidates(block.lines);
  if (block.type) list = list.filter((m) => m.type === block.type);
  if (!list.length) return { inRange: false };

  const rollable = list.filter((m) => db.spawnWeight(m, base.tags) > 0);
  // With a known base only mods that can roll on it count; an unknown base
  // (new after a patch) falls back to any mod with that wording.
  const pools = base.base ? [rollable] : [rollable, list];
  for (const pool of pools) {
    const named = block.affix ? pool.filter((m) => m.affix === block.affix) : [];
    let inRange = named.filter((m) => fits(m, block.values));
    if (!inRange.length) inRange = pool.filter((m) => fits(m, block.values));
    if (inRange.length) {
      // Overlapping families (rare): prefer the one whose tier matches the game's.
      if (block.gameTier !== undefined && inRange.length > 1) {
        const byTier = inRange.find((m) => db.family(m, base.tags).tiers.indexOf(m) + 1 === block.gameTier);
        if (byTier) return { mod: byTier, inRange: true };
      }
      const desecratedFirst = block.source === 'desecrated' ? inRange.find((m) => m.desecrated) : undefined;
      return { mod: desecratedFirst ?? inRange.sort((a, b) => b.level - a.level)[0], inRange: true };
    }
  }
  // Nothing in range (stats merged from two mods, or data out of date): closest by level.
  const pool = rollable.length ? rollable : list;
  const best = pool
    .map((m) => ({ m, d: distance(m, block.values) }))
    .sort((a, b) => a.d - b.d)[0]?.m;
  return { mod: best, inRange: false };
}

function distance(mod: ModEntry, values: number[][]): number {
  let d = 0;
  mod.lines.forEach((line, i) => {
    lineRanges(line).forEach(([min, max], j) => {
      const v = values[i]?.[j] ?? 0;
      if (v < min) d += (min - v) / Math.max(1, Math.abs(min));
      else if (v > max) d += (v - max) / Math.max(1, Math.abs(max));
    });
  });
  return d;
}

/** Plain text puts hybrid mods on two lines: join neighbours that form a known two-line mod. */
function joinHybrids(db: ModDatabase, blocks: ModBlock[], base: ResolvedBase): ModBlock[] {
  const out: ModBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const a = blocks[i]!;
    const b = blocks[i + 1];
    if (b && a.source === b.source) {
      const pair: ModBlock = { lines: [...a.lines, ...b.lines], values: [...a.values, ...b.values], source: a.source };
      const fitsAlone = (x: ModBlock) =>
        db.candidates(x.lines).some((m) => db.spawnWeight(m, base.tags) > 0 && fits(m, x.values));
      const hybrid = db.candidates(pair.lines).some((m) => db.spawnWeight(m, base.tags) > 0 && fits(m, pair.values));
      // Join when the pair is a known hybrid and either line can't stand alone.
      if (hybrid && (!fitsAlone(a) || !fitsAlone(b))) {
        out.push(pair);
        i++;
        continue;
      }
    }
    out.push(a);
  }
  return out;
}

function ladder(db: ModDatabase, mod: ModEntry, base: ResolvedBase, itemLevel?: number): LadderStep[] {
  return db.family(mod, base.tags).tiers.map((m, i) => ({
    tier: i + 1,
    level: m.level,
    affix: m.affix,
    text: m.lines.join(' / '),
    aboveItemLevel: itemLevel !== undefined && m.level > itemLevel,
    belowAncientFloor: m.level < ABYSS_RULES.ancientMinModLevel,
  }));
}

function rowFor(db: ModDatabase, block: ModBlock, base: ResolvedBase, itemLevel?: number): ModTierRow {
  const { mod, inRange } = pickMod(db, block, base);
  if (!mod) {
    return {
      lines: block.lines,
      type: block.type,
      source: block.source,
      affix: block.affix,
      gameTier: block.gameTier,
      status: 'unknown',
      values: rollValues(undefined, block.values),
      ladder: [],
    };
  }
  const family = db.family(mod, base.tags);
  const steps = ladder(db, mod, base, itemLevel);
  const index = family.tiers.indexOf(mod);
  const best = steps.find((s) => !s.aboveItemLevel);
  const values = rollValues(mod, block.values);
  return {
    lines: block.lines,
    type: mod.type,
    source: mod.desecrated ? 'desecrated' : block.source,
    affix: block.affix ?? mod.affix,
    status: inRange ? 'matched' : 'out-of-range',
    group: mod.group,
    tier: index + 1,
    tierCount: family.tiers.length,
    gameTier: block.gameTier,
    modLevel: mod.level,
    values,
    rollPercent: inRange ? rollPercent(values) : undefined,
    bestTierAtItemLevel: best?.tier,
    lord: mod.lord,
    desecratedOnly: mod.desecrated || undefined,
    ladder: steps,
  };
}

const BONES: [RegExp, BoneKind][] = [
  [/^(rings?|amulets?|belts?)$/i, 'Collarbone'],
  [/^(helmets?|gloves|boots|body armours?|(\w+ )?shields?|targes?|foci|focus|bucklers?)$/i, 'Rib'], // also "Tower Shields", Targes
  [/^jewels?$/i, 'Cranium'],
  [/./, 'Jawbone'],
];

function abyssReport(
  db: ModDatabase,
  item: ParsedItem,
  base: ResolvedBase,
  rows: ModTierRow[],
  unrevealed: number,
): AbyssReport {
  const isJewel = /jewel/i.test(item.itemClass);
  const maxAffixes = isJewel ? 2 : 3;
  const prefixes = rows.filter((r) => r.type === 'Prefix').length;
  const suffixes = rows.filter((r) => r.type === 'Suffix').length;
  const hasDesecrated = unrevealed > 0 || rows.some((r) => r.source === 'desecrated');
  const equipment = !!item.itemClass && !/flask|charm|waystone|tablet|relic|gem|currency|map/i.test(item.itemClass);
  const bone = equipment ? BONES.find(([re]) => re.test(item.itemClass))?.[1] : undefined;

  const notes: string[] = [];
  if (!bone) notes.push('Only equipment and jewels can be desecrated.');
  if (item.rarity !== 'Rare') notes.push('Desecration needs a Rare item.');
  if (item.corrupted) notes.push('Corrupted items cannot be desecrated.');
  if (/^Sanctified$/im.test(item.raw)) notes.push('Sanctified items cannot be desecrated.');
  if (hasDesecrated) notes.push('It already has a desecrated mod. Remove it first (Omen of Light + Annulment).');
  const canDesecrate = notes.length === 0;
  if (canDesecrate) {
    if (prefixes >= maxAffixes && suffixes >= maxAffixes) {
      notes.push('Affixes are full: the bone removes a random mod and adds a desecrated one on that side.');
    } else if (prefixes >= maxAffixes) notes.push('Prefixes are full, so the new mod will be a suffix.');
    else if (suffixes >= maxAffixes) notes.push('Suffixes are full, so the new mod will be a prefix.');
    if (item.itemLevel !== undefined && item.itemLevel > ABYSS_RULES.gnawedMaxItemLevel) {
      notes.push(`Gnawed bones only work up to item level ${ABYSS_RULES.gnawedMaxItemLevel}: use Preserved or Ancient.`);
    }
  }

  const usedGroups = new Set(rows.flatMap((r) => (r.group ? [r.group] : [])));
  const lordMods: LordModOption[] = (bone ? db.lordMods(base.tags) : [])
    .filter((m) => item.itemLevel === undefined || m.level <= Math.max(item.itemLevel, 1))
    .map((m) => ({
      lord: m.lord!,
      type: m.type,
      text: m.lines.join(' / '),
      level: m.level,
      blocked: usedGroups.has(m.group),
    }))
    .sort((a, b) => a.lord.localeCompare(b.lord) || a.type.localeCompare(b.type) || a.text.localeCompare(b.text));

  return {
    bone,
    canDesecrate,
    notes,
    prefixes,
    suffixes,
    maxAffixes,
    hasDesecrated,
    unrevealed,
    gnawedMaxItemLevel: ABYSS_RULES.gnawedMaxItemLevel,
    ancientMinModLevel: ABYSS_RULES.ancientMinModLevel,
    lordMods,
  };
}

/**
 * Works out the tier, roll range and roll quality of every explicit mod on a
 * copied item, plus what abyss crafting (desecration) can still do to it.
 * Ctrl+Alt+C text is best: its headers name each affix, so hybrid and
 * merged stats are told apart exactly.
 */
export function checkTiers(text: string, db: ModDatabase): TierReport {
  const item = parseItem(text);
  const base = db.resolveBase(item.baseType, item.itemClass);
  const parsed = modBlocks(text, item);
  const blocks = parsed.advanced ? parsed.blocks : joinHybrids(db, parsed.blocks, base);
  const rows = item.identified ? blocks.map((b) => rowFor(db, b, base, item.itemLevel)) : [];
  return {
    name: item.name,
    baseType: base.name,
    itemClass: item.itemClass,
    rarity: item.rarity,
    itemLevel: item.itemLevel,
    baseKnown: !!base.base,
    advanced: parsed.advanced,
    rows,
    abyss: abyssReport(db, item, base, rows, parsed.unrevealed),
    dataSource: db.data.source,
    dataDate: db.data.generated,
  };
}
