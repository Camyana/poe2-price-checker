import { blocks, findLine, setLine, type FilterBlock, type FilterDocument } from './document';
import {
  applyStrictness,
  baseState,
  currentStrictness,
  ruleState,
  setRuleState,
  stateAt,
  strictnessMark,
  type RuleState,
  type StrictnessChange,
} from './strictness';

/**
 * Build settings: like FilterBlade's "Auto-Adjust for build", pick a class
 * (or just the weapons, off-hands and armour types you use) and the filter
 * follows it, in two places:
 *
 * - Campaign: NeverSink has a rule per gear kind for levelling
 *   ("$type->leveling->rare->weapons $tier->daggers", "…->armours $tier->ev").
 *   Kinds you use stay on, the rest are switched off. Vendor fodder rules
 *   (any rare or magic item, per act) can be kept or hidden.
 * - Maps: NeverSink ships switched-off "conditional hiders" that hide
 *   weapons by class and armour by defence type, sparing anything with
 *   sockets, quality or a high unidentified mod tier. "Hide other gear"
 *   switches on the ones for what you don't use.
 *
 * The choice is written into the filter's header ("# BUILD: …"), so it is
 * remembered, undone and redone with the rest of the file, and the
 * strictness slider can put it back on after moving rules around.
 */

export interface GearKind {
  /** The NeverSink $tier name of its campaign rules. */
  id: string;
  label: string;
  /** Item class it covers (weapons and off-hands). */
  itemClass?: string;
}

export const WEAPONS: GearKind[] = [
  { id: 'onehandmaces', label: 'One Hand Maces', itemClass: 'One Hand Maces' },
  { id: 'twohandmaces', label: 'Two Hand Maces', itemClass: 'Two Hand Maces' },
  { id: 'crossbows', label: 'Crossbows', itemClass: 'Crossbows' },
  { id: 'bows', label: 'Bows', itemClass: 'Bows' },
  { id: 'spears', label: 'Spears', itemClass: 'Spears' },
  { id: 'quarterstaves', label: 'Quarterstaves', itemClass: 'Quarterstaves' },
  { id: 'talismans', label: 'Talismans', itemClass: 'Talismans' },
  { id: 'sceptres', label: 'Sceptres', itemClass: 'Sceptres' },
  { id: 'staves', label: 'Staves', itemClass: 'Staves' },
  { id: 'wands', label: 'Wands', itemClass: 'Wands' },
  { id: 'onehandswords', label: 'One Hand Swords', itemClass: 'One Hand Swords' },
  { id: 'twohandswords', label: 'Two Hand Swords', itemClass: 'Two Hand Swords' },
  { id: 'daggers', label: 'Daggers', itemClass: 'Daggers' },
  { id: 'traps', label: 'Traps', itemClass: 'Traps' },
];

export const OFFHANDS: GearKind[] = [
  { id: 'shieldsar', label: 'Tower Shields', itemClass: 'Tower Shields' },
  { id: 'shieldsarev', label: 'Targes', itemClass: 'Targes' },
  { id: 'shieldsares', label: 'Crest Shields', itemClass: 'Crest Shields' },
  { id: 'foci', label: 'Foci', itemClass: 'Foci' },
  { id: 'bucklers', label: 'Bucklers', itemClass: 'Bucklers' },
  { id: 'quivers', label: 'Quivers', itemClass: 'Quivers' },
];

export const ARMOURS: GearKind[] = [
  { id: 'ar', label: 'Armour' },
  { id: 'arev', label: 'Armour / Evasion' },
  { id: 'ev', label: 'Evasion' },
  { id: 'eves', label: 'Evasion / ES' },
  { id: 'es', label: 'Energy Shield' },
  { id: 'ares', label: 'Armour / ES' },
];

export const GEAR_KINDS = [...WEAPONS, ...OFFHANDS, ...ARMOURS];
const ARMOUR_IDS = new Set(ARMOURS.map((a) => a.id));

/** Starting gear per class, as FilterBlade's wizard picks it for PoE2 1.0. */
export const CLASSES: { name: string; gear: string[] }[] = [
  { name: 'Monk', gear: ['quarterstaves', 'ev', 'eves', 'es'] },
  { name: 'Shadow', gear: ['daggers', 'traps', 'ev', 'eves', 'es'] },
  { name: 'Ranger', gear: ['bows', 'quivers', 'arev', 'ev', 'eves'] },
  { name: 'Huntress', gear: ['spears', 'bucklers', 'arev', 'ev', 'eves'] },
  { name: 'Mercenary', gear: ['crossbows', 'ar', 'arev', 'ev'] },
  { name: 'Duelist', gear: ['onehandswords', 'twohandswords', 'shieldsarev', 'ar', 'arev', 'ev'] },
  { name: 'Warrior', gear: ['onehandmaces', 'twohandmaces', 'shieldsar', 'ar', 'arev', 'ares'] },
  { name: 'Druid', gear: ['talismans', 'staves', 'ar', 'es', 'ares'] },
  { name: 'Witch', gear: ['sceptres', 'wands', 'foci', 'eves', 'es', 'ares'] },
  { name: 'Sorceress', gear: ['staves', 'wands', 'foci', 'eves', 'es', 'ares'] },
];

/** Campaign vendor fodder: any rare or magic item, by act. */
export const VENDOR: { id: string; label: string; type: string; tier: string; off: RuleState }[] = [
  { id: 'rare1', label: 'Rares, act 1', type: 'leveling->rare->remaining', tier: 'anythingact1', off: 'hide' },
  { id: 'rare2', label: 'Rares, act 2', type: 'leveling->rare->remaining', tier: 'anythingact2', off: 'hide' },
  { id: 'rare3', label: 'Rares, later', type: 'leveling->rare->remaining', tier: 'any', off: 'hide' },
  { id: 'magic1', label: 'Magic, act 1', type: 'leveling->magic->remaining', tier: 'act1', off: 'off' },
  { id: 'magic2', label: 'Magic, act 2', type: 'leveling->magic->remaining', tier: 'act2', off: 'off' },
  { id: 'magic3', label: 'Magic, later', type: 'leveling->magic->remaining', tier: 'rest', off: 'off' },
];
export const DEFAULT_VENDOR = ['rare1', 'rare2', 'rare3', 'magic1'];

export interface BuildSettings {
  /** The class picked, if the gear still matches one (display only). */
  className?: string;
  /** Gear kind ids in use (WEAPONS, OFFHANDS, ARMOURS). */
  gear: string[];
  /** Vendor rules kept (VENDOR ids). */
  vendor: string[];
  /** Maps: hide weapons, off-hands and armour types not in `gear`. */
  hideOtherGear: boolean;
  /** …normal and magic crafting bases too, not only rares. */
  hideOtherBases: boolean;
}

export function buildForClass(name: string, previous?: BuildSettings): BuildSettings {
  const cls = CLASSES.find((c) => c.name === name);
  return {
    className: cls?.name,
    gear: [...(cls?.gear ?? [])],
    vendor: previous?.vendor ?? [...DEFAULT_VENDOR],
    hideOtherGear: previous?.hideOtherGear ?? true,
    hideOtherBases: previous?.hideOtherBases ?? true,
  };
}

/** The class whose starting gear is exactly this, if any. */
export function classForGear(gear: string[]): string | undefined {
  const key = [...gear].sort().join(' ');
  return CLASSES.find((c) => [...c.gear].sort().join(' ') === key)?.name;
}

// ---------------------------------------------------------------------------
// The "# BUILD:" header line

const BUILD_LINE = /^#\s*BUILD:\s*(.*)$/;

export function readBuild(doc: FilterDocument): BuildSettings | undefined {
  const first = doc.nodes[0];
  if (first?.kind !== 'raw') return undefined;
  const line = first.lines.find((l) => BUILD_LINE.test(l));
  if (!line) return undefined;
  const fields = new Map<string, string>();
  for (const part of BUILD_LINE.exec(line)![1]!.split(';')) {
    const at = part.indexOf('=');
    if (at > 0) fields.set(part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim());
  }
  const list = (key: string) => (fields.get(key) ?? '').split(/[\s,]+/).filter(Boolean);
  const maps = list('maps');
  return {
    className: fields.get('class') || undefined,
    gear: list('gear').filter((id) => GEAR_KINDS.some((g) => g.id === id)),
    vendor: list('vendor').filter((id) => VENDOR.some((v) => v.id === id)),
    hideOtherGear: maps.includes('hide-other-gear'),
    hideOtherBases: maps.includes('bases'),
  };
}

export function formatBuild(build: BuildSettings): string {
  const maps = build.hideOtherGear ? ['hide-other-gear', ...(build.hideOtherBases ? ['bases'] : [])] : ['all'];
  return (
    `# BUILD:    class=${build.className ?? 'custom'}; gear=${build.gear.join(' ')}; ` +
    `vendor=${build.vendor.join(' ')}; maps=${maps.join(' ')}`
  );
}

/** Writes (or with `undefined`, removes) the "# BUILD:" line, after "# STYLE:"/"# TYPE:" when there. */
export function writeBuild(doc: FilterDocument, build: BuildSettings | undefined): void {
  let first = doc.nodes[0];
  if (first?.kind !== 'raw') {
    if (!build) return;
    first = { kind: 'raw', lines: [] };
    doc.nodes.unshift(first);
  }
  const lines = first.lines;
  const at = lines.findIndex((l) => BUILD_LINE.test(l));
  if (!build) {
    if (at !== -1) lines.splice(at, 1);
    return;
  }
  const text = formatBuild(build);
  if (at !== -1) {
    lines[at] = text;
    return;
  }
  const anchor = Math.max(lines.findIndex((l) => /^#\s*STYLE:/.test(l)), lines.findIndex((l) => /^#\s*TYPE:/.test(l)));
  lines.splice(anchor === -1 ? 0 : anchor + 1, 0, text);
}

// ---------------------------------------------------------------------------
// Which rules the build owns

const CAMPAIGN_TYPES = [
  'leveling->rare->weapons',
  'leveling->normalmagic->weapons',
  'leveling->rare->armours',
  'leveling->normalmagic->armours',
];
const HIDER_TYPES = ['endgame->conditionalhiders->crafting', 'endgame->conditionalhiders->rare'];
const ARMOUR_HIDERS: Record<string, string> = {
  ar: 'arhider',
  arev: 'arevhider',
  ev: 'evhider',
  eves: 'eveshider',
  es: 'eshider',
  ares: 'areshider',
};
const WEAPON_HIDER = 'hideweaponsbytype';
/** Item classes the armour hiders cover: body slots plus armour-based off-hands. */
const ARMOUR_HIDER_CLASSES = ['Body Armours', 'Boots', 'Bucklers', 'Crest Shields', 'Foci', 'Gloves', 'Helmets', 'Targes', 'Tower Shields'];
/** Item classes the weapon hider covers in NeverSink's filter. */
const WEAPON_HIDER_CLASSES = [
  'Bows', 'Crossbows', 'Daggers', 'One Hand Maces', 'One Hand Swords', 'Quarterstaves', 'Quivers', 'Sceptres',
  'Spears', 'Staves', 'Talismans', 'Traps', 'Two Hand Maces', 'Two Hand Swords', 'Wands',
];

function isCampaignGear(block: FilterBlock): boolean {
  return CAMPAIGN_TYPES.includes(block.type ?? '') && GEAR_KINDS.some((g) => g.id === block.tier);
}

function vendorOf(block: FilterBlock) {
  return VENDOR.find((v) => v.type === block.type && v.tier === block.tier);
}

function isHider(block: FilterBlock): boolean {
  return HIDER_TYPES.includes(block.type ?? '') && (block.tier === WEAPON_HIDER || Object.values(ARMOUR_HIDERS).includes(block.tier ?? ''));
}

/** Rules the build settings decide (the strictness slider leaves them to it). */
export function isBuildRule(block: FilterBlock): boolean {
  return isCampaignGear(block) || !!vendorOf(block) || isHider(block);
}

/** What the filter offers: campaign gear rules, vendor rules, map hiders. */
export function buildSupport(doc: FilterDocument): { campaign: boolean; vendor: boolean; maps: boolean } {
  const all = blocks(doc);
  return {
    campaign: all.some(isCampaignGear),
    vendor: all.some((b) => !!vendorOf(b)),
    maps: all.some(isHider),
  };
}

/**
 * The build as the filter's rules say, for filters without a "# BUILD:"
 * line (FilterBlade's wizard switches the same rules). A rule counts as
 * picked when it would show at Soft; at a level past its strictness mark
 * that can't be told, so it counts as picked. Map hiders that are on are
 * read as "hide other gear".
 */
export function inferBuild(doc: FilterDocument): BuildSettings {
  const level = currentStrictness(doc);
  const all = blocks(doc);
  const picked = (b: FilterBlock) => baseState(b, level) === 'show';
  const gear = GEAR_KINDS.filter((g) => all.some((b) => isCampaignGear(b) && b.tier === g.id && picked(b))).map((g) => g.id);
  const vendor = VENDOR.filter((v) => all.some((b) => vendorOf(b) === v && picked(b))).map((v) => v.id);
  const hiders = all.filter(isHider);
  return {
    className: classForGear(gear),
    gear: gear.length ? gear : GEAR_KINDS.map((g) => g.id),
    vendor,
    hideOtherGear: hiders.some((b) => b.enabled),
    hideOtherBases: hiders.some((b) => b.enabled && b.type === HIDER_TYPES[0]),
  };
}

/** The build as the filter stands: its "# BUILD:" line, else what its rules say. */
export function currentBuild(doc: FilterDocument): BuildSettings {
  return readBuild(doc) ?? inferBuild(doc);
}

/** Whether the campaign part is NeverSink's own: every gear kind and every vendor rule. */
export function isDefaultCampaign(build: BuildSettings): boolean {
  return build.gear.length === GEAR_KINDS.length && build.vendor.length === VENDOR.length;
}

export interface BuildChange {
  block: FilterBlock;
  from: RuleState;
  to: RuleState;
  /** The hider's class list changed. */
  classes?: boolean;
}

/**
 * Puts the build-owned rules where `build` wants them at `level`: gear and
 * vendor rules you keep follow the level (their strictness marks), the rest
 * are switched off or hidden. Map hiders are switched on for gear you don't
 * use (when asked) and off otherwise; they have no strictness marks.
 */
export function applyBuildRules(
  doc: FilterDocument,
  build: BuildSettings,
  level: number,
  options: { maps?: boolean } = {},
): BuildChange[] {
  const gear = new Set(build.gear);
  const keepClasses = new Set(GEAR_KINDS.filter((g) => gear.has(g.id) && g.itemClass).map((g) => g.itemClass!));
  const changes: BuildChange[] = [];
  const put = (block: FilterBlock, to: RuleState, classes?: string[]) => {
    const from = ruleState(block);
    let classChanged = false;
    if (classes) {
      const line = findLine(block, 'Class');
      const now = line?.values ?? [];
      if (now.join('|') !== classes.join('|')) {
        setLine(block, 'Class', classes, line?.operator ?? '==');
        classChanged = true;
      }
    }
    if (from !== to) setRuleState(block, to);
    if (from !== to || classChanged) changes.push({ block, from, to, classes: classChanged || undefined });
  };
  for (const block of blocks(doc)) {
    if (isCampaignGear(block)) {
      put(block, gear.has(block.tier!) ? stateAt('show', strictnessMark(block), level) : 'off');
      continue;
    }
    const vendor = vendorOf(block);
    if (vendor) {
      put(block, build.vendor.includes(vendor.id) ? stateAt('show', strictnessMark(block), level) : vendor.off);
      continue;
    }
    if (!isHider(block) || options.maps === false) continue;
    const forBases = block.type === HIDER_TYPES[0];
    const active = build.hideOtherGear && (!forBases || build.hideOtherBases);
    if (block.tier === WEAPON_HIDER) {
      // Every weapon and off-hand class not in use (armour-based off-hands too).
      const hide = [...WEAPON_HIDER_CLASSES, ...OFFHANDS.map((o) => o.itemClass!)]
        .filter((c, i, all) => all.indexOf(c) === i && !keepClasses.has(c))
        .sort();
      put(block, active && hide.length ? 'hide' : 'off', active ? (hide.length ? hide : undefined) : WEAPON_HIDER_CLASSES);
      continue;
    }
    const kind = Object.keys(ARMOUR_HIDERS).find((k) => ARMOUR_HIDERS[k] === block.tier)!;
    // An off-hand you use stays even when its defence type is one you don't (a Shadow with a Targe).
    const classes = ARMOUR_HIDER_CLASSES.filter((c) => !keepClasses.has(c));
    put(block, active && !gear.has(kind) ? 'hide' : 'off', active ? classes : ARMOUR_HIDER_CLASSES);
  }
  return changes;
}

/**
 * Applies a build: writes its "# BUILD:" line and puts its rules in place
 * at the filter's current strictness.
 */
export function applyBuild(doc: FilterDocument, build: BuildSettings): BuildChange[] {
  // The class name stays only while the gear is still exactly that class's.
  const settled = { ...build, className: classForGear(build.gear) };
  writeBuild(doc, settled);
  return applyBuildRules(doc, settled, currentStrictness(doc));
}

/**
 * Moves the filter to a strictness level, keeping the build: build-owned
 * rules are left to the build, which is applied again at the new level.
 * A filter with no "# BUILD:" line whose campaign rules were tailored
 * elsewhere (FilterBlade's wizard) gets one first, so sliding to Uber
 * Strict, where those rules all switch off, and back doesn't lose them.
 */
export function applyLevel(doc: FilterDocument, level: number): { strictness: StrictnessChange[]; build: BuildChange[] } {
  let build = readBuild(doc);
  const written = !!build;
  if (!build) {
    const inferred = inferBuild(doc);
    if (!isDefaultCampaign(inferred)) {
      build = inferred;
      writeBuild(doc, build);
    }
  }
  const strictness = applyStrictness(doc, level, build ? isBuildRule : undefined);
  // An inferred build leaves the map hiders as they are: they carry no strictness marks.
  return { strictness, build: build ? applyBuildRules(doc, build, level, { maps: written }) : [] };
}

/** Whether a gear kind is armour (a defence type) rather than an item class. */
export function isArmourKind(id: string): boolean {
  return ARMOUR_IDS.has(id);
}
