/**
 * The rooms of Atziri's Temple and how they join up, as of 1.0.
 *
 * Sources: the rooms, tiers and upgrades are poe2db's room table
 * (https://poe2db.tw/us/Atziris_Temple); which rooms open into each other, and
 * the limits on attaching a second upgrader, are what players have measured,
 * checked against a real temple console (test/temple.test.ts: every doorway
 * and every tier on it comes out as these rules say). Check them again after a
 * patch that touches the temple.
 */

/** Rooms the player is dealt as cards, or gets when two of them meet. */
export const ROOM_IDS = [
  'garrison',
  'commander',
  'armoury',
  'smithy',
  'golem',
  'generator',
  'spymaster',
  'legion',
  'synthflesh',
  'surgeon',
  'transcendent',
  'alchemy',
  'thaumaturge',
  'corruption',
  'sacrificial',
  'vault',
] as const;
export type RoomId = (typeof ROOM_IDS)[number];

/** Rooms the game places itself: bosses, the way to Atziri, and the Architect's Restricted Rooms. */
export const SPECIAL_IDS = [
  'architect',
  'atziri',
  'access',
  'reward-currency',
  'reward-gem',
  'reward-socketable',
  'reward-tablet',
  'reward-unique',
  'reward-extract',
  'biome-water',
  'biome-mountain',
  'biome-grass',
  'biome-forest',
  'biome-swamp',
  'biome-desert',
] as const;
export type SpecialId = (typeof SPECIAL_IDS)[number];

export type TileId = RoomId | SpecialId | 'path';

export interface RoomInfo {
  /** The room's kind, as the game's cards group it. */
  name: string;
  /** Its name at each tier, from tier 1 (Legion and Transcendent Barracks start at 2). */
  tiers: readonly string[];
  /** The game's icon (IconX.webp on poe2db). */
  icon: string;
  /** Neighbours that raise its tier, each kind once unless `up to` says more. */
  upgradedBy: Partial<Record<RoomId, number>>;
  /** Tiers it can gain from Generators through powered Paths. */
  power?: number;
  startTier?: number;
}

export const ROOMS: Record<RoomId, RoomInfo> = {
  garrison: { name: 'Garrison', tiers: ['Guardhouse', 'Barracks', 'Hall of War', 'Warrior Assembly'], icon: 'Garrison', upgradedBy: { commander: 1, armoury: 1 } },
  commander: {
    name: 'Commander',
    tiers: ["Commander's Chamber", "Commander's Hall", "Commander's Headquarters", "Commander's Station"],
    icon: 'Commander',
    upgradedBy: { garrison: 3, transcendent: 3 },
  },
  armoury: { name: 'Armoury', tiers: ['Depot', 'Arsenal', 'Gallery', 'Royal Reserves'], icon: 'Armoury', upgradedBy: { smithy: 1, alchemy: 1 } },
  smithy: { name: 'Smithy', tiers: ['Bronzeworks', 'Chamber of Iron', 'Golden Forge', 'Immaculate Forge'], icon: 'Smithy', upgradedBy: { golem: 1 }, power: 1 },
  golem: { name: 'Golem Works', tiers: ['Workshop', 'Automaton Lab', 'Stone Legion', 'Precision of Science'], icon: 'GolemWorks', upgradedBy: {}, power: 2 },
  generator: {
    name: 'Generator',
    tiers: ['Dynamo', 'Shrine of Empowerment', 'Solar Nexus', 'Infinite Horizon'],
    icon: 'Generator',
    upgradedBy: { thaumaturge: 1, sacrificial: 1 },
  },
  spymaster: { name: 'Spymaster', tiers: ["Spymaster's Study", 'Hall of Shadows', 'Omnipresent Panopticon', 'Espionage Core'], icon: 'ViperSpymaster', upgradedBy: {} },
  legion: {
    name: 'Legion Barracks',
    tiers: ["Viper's Loyals", "Viper's Loyals", 'Elite Legion', 'Unmatched Legionnaires'],
    icon: 'ViperLegionBarracks',
    upgradedBy: { armoury: 1 },
    startTier: 2,
  },
  synthflesh: {
    name: 'Synthflesh Lab',
    tiers: ['Prosthetic Research', 'Synthflesh Sanctum', 'Crucible of Transcendence', 'Supremacy of Function'],
    icon: 'Synthflesh',
    upgradedBy: { surgeon: 1 },
    power: 1,
  },
  surgeon: { name: 'Flesh Surgeon', tiers: ["Surgeon's Ward", "Surgeon's Theatre", "Surgeon's Symphony", 'Surgical Glory'], icon: 'FleshSurgeon', upgradedBy: { synthflesh: 1 } },
  transcendent: {
    name: 'Transcendent Barracks',
    tiers: ['Steelflesh Quarters', 'Steelflesh Quarters', 'Collective Legion', 'Chamber of the Perfected'],
    icon: 'TranscendentBarracks',
    upgradedBy: { synthflesh: 0 },
    power: 1,
    startTier: 2,
  },
  alchemy: { name: 'Alchemy Lab', tiers: ['Chamber of Souls', 'Core Machinarium', 'Grand Phylactory', 'Decorous Phylactory'], icon: 'AlchemyLab', upgradedBy: { thaumaturge: 2 } },
  thaumaturge: {
    name: 'Thaumaturge',
    tiers: ["Thaumaturge's Laboratory", "Thaumaturge's Cuttery", "Thaumaturge's Cathedral", "Thaumaturge's Culmination"],
    icon: 'Thaumaturge',
    upgradedBy: { sacrificial: 1 },
  },
  corruption: {
    name: 'Corruption Chamber',
    tiers: ['Crimson Hall', 'Catalyst of Corruption', 'Locus of Corruption', 'Rapture of Corruption'],
    icon: 'Corruption',
    upgradedBy: { thaumaturge: 1, sacrificial: 1 },
  },
  sacrificial: { name: 'Sacrificial Chamber', tiers: ['Altar of Sacrifice', 'Hall of Offerings', 'Apex of Oblation', 'Empyrean of Blood'], icon: 'SacrificialChamber', upgradedBy: {} },
  vault: { name: 'Sealed Vault', tiers: ['Sealed Vault'], icon: 'Vault', upgradedBy: {} },
};

export const SPECIALS: Record<SpecialId, { name: string; icon: string }> = {
  architect: { name: "Architect's Chamber", icon: 'Architect' },
  atziri: { name: "Atziri's Chamber", icon: 'Atziri' },
  access: { name: 'Royal Access Chamber', icon: 'AccessChamber' },
  'reward-currency': { name: "Kishara's Vault", icon: 'RewardCurrency' },
  'reward-gem': { name: 'Vault of Reverence', icon: 'RewardGem' },
  'reward-socketable': { name: "Jiquani's Vault", icon: 'RewardSocketable' },
  'reward-tablet': { name: 'Tablet Research Vault', icon: 'RewardTablet' },
  'reward-unique': { name: 'Ancient Reliquary Vault', icon: 'RewardUnique' },
  'reward-extract': { name: 'Extraction Chamber', icon: 'RewardExtract' },
  'biome-water': { name: 'Terraforming Research: Water', icon: 'BiomeWater' },
  'biome-mountain': { name: 'Terraforming Research: Mountain', icon: 'BiomeMountain' },
  'biome-grass': { name: 'Terraforming Research: Grass', icon: 'BiomeGrass' },
  'biome-forest': { name: 'Terraforming Research: Forest', icon: 'BiomeForest' },
  'biome-swamp': { name: 'Terraforming Research: Swamp', icon: 'BiomeSwamp' },
  'biome-desert': { name: 'Terraforming Research: Desert', icon: 'BiomeDesert' },
};

export const ICONS = 'https://cdn.poe2db.tw/image/Art/2DArt/UIImages/InGame/Incursion2/';

export function isRoom(id: TileId): id is RoomId {
  return Object.hasOwn(ROOMS, id);
}

export function isSpecial(id: TileId): id is SpecialId {
  return Object.hasOwn(SPECIALS, id);
}

/** A Restricted Room from the Architect's console: it goes once it could be reached. */
export function isRestricted(id: TileId): boolean {
  return isSpecial(id) && id !== 'architect' && id !== 'atziri';
}

export function tileName(id: TileId): string {
  return id === 'path' ? 'Path' : isRoom(id) ? ROOMS[id].name : SPECIALS[id].name;
}

export function tileIcon(id: TileId): string | undefined {
  if (id === 'path') return undefined;
  return `${ICONS}RoomIcons/Icon${isRoom(id) ? ROOMS[id].icon : SPECIALS[id].icon}.webp`;
}

/** Rooms that turn a Garrison beside them into another room. */
export const CONVERTS: Partial<Record<RoomId, RoomId>> = { spymaster: 'legion', synthflesh: 'transcendent' };

/** Pairs that open into each other: one upgrades or changes the other. */
const PAIRS: readonly [RoomId, RoomId][] = [
  ['garrison', 'commander'],
  ['garrison', 'armoury'],
  ['garrison', 'spymaster'],
  ['garrison', 'synthflesh'],
  ['commander', 'transcendent'],
  ['armoury', 'smithy'],
  ['armoury', 'alchemy'],
  ['armoury', 'legion'],
  ['smithy', 'golem'],
  ['generator', 'thaumaturge'],
  ['generator', 'sacrificial'],
  ['legion', 'spymaster'],
  ['legion', 'synthflesh'],
  ['transcendent', 'synthflesh'],
  ['synthflesh', 'surgeon'],
  ['alchemy', 'thaumaturge'],
  ['thaumaturge', 'sacrificial'],
  ['corruption', 'thaumaturge'],
  ['corruption', 'sacrificial'],
];

const LINKS: Record<string, Set<string>> = {};
for (const [a, b] of PAIRS) {
  (LINKS[a] ??= new Set()).add(b);
  (LINKS[b] ??= new Set()).add(a);
}

/** Whether two tiles side by side open into each other. Paths and the game's own rooms open into anything. */
export function linked(a: TileId, b: TileId): boolean {
  if (a === 'path' || b === 'path' || isSpecial(a) || isSpecial(b)) return true;
  return LINKS[a]?.has(b) ?? false;
}

/**
 * How many rooms of one kind a room takes before the game stops lighting up
 * the squares beside it for another: a Smithy with a Golem Works won't take a
 * second one, though one already attached elsewhere may end up beside it.
 */
export const ATTACH_LIMIT: Partial<Record<RoomId, Partial<Record<RoomId, number>>>> = {
  smithy: { golem: 1 },
  corruption: { thaumaturge: 1 },
  alchemy: { thaumaturge: 2 },
  garrison: { commander: 1 },
  legion: { spymaster: 1 },
  transcendent: { synthflesh: 1 },
};
