import data from './gear-bases.json';
import { blocks, findLine, type BlockLine, type FilterBlock, type FilterDocument, type FilterNode } from './document';
import { parentTiers, type ParentTier } from './parent-tiers';
import { applyStyle, readStyle, type FilterStyle } from './style';

/**
 * Chase bases: gear bases the player wants to stand out (say, Warmonger
 * Bows for a bow build or to craft on). Each one is an ordinary rule near
 * the top of the filter, tagged so the designer finds it again:
 *
 *   Show # $type->chase $tier->warmongerbow Warmonger Bow
 *     BaseType == "Warmonger Bow"
 *     Rarity Normal Magic Rare
 *     ItemLevel >= 82
 *     ...look...
 *
 * They sit above every other rule, so they win over the filter's own gear
 * and hiding rules. Uniques are left out (Rarity), so unique tiers still
 * apply. They have no strictness marks, so they show at every strictness.
 */

// ---------------------------------------------------------------------------
// Base list (Path of Building's data, see scripts/build-base-data.mjs)

export interface GearBase {
  name: string;
  /** The loot filter item class, e.g. "Bows", "Body Armours". */
  itemClass: string;
  /** Level needed to wear it (roughly when it starts to drop). */
  level: number;
  /** Armour slots: the defence it gives (ar, ev, es, arev, ares, eves, hybrid). */
  defence?: string;
}

export const GEAR_BASES: GearBase[] = (data.bases as { n: string; c: string; l: number; d?: string }[]).map((b) => ({
  name: b.n,
  itemClass: b.c,
  level: b.l,
  defence: b.d,
}));
export const GEAR_BASES_SOURCE = `${data.source} (${data.generated})`;

const byName = new Map(GEAR_BASES.map((b) => [b.name.toLowerCase(), b]));
export const findBase = (name: string): GearBase | undefined => byName.get(name.toLowerCase());

const DEFENCE_NAMES: Record<string, string> = {
  ar: 'Armour',
  ev: 'Evasion',
  es: 'Energy Shield',
  arev: 'Armour / Evasion',
  ares: 'Armour / ES',
  eves: 'Evasion / ES',
  hybrid: 'Armour / Evasion / ES',
};
const ARMOUR_SLOTS = ['Body Armours', 'Helmets', 'Gloves', 'Boots'];
const WEAPON_CLASSES = [
  'Bows', 'Crossbows', 'Spears', 'Quarterstaves', 'One Hand Maces', 'Two Hand Maces', 'Talismans', 'Sceptres',
  'Staves', 'Wands', 'One Hand Swords', 'Two Hand Swords', 'Daggers', 'Traps',
];
const OFFHAND_CLASSES = ['Quivers', 'Bucklers', 'Targes', 'Tower Shields', 'Crest Shields', 'Foci'];
const JEWELLERY = ['Rings', 'Amulets', 'Belts', 'Jewels'];

export interface BaseGroup {
  /** "Bows", or "Body Armours|ev" for an armour slot and defence. */
  key: string;
  label: string;
  /** Where it goes in a picker: Weapons, Off-hands, Armour, Jewellery. */
  section: string;
  bases: GearBase[];
}

export const baseGroupKey = (b: GearBase): string => (b.defence ? `${b.itemClass}|${b.defence}` : b.itemClass);

/** Bases grouped for browsing, weapons first; inside a group, highest level first. */
export function baseGroups(): BaseGroup[] {
  const out: BaseGroup[] = [];
  const add = (section: string, key: string, label: string, bases: GearBase[]) => {
    if (bases.length) out.push({ section, key, label, bases: [...bases].sort((a, b) => b.level - a.level || a.name.localeCompare(b.name)) });
  };
  for (const c of WEAPON_CLASSES) add('Weapons', c, c, GEAR_BASES.filter((b) => b.itemClass === c));
  for (const c of OFFHAND_CLASSES) add('Off-hands', c, c, GEAR_BASES.filter((b) => b.itemClass === c));
  for (const slot of ARMOUR_SLOTS) {
    for (const [d, name] of Object.entries(DEFENCE_NAMES)) {
      add('Armour', `${slot}|${d}`, `${slot} · ${name}`, GEAR_BASES.filter((b) => b.itemClass === slot && b.defence === d));
    }
  }
  for (const c of JEWELLERY) add('Jewellery', c, c, GEAR_BASES.filter((b) => b.itemClass === c));
  return out;
}

/** Plain label for a base's group: "Bows", "Body Armours · Evasion". */
export function baseGroupLabel(b: GearBase): string {
  return b.defence ? `${b.itemClass} · ${DEFENCE_NAMES[b.defence] ?? b.defence}` : b.itemClass;
}

/** Bases whose name matches the search, best match first. */
export function searchBases(query: string, limit = 12): GearBase[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  const scored: [number, GearBase][] = [];
  for (const b of GEAR_BASES) {
    const name = b.name.toLowerCase();
    let score = -1;
    if (name === q) score = 0;
    else if (name.startsWith(q)) score = 1;
    else if (name.includes(' ' + q)) score = 2;
    else if (name.includes(q)) score = 3;
    else if (words.every((w) => name.includes(w))) score = 4;
    if (score >= 0) scored.push([score, b]);
  }
  // Runeforged copies after the plain bases, then highest level first.
  const runeforged = (b: GearBase) => Number(b.name.startsWith('Runeforged '));
  scored.sort((a, b) => a[0] - b[0] || runeforged(a[1]) - runeforged(b[1]) || b[1].level - a[1].level || a[1].name.localeCompare(b[1].name));
  return scored.slice(0, limit).map((s) => s[1]);
}

// ---------------------------------------------------------------------------
// Chase rules

export const CHASE_TYPE = 'chase';
export const CHASE_RARITIES = ['Normal', 'Magic', 'Rare'] as const;
export type ChaseRarity = (typeof CHASE_RARITIES)[number];
/** Item level steps offered in the designer. */
export const CHASE_ITEM_LEVELS = [65, 75, 79, 81, 82] as const;

export interface ChaseBase {
  name: string;
  rarity: ChaseRarity[];
  /** Only items of at least this item level (crafting bases). */
  itemLevel?: number;
}

/** "Chase" look: green, which NeverSink's filter uses for nothing else, so it reads as yours. */
export const CHASE_STYLE: FilterStyle = {
  fontSize: 45,
  textColor: { r: 255, g: 255, b: 255, a: 255 },
  borderColor: { r: 90, g: 255, b: 130, a: 255 },
  backgroundColor: { r: 20, g: 85, b: 35, a: 245 },
  alertSound: { id: '1', volume: 300 },
  effect: { color: 'Green', temp: false },
  minimapIcon: { size: 0, color: 'Green', shape: 'Star' },
};

/** Which look chase rules use: their own, or copied from the filter's S, A or B tier. */
export type ChaseLook = 'chase' | 's' | 'a' | 'b';
export const CHASE_LOOKS: ChaseLook[] = ['chase', 's', 'a', 'b'];

const STYLE_KEYS: (keyof FilterStyle)[] = ['fontSize', 'textColor', 'borderColor', 'backgroundColor', 'alertSound', 'customSound', 'effect', 'minimapIcon', 'dropSound'];
const MARKER = '# Chase bases (picked in the loot filter designer): first, so they show at any strictness.';

export const isChaseRule = (block: FilterBlock): boolean => block.type === CHASE_TYPE;

export const chaseRules = (doc: FilterDocument): FilterBlock[] => blocks(doc).filter(isChaseRule);

const tierOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'base';

const lineOf = (keyword: string, values: (string | number)[], operator?: string, quoted = false): BlockLine => {
  const vals = values.map(String);
  return { keyword, operator, values: vals, quoted: vals.map(() => quoted), indent: '\t' };
};

const RARITY_ORDER: string[] = ['Normal', 'Magic', 'Rare', 'Unique'];

/** The rarities a Rarity line lets through ("Rarity <= Rare" included). */
function rarityOf(line: BlockLine | undefined): ChaseRarity[] {
  if (!line) return [...CHASE_RARITIES];
  const op = line.operator ?? '==';
  const at = (v: string) => RARITY_ORDER.indexOf(v);
  const pass = (r: string) => {
    if (op === '==' || op === '=') return line.values.includes(r);
    const v = at(line.values[0] ?? '');
    if (op === '<=') return at(r) <= v;
    if (op === '<') return at(r) < v;
    if (op === '>=') return at(r) >= v;
    if (op === '>') return at(r) > v;
    if (op === '!=' || op === '!') return !line.values.includes(r);
    return false;
  };
  return CHASE_RARITIES.filter(pass);
}

/** Reads one chase rule back. */
export function readChaseRule(block: FilterBlock): ChaseBase {
  const level = findLine(block, 'ItemLevel')?.values[0];
  return {
    name: findLine(block, 'BaseType')?.values[0] ?? '',
    rarity: rarityOf(findLine(block, 'Rarity')),
    itemLevel: level === undefined ? undefined : Number(level),
  };
}

/** The chase bases in the filter, in file order. */
export const readChase = (doc: FilterDocument): ChaseBase[] => chaseRules(doc).map(readChaseRule).filter((c) => c.name);

function conditionLines(c: ChaseBase): BlockLine[] {
  const rarity = CHASE_RARITIES.filter((r) => c.rarity.includes(r));
  return [
    lineOf('BaseType', [c.name], '==', true),
    lineOf('Rarity', rarity.length ? rarity : [...CHASE_RARITIES]),
    ...(c.itemLevel ? [lineOf('ItemLevel', [c.itemLevel], '>=')] : []),
  ];
}

/** A style as it reads back from a rule, to compare looks. */
function styleKey(style: FilterStyle): string {
  const probe: FilterBlock = { kind: 'block', id: -1, visibility: 'Show', enabled: true, lines: [], line: 0 };
  applyStyle(probe, Object.fromEntries(STYLE_KEYS.map((k) => [k, style[k]])));
  const read = readStyle(probe);
  return JSON.stringify(STYLE_KEYS.map((k) => read[k] ?? null));
}

/** The style of a parent tier's loudest-looking rule (first shown rule that sets a look). */
function tierStyle(doc: FilterDocument, tier: ParentTier): FilterStyle | undefined {
  const group = parentTiers(doc, isChaseRule).find((g) => g.key === tier);
  const rule =
    group?.rules.find((r) => r.enabled && r.visibility === 'Show' && readStyle(r).backgroundColor) ??
    group?.rules.find((r) => r.enabled && r.visibility === 'Show');
  return rule ? readStyle(rule) : undefined;
}

/** The style a look stands for in this filter (S/A/B copy that tier's look). */
export function lookStyle(doc: FilterDocument, look: ChaseLook): FilterStyle | undefined {
  return look === 'chase' ? CHASE_STYLE : tierStyle(doc, look);
}

/** Looks this filter can offer (S/A/B only when it has those tiers). */
export const availableLooks = (doc: FilterDocument): ChaseLook[] => CHASE_LOOKS.filter((l) => !!lookStyle(doc, l));

/**
 * Which look the chase rules have now: one of the offered looks, 'own' when
 * they were restyled by hand, undefined when there are none.
 */
export function currentChaseLook(doc: FilterDocument): ChaseLook | 'own' | undefined {
  const first = chaseRules(doc)[0];
  if (!first) return undefined;
  const key = styleKey(readStyle(first));
  return CHASE_LOOKS.find((l) => {
    const s = lookStyle(doc, l);
    return s && styleKey(s) === key;
  }) ?? 'own';
}

const renumber = (doc: FilterDocument) => blocks(doc).forEach((b, i) => (b.id = i));

/** Where new chase rules go: under the last one, else above the first rule of the filter. */
function insertAt(doc: FilterDocument): { index: number; first: boolean } {
  const rules = chaseRules(doc);
  const last = rules[rules.length - 1];
  if (last) {
    const at = doc.nodes.indexOf(last);
    const next = doc.nodes[at + 1];
    const blank = next?.kind === 'raw' && next.lines.length === 1 && next.lines[0] === '';
    return { index: at + (blank ? 2 : 1), first: false };
  }
  const first = blocks(doc)[0];
  return { index: first ? doc.nodes.indexOf(first) : doc.nodes.length, first: true };
}

/**
 * Adds a chase base (or updates it when it is already there). New rules
 * take the look of the chase rules already in the filter, else `look`.
 */
export function addChase(doc: FilterDocument, wanted: ChaseBase, look: ChaseLook = 'chase'): void {
  // BaseType matches exact names, so use the game's spelling when we know it.
  const chase = { ...wanted, name: findBase(wanted.name.trim())?.name ?? wanted.name.trim() };
  const existing = chaseRules(doc).find((b) => readChaseRule(b).name.toLowerCase() === chase.name.toLowerCase());
  if (existing) {
    updateChase(doc, existing, { ...chase, name: readChaseRule(existing).name });
    return;
  }
  const lookOf = chaseRules(doc)[0];
  const block: FilterBlock = {
    kind: 'block',
    id: -1,
    visibility: 'Show',
    enabled: true,
    headerComment: ` $type->${CHASE_TYPE} $tier->${tierOf(chase.name)} ${chase.name.replace(/[\r\n#]/g, ' ').trim()}`,
    type: CHASE_TYPE,
    tier: tierOf(chase.name),
    lines: conditionLines(chase),
    line: 0,
  };
  const style = lookOf ? readStyle(lookOf) : lookStyle(doc, look) ?? CHASE_STYLE;
  applyStyle(block, Object.fromEntries(STYLE_KEYS.map((k) => [k, style[k]])));
  const { index, first } = insertAt(doc);
  const added: FilterNode[] = first
    ? [{ kind: 'raw', lines: [MARKER, ''] }, block, { kind: 'raw', lines: [''] }]
    : [block, { kind: 'raw', lines: [''] }];
  doc.nodes.splice(index, 0, ...added);
  renumber(doc);
}

/** Changes a chase rule's rarities or item level; its look stays. */
export function updateChase(doc: FilterDocument, target: FilterBlock | string, chase: Partial<ChaseBase>): void {
  const block = typeof target === 'string' ? chaseRules(doc).find((b) => readChaseRule(b).name === target) : target;
  if (!block) return;
  const next = { ...readChaseRule(block), ...chase };
  const conditions = new Set(['BaseType', 'Rarity', 'ItemLevel']);
  block.lines = [...conditionLines(next), ...block.lines.filter((l) => !conditions.has(l.keyword))];
  block.enabled = true;
  if (block.visibility !== 'Show') {
    block.visibility = 'Show';
    block.rawHeader = undefined;
  }
}

/** Takes a chase base out (with its blank line, and the marker after the last one). */
export function removeChase(doc: FilterDocument, name: string): void {
  const block = chaseRules(doc).find((b) => readChaseRule(b).name === name);
  if (!block) return;
  const at = doc.nodes.indexOf(block);
  const next = doc.nodes[at + 1];
  const blank = next?.kind === 'raw' && next.lines.length === 1 && next.lines[0] === '';
  doc.nodes.splice(at, blank ? 2 : 1);
  if (!chaseRules(doc).length) dropMarker(doc);
  renumber(doc);
}

function dropMarker(doc: FilterDocument): void {
  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i]!;
    if (node.kind !== 'raw') continue;
    const at = node.lines.indexOf(MARKER);
    if (at < 0) continue;
    // The marker and the blank line written after it.
    node.lines.splice(at, node.lines[at + 1] === '' ? 2 : 1);
    if (!node.lines.length) doc.nodes.splice(i, 1);
    return;
  }
}

/** Gives every chase rule one look. */
export function setChaseLook(doc: FilterDocument, look: ChaseLook): void {
  const style = lookStyle(doc, look);
  if (!style) return;
  for (const block of chaseRules(doc)) applyStyle(block, Object.fromEntries(STYLE_KEYS.map((k) => [k, style[k]])));
}
