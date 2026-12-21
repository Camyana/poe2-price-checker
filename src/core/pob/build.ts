/**
 * A Path of Building (PoE2) build: who it is, the totals PoB worked out, and
 * the items it wears, read from PoB's XML (a saved build file, or a build
 * code decoded by src/main/pob-sources.ts).
 */
import { pobItemHeader, baseClass } from './item';
import type { PobPassives } from './tree';
import { child, children, parseXml, type XmlNode } from './xml';

export interface PobItem {
  /** PoB's id for the item within the build. */
  id: string;
  /** PoB's item text (see item.ts). */
  raw: string;
  rarity: string;
  name?: string;
  base: string;
  /** The game item class, when the base is known ("Rings"). */
  itemClass?: string;
  /** The selected variant of a unique with several. */
  variant?: number;
  /** Item art, when the build came from somewhere that has it (poe.ninja). */
  icon?: string;
}

/**
 * Where an item sits. Gear slots use PoB's names ("Helmet", "Ring 1",
 * "Weapon 1 Swap"); jewels are "Jewel <passive node id>".
 */
export interface PobSlot {
  slot: string;
  /** "gear" (on the body), "weapon" (the active weapon set), "swap" (the other set), "flask", "charm", "jewel". */
  group: 'gear' | 'weapon' | 'swap' | 'flask' | 'charm' | 'jewel';
  item: PobItem;
}

export interface PobBuild {
  className: string;
  ascendancy?: string;
  level: number;
  /** The main skill's gem name, when the build names one. */
  mainSkill?: string;
  /** PoB's own totals ("Life", "FireResist", "Str"...). */
  stats: Record<string, number>;
  /** 1 or 2: the weapon set in use. */
  weaponSet: 1 | 2;
  slots: PobSlot[];
  /** The passives taken on the active tree, when the build has one. */
  passives?: PobPassives;
}

export class PobBuildError extends Error {
  override name = 'PobBuildError';
}

/** Gear slot names in the order the equipment screen lists them. */
export const GEAR_SLOTS = ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt', 'Amulet', 'Ring 1', 'Ring 2', 'Ring 3'] as const;
const WEAPON_SLOTS = ['Weapon 1', 'Weapon 2'] as const;
const SWAP_SLOTS = ['Weapon 1 Swap', 'Weapon 2 Swap'] as const;

function slotGroup(slot: string, weaponSet: 1 | 2): PobSlot['group'] | undefined {
  if ((GEAR_SLOTS as readonly string[]).includes(slot)) return 'gear';
  if (/^Flask \d$/.test(slot)) return 'flask';
  if (/^Charm \d$/.test(slot)) return 'charm';
  if ((WEAPON_SLOTS as readonly string[]).includes(slot)) return weaponSet === 1 ? 'weapon' : 'swap';
  if ((SWAP_SLOTS as readonly string[]).includes(slot)) return weaponSet === 2 ? 'weapon' : 'swap';
  return undefined;
}

/** Order of slots on the list: body gear, weapons, swap, flasks, charms, jewels. */
const GROUP_ORDER: PobSlot['group'][] = ['weapon', 'gear', 'swap', 'flask', 'charm', 'jewel'];

function numberAttr(node: XmlNode | undefined, name: string): number | undefined {
  const value = node?.attrs[name];
  if (value === undefined || value === '' || value === 'nil') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function item(node: XmlNode): PobItem | undefined {
  const id = node.attrs.id;
  const raw = node.text.trim();
  if (!id || !raw) return undefined;
  const header = pobItemHeader(raw);
  if (!header.base) return undefined;
  const out: PobItem = { id, raw, rarity: header.rarity, base: header.base };
  if (header.name) out.name = header.name;
  const itemClass = baseClass(header.base);
  if (itemClass) out.itemClass = itemClass;
  const variant = numberAttr(node, 'variant');
  if (variant !== undefined) out.variant = variant;
  return out;
}

/** The main skill: the active skill set's main socket group, its first enabled gem. */
function mainSkill(root: XmlNode, build: XmlNode | undefined): string | undefined {
  const skills = child(root, 'Skills');
  if (!skills) return undefined;
  const sets = children(skills, 'SkillSet');
  const activeSet = skills.attrs.activeSkillSet;
  const set = sets.find((s) => s.attrs.id === activeSet) ?? sets[0];
  const groups = children(set ?? skills, 'Skill');
  const main = numberAttr(build, 'mainSocketGroup') ?? 1;
  const group = groups[main - 1] ?? groups[0];
  const gem = children(group, 'Gem').find((g) => g.attrs.enabled !== 'false' && g.attrs.nameSpec && !/^Support/.test(g.attrs.skillId ?? ''));
  return gem?.attrs.nameSpec || undefined;
}

/** Reads a build from PoB's XML. Throws PobBuildError when it isn't one. */
export function parseBuild(xml: string): PobBuild {
  let root: XmlNode;
  try {
    root = parseXml(xml);
  } catch (err) {
    throw new PobBuildError(`That isn't a Path of Building build (${err instanceof Error ? err.message : String(err)}).`);
  }
  if (root.name !== 'PathOfBuilding2' && root.name !== 'PathOfBuilding') {
    throw new PobBuildError("That isn't a Path of Building build.");
  }
  if (root.name === 'PathOfBuilding') throw new PobBuildError('That is a Path of Exile 1 build. Load a Path of Building (PoE2) build.');
  const build = child(root, 'Build');
  const stats: Record<string, number> = {};
  for (const s of children(build, 'PlayerStat')) {
    const value = Number(s.attrs.value);
    if (s.attrs.stat && Number.isFinite(value)) stats[s.attrs.stat] = value;
  }

  const itemsNode = child(root, 'Items');
  const items = new Map<string, PobItem>();
  for (const node of children(itemsNode, 'Item')) {
    const it = item(node);
    if (it) items.set(it.id, it);
  }
  const sets = children(itemsNode, 'ItemSet');
  const activeId = itemsNode?.attrs.activeItemSet;
  const set = sets.find((s) => s.attrs.id === activeId) ?? sets[0];
  // Newer PoB says weaponSet="2"; older files useSecondWeaponSet="true".
  const second =
    set?.attrs.weaponSet === '2' ||
    itemsNode?.attrs.weaponSet === '2' ||
    (set?.attrs.useSecondWeaponSet ?? itemsNode?.attrs.useSecondWeaponSet) === 'true';
  const weaponSet: 1 | 2 = second ? 2 : 1;

  const slots: PobSlot[] = [];
  // Old files list <Slot> right under <Items> instead of in an item set.
  for (const s of children(set ?? itemsNode, 'Slot')) {
    const it = items.get(s.attrs.itemId ?? '');
    const group = slotGroup(s.attrs.name ?? '', weaponSet);
    if (it && group) slots.push({ slot: s.attrs.name!, group, item: it });
  }
  // Jewels sit in the active passive tree's sockets.
  const tree = child(root, 'Tree');
  const specs = children(tree, 'Spec');
  const spec = specs[(numberAttr(tree, 'activeSpec') ?? 1) - 1] ?? specs[0];
  for (const socket of children(child(spec, 'Sockets'), 'Socket')) {
    const it = items.get(socket.attrs.itemId ?? '');
    if (it && socket.attrs.nodeId) slots.push({ slot: `Jewel ${socket.attrs.nodeId}`, group: 'jewel', item: it });
  }
  slots.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || slotOrder(a.slot) - slotOrder(b.slot));

  const out: PobBuild = {
    className: build?.attrs.className || 'Unknown class',
    level: numberAttr(build, 'level') ?? 1,
    stats,
    weaponSet,
    slots,
  };
  const ascendancy = build?.attrs.ascendClassName;
  if (ascendancy && ascendancy !== 'None' && ascendancy !== 'nil') out.ascendancy = ascendancy;
  const skill = mainSkill(root, build);
  if (skill) out.mainSkill = skill;
  const passives = readPassives(spec);
  if (passives) out.passives = passives;
  return out;
}

const ids = (list: string | undefined): number[] =>
  (list ?? '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);

/** The passives a <Spec> took: all of them, the weapon set ones, attribute and other picks. */
export function readPassives(spec: XmlNode | undefined): PobPassives | undefined {
  if (!spec) return undefined;
  const nodes = ids(spec.attrs.nodes);
  const version = spec.attrs.treeVersion;
  if (!version || !/^\d+_\d+$/.test(version)) return undefined;
  const out: PobPassives = {
    treeVersion: version,
    nodes,
    weaponSet1: ids(child(spec, 'WeaponSet1')?.attrs.nodes),
    weaponSet2: ids(child(spec, 'WeaponSet2')?.attrs.nodes),
    attributes: {},
    variants: {},
  };
  const overrides = child(spec, 'Overrides');
  for (const a of children(overrides, 'AttributeOverride')) {
    for (const id of ids(a.attrs.strNodes)) out.attributes[id] = 'str';
    for (const id of ids(a.attrs.dexNodes)) out.attributes[id] = 'dex';
    for (const id of ids(a.attrs.intNodes)) out.attributes[id] = 'int';
    // Options other than the three attributes (Pathfinder's "Damage") are saved one by one.
    for (const o of children(a, 'other')) {
      const id = Number(o.attrs.id);
      if (Number.isInteger(id) && id > 0 && o.attrs.dn) out.attributes[id] = o.attrs.dn;
    }
  }
  for (const v of children(overrides, 'VariantOverride')) {
    const node = Number(v.attrs.nodeId);
    const effect = Number(v.attrs.effectId);
    if (Number.isInteger(node) && Number.isInteger(effect)) out.variants[node] = effect;
  }
  return out;
}

const ORDER = [...WEAPON_SLOTS, ...GEAR_SLOTS, ...SWAP_SLOTS];
function slotOrder(slot: string): number {
  const i = (ORDER as readonly string[]).indexOf(slot);
  if (i >= 0) return i;
  const n = /(\d+)$/.exec(slot);
  return 100 + (n ? Number(n[1]) : 0);
}

/** "Ring 1" stays; "Jewel 26196" becomes "Jewel 3" by its place among the build's jewels; "Weapon 1 Swap" is "Main hand (set 2)". */
export function slotLabel(slot: string, build?: PobBuild): string {
  if (slot.startsWith('Jewel ')) {
    const jewels = build?.slots.filter((s) => s.group === 'jewel') ?? [];
    const n = jewels.findIndex((s) => s.slot === slot);
    return n >= 0 ? `Jewel ${n + 1}` : 'Jewel';
  }
  if (slot === 'Weapon 1') return 'Main hand';
  if (slot === 'Weapon 2') return 'Off hand';
  if (slot === 'Weapon 1 Swap') return 'Main hand (set 2)';
  if (slot === 'Weapon 2 Swap') return 'Off hand (set 2)';
  return slot;
}

/** The build's one-line summary: "Infiltrator (Shadow) level 96, Gas Arrow". */
export function buildSummary(build: PobBuild): string {
  const who = build.ascendancy ? `${build.ascendancy} (${build.className})` : build.className;
  return `${who}, level ${build.level}${build.mainSkill ? `, ${build.mainSkill}` : ''}`;
}
