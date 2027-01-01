import {
  affixLimits,
  countSide,
  itemKind,
  magicOnly,
  modRanges,
  openSides,
  rollAffix,
  rollValues,
  sortAffixes,
  takenGroups,
  type ItemKind,
} from './item';
import { candidates, pickOne, pickWeighted, runScenario, type Scenario } from './roll';
import { ADDS_SOCKET, emptySockets, EXTRA_SUFFIX, noMoreCrafted, roomForRune, runesFor, runesOn, socketRune, socketsOf, usualSockets, type CraftRune } from './runes';
import type { AbyssLord } from '../mods/types';
import type { Affix, CraftItem, CraftMod, ItemPool, Pending, PoolMod, Random, Side } from './types';

/**
 * Every currency the simulator can use, and what it does.
 *
 * The rules come from the game's own item and help texts (1.0.0.5.2). What
 * the game doesn't tell is marked "Assumed" here and in the info the player
 * sees: Vaal Orb odds, how often desecrated mods show up at the Well of
 * Souls, and what the Mark of the Abyssal Lord is worth.
 */

export type ActionTab = 'orbs' | 'essences' | 'abyss' | 'forge' | 'runes';
/** Normal, Greater or Perfect. */
export type OrbTier = 0 | 1 | 2;

export interface CraftContext {
  pool: ItemPool;
  item: CraftItem;
  omens: ReadonlySet<OmenId>;
}

export interface ApplyResult {
  item: CraftItem;
  /** What happened when the item alone doesn't show it. */
  note?: string;
}

export interface CraftAction {
  /** The item's name in game, which is also what it's priced by. */
  id: string;
  /** A word or two under its icon. */
  label: string;
  tab: ActionTab;
  tier?: OrbTier;
  info: string;
  omens?: OmenId[];
  /** Costs nothing (the Reforging Bench, the Well of Souls). */
  free?: boolean;
  /** Works on one modifier the player picks: which ones it can go on. */
  target?: (affix: Affix) => boolean;
  /** Why it can't be used right now, or null. */
  check(ctx: CraftContext): string | null;
  /** The ways it can go, for currencies that add modifiers. */
  scenarios?(ctx: CraftContext): Scenario[];
  /** Only for what a scenario's `add` can't tell. */
  apply?(ctx: CraftContext, random: Random, target?: Affix): ApplyResult;
}

// ---------- Omens ----------

export interface Omen {
  id: string;
  label: string;
  info: string;
}

const OMENS = {
  exaltPrefix: ['Omen of Sinistral Exaltation', 'Prefix', 'Exalted Orbs add only prefixes.'],
  exaltSuffix: ['Omen of Dextral Exaltation', 'Suffix', 'Exalted Orbs add only suffixes.'],
  exaltTwo: ['Omen of Greater Exaltation', 'Two mods', 'Exalted Orbs add two modifiers.'],
  chaosPrefix: ['Omen of Sinistral Erasure', 'Prefix', 'Chaos Orbs remove only prefixes.'],
  chaosSuffix: ['Omen of Dextral Erasure', 'Suffix', 'Chaos Orbs remove only suffixes.'],
  chaosLowest: ['Omen of Whittling', 'Lowest', 'Chaos Orbs remove the modifier with the lowest level.'],
  annulPrefix: ['Omen of Sinistral Annulment', 'Prefix', 'Orbs of Annulment remove only prefixes.'],
  annulSuffix: ['Omen of Dextral Annulment', 'Suffix', 'Orbs of Annulment remove only suffixes.'],
  annulDesecrated: ['Omen of Light', 'Desecrated', 'Orbs of Annulment remove only the desecrated modifier.'],
  divineImplicit: ['Omen of the Blessed', 'Implicit', 'Divine Orbs reroll only the implicit.'],
  divineSanctify: [
    'Omen of Sanctification',
    'Sanctify',
    'A Divine Orb on a Rare item multiplies each modifier by 78% to 122%. The item can’t be changed after that.',
  ],
  essencePrefix: ['Omen of Sinistral Crystallisation', 'Prefix', 'Perfect Essences and Alloys remove only prefixes.'],
  essenceSuffix: ['Omen of Dextral Crystallisation', 'Suffix', 'Perfect Essences and Alloys remove only suffixes.'],
  bonePrefix: ['Omen of Sinistral Necromancy', 'Prefix', 'Bones add only a prefix.'],
  boneSuffix: ['Omen of Dextral Necromancy', 'Suffix', 'Bones add only a suffix.'],
  boneUlaman: ['Omen of the Sovereign', 'Ulaman', 'Bones guarantee an Ulaman modifier among the choices.'],
  boneAmanamu: ['Omen of the Liege', 'Amanamu', 'Bones guarantee an Amanamu modifier among the choices.'],
  boneKurgal: ['Omen of the Blackblooded', 'Kurgal', 'Bones guarantee a Kurgal modifier among the choices.'],
  boneReroll: ['Omen of Abyssal Echoes', 'Reroll once', 'Lets you reroll the choices once at the Well of Souls.'],
} as const satisfies Record<string, readonly [string, string, string]>;

export type OmenId = keyof typeof OMENS;

export function omen(id: OmenId): Omen {
  const [name, label, info] = OMENS[id];
  return { id: name, label, info };
}

/** Omens that contradict each other: turning one on turns the others off. */
const EXCLUSIVE: OmenId[][] = [
  ['exaltPrefix', 'exaltSuffix'],
  ['chaosPrefix', 'chaosSuffix'],
  ['annulPrefix', 'annulSuffix'],
  ['divineImplicit', 'divineSanctify'],
  ['essencePrefix', 'essenceSuffix'],
  ['bonePrefix', 'boneSuffix'],
  ['boneUlaman', 'boneAmanamu', 'boneKurgal'],
];

export function toggleOmen(omens: ReadonlySet<OmenId>, id: OmenId): Set<OmenId> {
  const next = new Set(omens);
  if (next.delete(id)) return next;
  for (const group of EXCLUSIVE) if (group.includes(id)) for (const other of group) next.delete(other);
  return next.add(id);
}

/** The omen rows of each tab: what they change, and the omens for it. */
export const OMEN_ROWS: Record<ActionTab, [string, OmenId[]][]> = {
  orbs: [
    ['Exalt', ['exaltPrefix', 'exaltSuffix', 'exaltTwo']],
    ['Chaos', ['chaosPrefix', 'chaosSuffix', 'chaosLowest']],
    ['Annul', ['annulPrefix', 'annulSuffix', 'annulDesecrated']],
    ['Divine', ['divineImplicit', 'divineSanctify']],
  ],
  essences: [['Remove', ['essencePrefix', 'essenceSuffix']]],
  abyss: [
    ['Bone', ['bonePrefix', 'boneSuffix']],
    ['Lord', ['boneUlaman', 'boneAmanamu', 'boneKurgal']],
    ['Well', ['boneReroll']],
  ],
  forge: [],
  runes: [],
};

function sideFrom(omens: ReadonlySet<OmenId>, prefix: OmenId, suffix: OmenId): Side | undefined {
  return omens.has(prefix) ? 'P' : omens.has(suffix) ? 'S' : undefined;
}

// ---------- Shared checks and steps ----------

function locked(item: CraftItem): string | null {
  if (item.mirrored) return 'Mirrored items can’t be changed.';
  if (item.sanctified) return 'Sanctified items can’t be changed.';
  if (item.corrupted) return 'Corrupted items can’t be changed.';
  return null;
}

function tooLow(item: CraftItem, minLevel: number): string | null {
  return item.itemLevel < minLevel ? `Needs item level ${minLevel} or higher.` : null;
}

function rarityIs(item: CraftItem, ...allowed: CraftItem['rarity'][]): string | null {
  return allowed.includes(item.rarity) ? null : `Only works on ${allowed.join(' or ')} items.`;
}

/** The first reason not to, or null when there is none. */
function first(...reasons: (string | null | false)[]): string | null {
  return reasons.find((r): r is string => !!r) ?? null;
}

const without = (item: CraftItem, affix: Affix): CraftItem => ({ ...item, affixes: item.affixes.filter((a) => a !== affix) });
const withAffix = (item: CraftItem, affix: Affix): CraftItem => ({ ...item, affixes: sortAffixes([...item.affixes, affix]) });
const swap = (item: CraftItem, old: Affix, affix: Affix): CraftItem => ({
  ...item,
  affixes: item.affixes.map((a) => (a === old ? affix : a)),
});

/** One of these, each as likely as the others. */
const evenly = (mods: readonly CraftMod[]): PoolMod[] => mods.map((mod) => ({ mod, weight: 1, guess: false }));

const removable = (item: CraftItem, side?: Side) => item.affixes.filter((a) => !a.fractured && (!side || a.side === side));

/** Every scenario has something to roll. */
function canRoll(ctx: CraftContext, scenarios: Scenario[]): string | null {
  const works = scenarios.some((s) => s.add && candidates(ctx.pool, s.item, s.add).length > 0);
  return works ? null : 'No modifier left that could be added.';
}

// ---------- Orbs ----------

/** Minimum modifier level of the Greater and Perfect orbs (their tooltips, 1.0.0.5.2). */
const MIN_LEVEL = { small: [0, 44, 70], big: [0, 35, 50] } as const;
const TIER_NAME = ['', 'Greater ', 'Perfect '] as const;
const TIERS: OrbTier[] = [0, 1, 2];

function levelInfo(minLevel: number): string {
  return minLevel ? ` New modifiers are at least level ${minLevel}.` : '';
}

function tiered(name: string, label: string, levels: readonly number[], make: (minLevel: number) => Omit<CraftAction, 'id' | 'label' | 'tab' | 'tier'>): CraftAction[] {
  return TIERS.map((tier) => ({ id: `${TIER_NAME[tier]}${name}`, label, tab: 'orbs', tier, ...make(levels[tier]!) }));
}

const transmutation = tiered('Orb of Transmutation', 'Transmute', MIN_LEVEL.small, (minLevel) => {
  const scenarios = ({ item }: CraftContext): Scenario[] => [{ chance: 1, item: { ...item, rarity: 'Magic' }, add: { count: 1, minLevel } }];
  return {
    info: `Makes a Normal item Magic with one modifier.${levelInfo(minLevel)}`,
    check: (ctx) => first(locked(ctx.item), rarityIs(ctx.item, 'Normal'), tooLow(ctx.item, minLevel)) ?? canRoll(ctx, scenarios(ctx)),
    scenarios,
  };
});

const augmentation = tiered('Orb of Augmentation', 'Augment', MIN_LEVEL.small, (minLevel) => {
  const scenarios = ({ item }: CraftContext): Scenario[] => [{ chance: 1, item, add: { count: 1, minLevel } }];
  return {
    info: `Adds a modifier to a Magic item.${levelInfo(minLevel)}`,
    check: (ctx) =>
      first(
        locked(ctx.item),
        rarityIs(ctx.item, 'Magic'),
        tooLow(ctx.item, minLevel),
        !openSides(ctx.item).length && 'The item already has a prefix and a suffix.',
      ) ?? canRoll(ctx, scenarios(ctx)),
    scenarios,
  };
});

const regal = tiered('Regal Orb', 'Regal', MIN_LEVEL.big, (minLevel) => {
  const scenarios = ({ item }: CraftContext): Scenario[] => [{ chance: 1, item: { ...item, rarity: 'Rare' }, add: { count: 1, minLevel } }];
  return {
    info: `Makes a Magic item Rare and adds a modifier.${levelInfo(minLevel)}`,
    check: (ctx) =>
      first(
        locked(ctx.item),
        rarityIs(ctx.item, 'Magic'),
        magicOnly(ctx.item) && 'Flasks and charms can’t be Rare.',
        tooLow(ctx.item, minLevel),
      ) ?? canRoll(ctx, scenarios(ctx)),
    scenarios,
  };
});

const exalted = tiered('Exalted Orb', 'Exalt', MIN_LEVEL.big, (minLevel) => {
  const scenarios = ({ item, omens }: CraftContext): Scenario[] => {
    const side = sideFrom(omens, 'exaltPrefix', 'exaltSuffix');
    return [{ chance: 1, item, add: { count: omens.has('exaltTwo') ? 2 : 1, minLevel, sides: side && [side] } }];
  };
  return {
    info: `Adds a modifier to a Rare item.${levelInfo(minLevel)}`,
    omens: ['exaltPrefix', 'exaltSuffix', 'exaltTwo'],
    check: (ctx) => {
      const side = sideFrom(ctx.omens, 'exaltPrefix', 'exaltSuffix');
      const open = openSides(ctx.item);
      return (
        first(
          locked(ctx.item),
          rarityIs(ctx.item, 'Rare'),
          tooLow(ctx.item, minLevel),
          !open.length && 'No open prefix or suffix.',
          !!side && !open.includes(side) && `No open ${side === 'P' ? 'prefix' : 'suffix'}.`,
        ) ?? canRoll(ctx, scenarios(ctx))
      );
    },
    scenarios,
  };
});

function chaosTargets({ item, omens }: CraftContext): Affix[] {
  const list = removable(item, sideFrom(omens, 'chaosPrefix', 'chaosSuffix'));
  if (!omens.has('chaosLowest')) return list;
  // A mod the table doesn't know has no level to compare.
  const lowest = Math.min(...list.map((a) => a.mod?.level ?? Infinity));
  const low = list.filter((a) => a.mod?.level === lowest);
  return low.length ? low : list;
}

const chaos = tiered('Chaos Orb', 'Chaos', MIN_LEVEL.big, (minLevel) => {
  const scenarios = (ctx: CraftContext): Scenario[] => {
    const targets = chaosTargets(ctx);
    return targets.map((t) => ({ chance: 1 / targets.length, item: without(ctx.item, t), add: { count: 1, minLevel } }));
  };
  return {
    info: `Removes a random modifier from a Rare item and adds a new one.${levelInfo(minLevel)}`,
    omens: ['chaosPrefix', 'chaosSuffix', 'chaosLowest'],
    check: (ctx) =>
      first(
        locked(ctx.item),
        rarityIs(ctx.item, 'Rare'),
        tooLow(ctx.item, minLevel),
        !chaosTargets(ctx).length && 'No modifier it could remove.',
      ) ?? canRoll(ctx, scenarios(ctx)),
    scenarios,
  };
});

const ALCHEMY_MODS = 4;

const alchemy: CraftAction = {
  id: 'Orb of Alchemy',
  label: 'Alchemy',
  tab: 'orbs',
  info: 'Makes a Normal or Magic item Rare with four new modifiers. The ones it had are lost.',
  check: ({ item }) =>
    first(locked(item), rarityIs(item, 'Normal', 'Magic'), magicOnly(item) && 'Flasks and charms can’t be Rare.'),
  scenarios: ({ item }) => {
    const kept = item.affixes.filter((a) => a.fractured);
    return [{ chance: 1, item: { ...item, rarity: 'Rare', affixes: kept }, add: { count: ALCHEMY_MODS - kept.length } }];
  },
};

function annulTargets({ item, omens }: CraftContext): Affix[] {
  const list = removable(item, sideFrom(omens, 'annulPrefix', 'annulSuffix'));
  return omens.has('annulDesecrated') ? list.filter((a) => a.desecrated) : list;
}

const annulment: CraftAction = {
  id: 'Orb of Annulment',
  label: 'Annul',
  tab: 'orbs',
  info: 'Removes a random modifier.',
  omens: ['annulPrefix', 'annulSuffix', 'annulDesecrated'],
  check: (ctx) =>
    first(locked(ctx.item), rarityIs(ctx.item, 'Magic', 'Rare'), !annulTargets(ctx).length && 'No modifier it could remove.'),
  scenarios: (ctx) => {
    const targets = annulTargets(ctx);
    return targets.map((t) => ({ chance: 1 / targets.length, item: without(ctx.item, t) }));
  },
};

const varies = (lines: string[]) => modRanges({ lines }).some((r) => r.max > r.min);
const canReroll = (a: Affix) => !a.fractured && !!a.mod && varies(a.mod.lines);
const rerollAll = (affixes: Affix[], random: Random) => affixes.map((a) => (canReroll(a) ? { ...a, values: rollValues(a.mod!, random) } : a));
/** Sanctifying multiplies each modifier's values by this much (the game's help text). */
const SANCTIFY = { min: 0.78, max: 1.22 };

const divine: CraftAction = {
  id: 'Divine Orb',
  label: 'Divine',
  tab: 'orbs',
  info: 'Rerolls the values of every modifier within its range.',
  omens: ['divineImplicit', 'divineSanctify'],
  check: ({ item, omens }) => {
    const reason = locked(item) ?? (omens.has('divineSanctify') ? rarityIs(item, 'Rare') : null);
    if (reason || omens.has('divineSanctify')) return reason;
    const implicit = item.implicits.some((i) => varies([i.line]));
    if (omens.has('divineImplicit')) return implicit ? null : 'Its implicit has no range to reroll.';
    return implicit || item.affixes.some(canReroll) ? null : 'Nothing on it has a range to reroll.';
  },
  apply: ({ item, omens }, random) => {
    const implicits = item.implicits.map((i) => ({ ...i, values: rollValues({ lines: [i.line] }, random) }));
    if (omens.has('divineImplicit')) return { item: { ...item, implicits } };
    const affixes = rerollAll(item.affixes, random);
    if (!omens.has('divineSanctify')) return { item: { ...item, implicits, affixes } };
    const scaled = affixes.map((a) => {
      if (!a.mod) return a;
      const factor = SANCTIFY.min + random() * (SANCTIFY.max - SANCTIFY.min);
      const ranges = modRanges(a.mod);
      return { ...a, values: a.values.map((v, i) => Number((v * factor).toFixed(ranges[i]?.decimals ?? 0))) };
    });
    return { item: { ...item, implicits, affixes: scaled, sanctified: true }, note: 'Sanctified: every value moved by up to 22%.' };
  },
};

const canFracture = (a: Affix) => !a.fractured && !a.desecrated && !a.pending;
const FRACTURE_NEEDS = 4;

const fracturing: CraftAction = {
  id: 'Fracturing Orb',
  label: 'Fracture',
  tab: 'orbs',
  info: 'Locks a random modifier on a Rare item with at least four. Desecrated ones don’t count.',
  check: ({ item }) =>
    first(
      locked(item),
      rarityIs(item, 'Rare'),
      item.affixes.some((a) => a.fractured) && 'It already has a fractured modifier.',
      item.affixes.filter(canFracture).length < FRACTURE_NEEDS && 'Needs four modifiers that can be fractured.',
    ),
  apply: ({ item }, random) => {
    const pick = pickOne(item.affixes.filter(canFracture), random);
    return { item: pick ? swap(item, pick, { ...pick, fractured: true }) : item };
  },
};

const vaal: CraftAction = {
  id: 'Vaal Orb',
  label: 'Vaal',
  tab: 'orbs',
  info: 'Corrupts the item: nothing, an enchantment, rerolled values or up to half its modifiers replaced. The real odds aren’t known, so each is equally likely here.',
  check: ({ item }) => locked(item),
  apply: ({ pool, item }, random) => {
    const corrupted: CraftItem = { ...item, corrupted: true };
    const enchants = pool.corrupted.filter((m) => m.level <= item.itemLevel);
    const loose = removable(item);
    const ways = [
      { can: true, run: (): ApplyResult => ({ item: corrupted, note: 'Corrupted, nothing else changed.' }) },
      {
        can: enchants.length > 0,
        run: (): ApplyResult => {
          const mod = pickOne(enchants, random)!;
          const added = mod.lines.map((line) => ({ line, values: rollValues({ lines: [line] }, random) }));
          return { item: { ...corrupted, enchants: [...added, ...item.enchants] }, note: 'Corrupted with an enchantment.' };
        },
      },
      {
        can: item.affixes.some(canReroll),
        run: (): ApplyResult => ({
          item: { ...corrupted, affixes: rerollAll(item.affixes, random) },
          note: 'Corrupted, values rerolled.',
        }),
      },
      {
        can: loose.length > 1,
        run: (): ApplyResult => {
          const count = 1 + Math.floor(random() * Math.floor(loose.length / 2));
          let next: CraftItem = corrupted;
          for (let i = 0; i < count; i++) {
            const gone = pickOne(removable(next).filter((a) => loose.includes(a)), random)!;
            next = runScenario(pool, [{ chance: 1, item: without(next, gone), add: { count: 1 } }], random)!;
          }
          return { item: next, note: `Corrupted, ${count === 1 ? 'one modifier' : `${count} modifiers`} replaced.` };
        },
      },
    ].filter((w) => w.can);
    return pickOne(ways, random)!.run();
  },
};

export const ORBS: CraftAction[] = [...transmutation, ...augmentation, ...regal, alchemy, ...exalted, ...chaos, annulment, divine, fracturing, vaal];

// ---------- Essences and alloys ----------

export type EssenceTier = 'Lesser' | 'Normal' | 'Greater' | 'Perfect' | 'Special';
export const ESSENCE_TIERS: EssenceTier[] = ['Lesser', 'Normal', 'Greater', 'Perfect', 'Special'];

/**
 * An essence's kind. One that comes in a single strength (no Lesser or Greater
 * among `all`) is a corrupted one, used on Rare items like the Perfect ones:
 * Hysteria, the Abyss... A patch's new ones (1.0.1 adds two Sanguar essences)
 * then need no list here. Assumed for those: no such essence so far makes a
 * Magic item Rare.
 */
export function essenceTier(name: string, all: ReadonlyMap<string, unknown>): EssenceTier {
  const tier = /^(Lesser|Greater|Perfect) /.exec(name)?.[1];
  if (tier) return tier as EssenceTier;
  return all.has(`Lesser ${name}`) || all.has(`Greater ${name}`) ? 'Normal' : 'Special';
}

export interface EssenceAction extends CraftAction {
  essence: EssenceTier;
  mod: CraftMod;
  /** What it can add, one at random: nearly always just that one. */
  mods: CraftMod[];
}

const MARK_OF_THE_ABYSS = /Mark of the Abyssal Lord/i;
export const isAbyssMark = (affix: Affix) => !!affix.mod?.lines.some((l) => MARK_OF_THE_ABYSS.test(l));

/** How an essence marks its modifier. The Breach's quality mod is locked on from the start. */
export const essenceFlags = (id: string): Partial<Affix> => ({ crafted: true, ...(/Breach$/.test(id) ? { fractured: true } : {}) });

/** The essences and alloys that work on an item, each with the mod it puts there. Assumed: one that picks an attribute picks none that's there already. */
export function essenceActions(pool: ItemPool): EssenceAction[] {
  return [...pool.essences]
    .filter(([, mod]) => mod.side !== '-')
    .map(([id, mod]) => {
      const essence = essenceTier(id, pool.essences);
      const swaps = essence === 'Perfect' || essence === 'Special';
      const side = mod.side as Side;
      const extra = essenceFlags(id);
      const mods = pool.oneOf.get(id) ?? [mod];
      const fitting = (item: CraftItem) => mods.filter((m) => !m.groups.some((g) => takenGroups(item).has(g)));
      const roll = (item: CraftItem, random: Random) => rollAffix(pickOne(fitting(item), random)!, random, extra);
      const adds = (item: CraftItem) => [evenly(fitting(item))];
      const shared = ({ item }: CraftContext) =>
        first(
          locked(item),
          rarityIs(item, swaps ? 'Rare' : 'Magic'),
          noMoreCrafted(item),
          mod.level > item.itemLevel && `Needs item level ${mod.level} or higher.`,
          !fitting(item).length && 'It already has a modifier of this kind.',
        );
      const label = id.replace(/^(Lesser |Greater |Perfect )?Essence of (the )?/, '').replace(/ Alloy$/, '');
      const base = { id, label, tab: 'essences' as const, essence, mod, mods };
      if (!swaps) {
        return {
          ...base,
          info: `Makes a Magic item Rare and adds ${mods.length > 1 ? 'one of these modifiers' : 'this modifier'}.`,
          check: (ctx) => shared(ctx) ?? first(magicOnly(ctx.item) && 'Flasks and charms can’t be Rare.'),
          scenarios: ({ item }) => [{ chance: 1, item: { ...item, rarity: 'Rare' }, draws: adds(item) }],
          apply: ({ item }, random) => ({ item: withAffix({ ...item, rarity: 'Rare' }, roll(item, random)) }),
        };
      }
      // It has to leave room for its own mod: with that side full, only a mod
      // of that side can go.
      const targets = ({ item, omens }: CraftContext) => {
        const full = countSide(item, side) >= affixLimits(item)[side];
        return removable(item, sideFrom(omens, 'essencePrefix', 'essenceSuffix')).filter((a) => !full || a.side === side);
      };
      const scenarios = (ctx: CraftContext): Scenario[] => {
        const list = targets(ctx);
        return list.map((t) => ({ chance: 1 / list.length, item: without(ctx.item, t), draws: adds(ctx.item) }));
      };
      return {
        ...base,
        info: `Removes a random modifier from a Rare item and adds ${mods.length > 1 ? 'one of these' : 'this one'}.`,
        omens: ['essencePrefix', 'essenceSuffix'],
        check: (ctx) => shared(ctx) ?? first(!targets(ctx).length && 'No modifier it could remove to make room.'),
        scenarios,
        apply: (ctx, random) => ({ item: withAffix(pickWeighted(scenarios(ctx), (s) => s.chance, random)!.item, roll(ctx.item, random)) }),
      };
    });
}

// ---------- Abyss ----------

/** The bones of each kind of item. */
const BONE: Partial<Record<ItemKind, string>> = {
  weapon: 'Jawbone',
  quiver: 'Jawbone',
  armour: 'Rib',
  ring: 'Collarbone',
  amulet: 'Collarbone',
  belt: 'Collarbone',
  jewel: 'Cranium',
};
const GNAWED_MAX_ITEM_LEVEL = 64;
const ANCIENT_MIN_LEVEL = 40;
/** Assumed: "a higher tier" is all the game says about a marked item's desecration. */
const MARK_MIN_LEVEL = 50;
const LORD_KINDS = new Set<ItemKind>(['weapon', 'ring', 'amulet', 'belt']);

/** The omen that brings each lord's modifiers. */
export const LORD_OMEN: Record<AbyssLord, OmenId> = { Ulaman: 'boneUlaman', Amanamu: 'boneAmanamu', Kurgal: 'boneKurgal' };
const LORDS = Object.keys(LORD_OMEN) as AbyssLord[];
const lordFrom = (omens: ReadonlySet<OmenId>) => LORDS.find((lord) => omens.has(LORD_OMEN[lord]));

export function boneActions(itemClass: string): CraftAction[] {
  const kind = itemKind(itemClass);
  const bone = BONE[kind];
  if (!bone) return [];
  // Cranium has only the Preserved kind.
  const grades = kind === 'jewel' ? (['Preserved'] as const) : (['Gnawed', 'Preserved', 'Ancient'] as const);
  return grades.map((grade) => {
    const minLevel = grade === 'Ancient' ? ANCIENT_MIN_LEVEL : 0;
    /** Sides it can go on without removing anything, else the sides it can clear. */
    const sides = ({ item, omens }: CraftContext): Side[] => {
      const wanted = sideFrom(omens, 'bonePrefix', 'boneSuffix');
      const allowed = (['P', 'S'] as const).filter((s) => !wanted || s === wanted);
      const open = openSides(item).filter((s) => allowed.includes(s));
      return open.length ? open : allowed.filter((s) => removable(item, s).length > 0);
    };
    /** The item with its hidden modifier, for each side and each modifier that may have to go. */
    const scenarios = (ctx: CraftContext): Scenario[] => {
      const { item } = ctx;
      const lord = LORD_KINDS.has(kind) ? lordFrom(ctx.omens) : undefined;
      const hidden = (side: Side, level: number): Affix => ({
        side,
        values: [],
        desecrated: true,
        pending: { kind: 'desecrated', minLevel: level, ...(lord ? { lord } : {}) },
      });
      const mark = item.affixes.find(isAbyssMark);
      if (mark) return [{ chance: 1, item: swap(item, mark, hidden(mark.side, Math.max(minLevel, MARK_MIN_LEVEL))) }];
      const on = sides(ctx);
      return on.flatMap((side) => {
        const rooms = countSide(item, side) < affixLimits(item)[side] ? [item] : removable(item, side).map((a) => without(item, a));
        return rooms.map((room) => ({ chance: 1 / on.length / rooms.length, item: withAffix(room, hidden(side, minLevel)) }));
      });
    };
    return {
      id: `${grade} ${bone}`,
      label: grade,
      tab: 'abyss',
      info:
        'Adds a hidden desecrated modifier to a Rare item; pick it from three at the Well of Souls. A full item loses a random modifier first.' +
        (grade === 'Gnawed' ? ` Only up to item level ${GNAWED_MAX_ITEM_LEVEL}.` : '') +
        levelInfo(minLevel),
      omens: ['bonePrefix', 'boneSuffix', ...(LORD_KINDS.has(kind) ? (['boneUlaman', 'boneAmanamu', 'boneKurgal'] as const) : [])],
      check: (ctx) =>
        first(
          locked(ctx.item),
          rarityIs(ctx.item, 'Rare'),
          grade === 'Gnawed' && ctx.item.itemLevel > GNAWED_MAX_ITEM_LEVEL && `Only works up to item level ${GNAWED_MAX_ITEM_LEVEL}.`,
          tooLow(ctx.item, minLevel),
          ctx.item.affixes.some((a) => a.desecrated) && 'It already has a desecrated modifier.',
          !ctx.item.affixes.some(isAbyssMark) && !sides(ctx).length && 'No room, and nothing it could remove.',
        ),
      scenarios,
      apply: (ctx, random) => ({ item: pickWeighted(scenarios(ctx), (s) => s.chance, random)!.item }),
    } satisfies CraftAction;
  });
}

export const WELL_CHOICES = 3;
/**
 * Assumed: how often a desecrated-only mod is offered next to the ordinary
 * ones. Nobody publishes a weight for them; this is about what one middling
 * tier of an ordinary stat weighs.
 */
const DESECRATED_WEIGHT = 1000;

export const hiddenOn = (item: CraftItem): Affix | undefined => item.affixes.find((a) => a.pending?.kind === 'desecrated');

/** What the Well of Souls can offer for the item's hidden modifier. */
export interface WellOffers {
  ordinary: PoolMod[];
  /** The ones only the Well has. */
  desecrated: PoolMod[];
  /** Whose modifier is sure to be among them (the omens of the three lords). */
  lord?: AbyssLord;
}

export function wellOffers(pool: ItemPool, item: CraftItem): WellOffers {
  const hidden = hiddenOn(item);
  if (!hidden) return { ordinary: [], desecrated: [] };
  const { minLevel, lord } = hidden.pending!;
  const rest = without(item, hidden);
  const taken = takenGroups(rest);
  const special = pool.desecrated.filter((m) => m.side === hidden.side && m.level <= item.itemLevel && !m.groups.some((g) => taken.has(g)));
  return {
    ordinary: candidates(pool, rest, { minLevel, sides: [hidden.side] }),
    desecrated: special.map((mod) => ({ mod, weight: DESECRATED_WEIGHT, guess: true })),
    ...(lord ? { lord } : {}),
  };
}

/** The modifiers the Well of Souls offers for the item's hidden one. */
export function wellChoices({ pool, item }: CraftContext, random: Random): Affix[] {
  const { ordinary, desecrated, lord } = wellOffers(pool, item);
  let offers = [...ordinary, ...desecrated];
  const out: Affix[] = [];
  const offer = (list: typeof offers) => {
    const pick = pickWeighted(list, (o) => o.weight, random);
    if (!pick) return;
    out.push(rollAffix(pick.mod, random, { desecrated: true }));
    offers = offers.filter((o) => !o.mod.groups.some((g) => pick.mod.groups.includes(g)));
  };
  if (lord) offer(offers.filter((o) => o.mod.lord === lord));
  while (out.length < WELL_CHOICES && offers.length) offer(offers);
  return out;
}

export function takeWellChoice(item: CraftItem, choice: Affix): CraftItem {
  const hidden = hiddenOn(item);
  return hidden ? swap(item, hidden, choice) : item;
}

// ---------- Forgemarks ----------

export const FORGEMARKS: [ItemKind[], [string, string, string] | [string]][] = [
  [['weapon', 'quiver'], ['Crimson Iron', 'Sanguine Iron', 'Sovereign Iron']],
  [['armour', 'belt'], ['Scarlet Hide', 'Incurable Hide', 'Undying Hide']],
  [['ring', 'amulet'], ['Vermilion Gold', 'Auric Gold', 'Eternal Gold']],
  [['jewel'], ['Raw Bloodstone']],
];

/**
 * Bloodvials, the items they work on, and the conqueror tag their mods carry.
 * Read off the mod table: all ring mods are Maraketh and all belt mods Vampire,
 * and amulets, which take both vials, have some of each.
 */
const BLOODVIALS: [string, ItemKind[], string?][] = [
  ['Bloodvial of Komaki', ['weapon']],
  ['Bloodvial of Eldra', ['armour']],
  ['Bloodvial of Rithva', ['ring', 'amulet'], 'conquerors_maraketh_mod'],
  ['Bloodvial of Sevira', ['amulet', 'belt'], 'conquerors_vampire_mod'],
];

function markAction(id: string, label: string, info: string, pending: Pending, suffixOnly: boolean): CraftAction {
  const target = (a: Affix) => !a.fractured && !a.pending && (!suffixOnly || a.side === 'S');
  return {
    id,
    label,
    tab: 'forge',
    info,
    target,
    check: ({ item }) =>
      first(
        locked(item),
        rarityIs(item, 'Magic', 'Rare'),
        item.affixes.some((a) => a.fractured) && 'Items with a fractured modifier can’t be marked.',
        pending.kind === 'bloodmark' && item.affixes.some((a) => a.pending?.kind === 'bloodmark') && 'It already has a Bloodmark.',
        !item.affixes.some(target) && `No ${suffixOnly ? 'suffix' : 'modifier'} to mark.`,
      ),
    apply: ({ item }, _random, chosen) => ({
      item: chosen ? swap(item, chosen, { side: chosen.side, values: [], pending }) : item,
    }),
  };
}

const bloodforgedFor = (pool: ItemPool, pending: Pending) =>
  pool.bloodforged.filter((m) => !pending.tag || m.tags?.includes(pending.tag));

const isMark = (a: Affix) => a.pending?.kind === 'forgemark' || a.pending?.kind === 'bloodmark';

/** What a mark on the item can turn into. */
function markBecomes(pool: ItemPool, item: CraftItem, mark: Affix): PoolMod[] {
  const { kind, minLevel } = mark.pending!;
  const rest = without(item, mark);
  if (kind !== 'bloodmark') return candidates(pool, rest, { minLevel, sides: [mark.side] });
  const taken = takenGroups(rest);
  return evenly(bloodforgedFor(pool, mark.pending!).filter((m) => m.level <= item.itemLevel && !m.groups.some((g) => taken.has(g))));
}

const reforge: CraftAction = {
  id: 'Reforging Bench',
  label: 'Reforge',
  tab: 'forge',
  free: true,
  info: 'Turns every mark into a new fractured modifier.',
  check: ({ item }) => first(locked(item), !item.affixes.some(isMark) && 'Mark a modifier first.'),
  scenarios: ({ pool, item }) => [{ chance: 1, item, draws: item.affixes.filter(isMark).map((mark) => markBecomes(pool, item, mark)) }],
  apply: ({ pool, item }, random) => {
    let next = item;
    for (const mark of item.affixes.filter(isMark)) {
      const mod = pickWeighted(markBecomes(pool, next, mark), (c) => c.weight, random)?.mod;
      const bloodforged = mark.pending!.kind === 'bloodmark';
      next = mod ? swap(next, mark, rollAffix(mod, random, { fractured: true, ...(bloodforged ? { bloodforged } : {}) })) : without(next, mark);
    }
    return { item: next };
  },
};

export function forgeActions(pool: ItemPool, itemClass: string): CraftAction[] {
  const kind = itemKind(itemClass);
  const marks = (FORGEMARKS.find(([kinds]) => kinds.includes(kind))?.[1] ?? []).map((id, tier) =>
    markAction(
      id,
      id,
      `Swaps a modifier you choose for a Forgemark, which becomes a random fractured one when reforged.${levelInfo(MIN_LEVEL.big[tier]!)}`,
      { kind: 'forgemark', minLevel: MIN_LEVEL.big[tier]! },
      false,
    ),
  );
  if (!marks.length) return [];
  const vials = BLOODVIALS.filter(([, kinds]) => kinds.includes(kind) && pool.bloodforged.length > 0).map(([id, , tag]) =>
    markAction(
      id,
      id.replace('Bloodvial of ', ''),
      'Swaps a suffix you choose for a Bloodmark, which becomes a random Bloodforged one when reforged. One per item.',
      { kind: 'bloodmark', minLevel: 0, ...(tag ? { tag } : {}) },
      true,
    ),
  );
  return [...marks, ...vials, reforge];
}

// ---------- Runes ----------

/** What each rune lets happen, for the player. */
function runeInfo({ id, line, replaceable }: CraftRune, pool: ItemPool): string {
  const more = pool.runes.get(id);
  const what = more
    ? `Goes in a socket and lets the item roll ${more.length} more modifiers (${line.replace(/^Can roll | modifiers$/g, '')}).`
    : id === EXTRA_SUFFIX
      ? 'Goes in a socket and makes room for a fourth suffix on a Rare item.'
      : 'Goes in a socket and lets the item have a second crafted modifier, from an essence or an alloy.';
  return `${what} ${replaceable ? 'It can’t be taken out, but another rune can take its place.' : 'It stays in the item for good.'}`;
}

const addSocket: CraftAction = {
  id: ADDS_SOCKET,
  label: 'Add a socket',
  tab: 'runes',
  info: 'Adds a socket for a rune.',
  check: ({ item }) => first(locked(item), socketsOf(item) >= usualSockets(item) && 'It has all the sockets an orb can add.'),
  apply: ({ item }) => ({ item: { ...item, sockets: socketsOf(item) + 1 }, note: `Now ${socketsOf(item) + 1} ${socketsOf(item) ? 'sockets' : 'socket'}.` }),
};

/** The Artificer's Orb and the runes that change what can be crafted on an item. None for the kinds without sockets. */
export function runeActions(pool: ItemPool, item: Pick<CraftItem, 'base' | 'itemClass'>): CraftAction[] {
  const runes = runesFor(pool, item).map(
    (rune): CraftAction => ({
      id: rune.id,
      label: rune.label,
      tab: 'runes',
      info: runeInfo(rune, pool),
      check: ({ item }) =>
        first(
          locked(item),
          runesOn(item).includes(rune.id) && 'An item can only have one of these.',
          !roomForRune(item) &&
            (socketsOf(item) < usualSockets(item) ? `No empty socket. An ${ADDS_SOCKET} adds one.` : socketsOf(item) ? 'Every socket has a rune in it that stays.' : 'It has no socket.'),
        ),
      apply: ({ item }) => {
        const full = !emptySockets(item);
        const { item: next, gone } = socketRune(item, rune.id);
        return { item: next, note: `${rune.line}.${full && gone ? ` It took the place of ${gone.rune || 'the rune that was there'}.` : ''}` };
      },
    }),
  );
  return runes.length ? [addSocket, ...runes] : [];
}

// ---------- Using one ----------

export function useAction(action: CraftAction, ctx: CraftContext, random: Random, target?: Affix): ApplyResult {
  if (action.apply) return action.apply(ctx, random, target);
  return { item: (action.scenarios && runScenario(ctx.pool, action.scenarios(ctx), random)) ?? ctx.item };
}

/** The omens that are on and change this currency: they're used up with it. */
export function omensUsed(action: CraftAction, omens: ReadonlySet<OmenId>): Omen[] {
  return (action.omens ?? []).filter((id) => omens.has(id)).map(omen);
}
