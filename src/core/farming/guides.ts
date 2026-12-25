/**
 * The money making guides, as a tier list. Item names are exact in-game
 * names: the window looks up their art, Currency Exchange price and trade id
 * by name, and test/farming.test.ts checks every name against the live item
 * list and every Atlas pick against the 1.0 trees (atlas-tree.json).
 *
 * Checked 22 Dec 2026, eleven days into PoE2 1.0 (league "Conquerors of
 * Wraeclast"). Ranks follow ConquestCapped's 1.0 farming tier list (13 Dec).
 * Set-ups, trees and masters come from the 1.0 guides each guide cites
 * (maxroll and ConquestCapped); a plan from an older guide says so in its
 * note. The words are our own: keep them short, the page is meant to be
 * read at a glance.
 */
import type { AtlasPlan, FarmGuide, GuideStep, MasterPlan, RankInfo, Ratings, Situation, TradeLinkSpec, Variant } from './types';

export const GUIDES_CHECKED = '22 Dec 2026';

export const RANKS: RankInfo[] = [
  { id: 'S', name: 'S tier', blurb: 'The best money for the time in 1.0 right now.' },
  { id: 'A', name: 'A tier', blurb: 'Strong, with a catch: a strong build, or luck.' },
  { id: 'B', name: 'B tier', blurb: 'Good for fast builds, or for players who know the mechanic.' },
  { id: 'C', name: 'C tier', blurb: 'Works, but slower to set up or worth more later in the league.' },
  { id: 'extra', name: 'Market and extras', blurb: 'Not farms: money you can make beside any of them.' },
];

/** Trade stat ids (explicit) the tablet searches use. Checked against /api/trade2/data/stats, 19 Dec 2026. */
const STAT = {
  extraRandomMod: 'explicit.stat_588512487',
  rareMonsters: 'explicit.stat_3793155082',
  rogueExile: 'explicit.stat_3550168289',
  monsterRarity: 'explicit.stat_4142653832',
  mapRarity: 'explicit.stat_2306002879',
  abyssDepthsChance: 'explicit.stat_2722831300',
  abyssFourMore: 'explicit.stat_2890355696',
  abyssPitRewards: 'explicit.stat_4256531808',
  breachRareWhenStabilised: 'explicit.stat_3762913035',
  deliriumUniqueBosses: 'explicit.stat_3962960008',
  ritualOmenChance: 'explicit.stat_4219853180',
  ritualExtraReroll: 'explicit.stat_120737942',
  expeditionLogbooks: 'explicit.stat_1083387327',
  bossWaystones: 'explicit.stat_1457896329',
} as const;

// ------------------------------------------------------------------ sources

const CC_TIERS = { label: 'Farming tier list, 13 Dec 2026 (ConquestCapped)', url: 'https://conquestcapped.com/guides/path-of-exile-2/farming-tier-list/' };
const NINJA = { label: 'Live prices: poe.ninja Currency Exchange', url: 'https://poe.ninja/poe2/economy' };
const PATCH_NOTES = { label: 'PoE2 1.0.0 patch notes summary (ConquestCapped)', url: 'https://conquestcapped.com/guides/path-of-exile-2/patch-notes-1-0/' };
const MAXROLL_ABYSS = {
  label: 'Abyss Omen/Currency Farming, 19 Dec 2026 (maxroll)',
  url: 'https://maxroll.gg/poe2/currency/200-delirium-abyss-farming-strategy',
};
const MAXROLL_CHESTS = { label: 'Abyssal Chest Farming (maxroll)', url: 'https://maxroll.gg/poe2/currency/abyssal-chest-farming' };
const MAXROLL_DELIRIUM = { label: 'Delirium Boss Rush (maxroll)', url: 'https://maxroll.gg/poe2/currency/delirium-boss-rush' };
const MAXROLL_BREACH = { label: 'Breach Rare Monster Farming (maxroll)', url: 'https://maxroll.gg/poe2/currency/breach-rare-monster-farming-strategy' };
const FUBGUN = { label: 'Fubgun Atlas Tree and Strats for 1.0, 21 Dec 2026 (Mobalytics)', url: 'https://mobalytics.gg/poe-2/atlas-trees/fubgun-atlas-tree-strats' };
const RAIDRELAY_EXPEDITION = { label: 'Grand Expedition farming 1.0, 21 Dec 2026 (RaidRelay)', url: 'https://raidrelay.com/poe-2-grand-expedition-farming' };
const CC_EXPEDITION = { label: 'Expedition farming and Atlas (ConquestCapped)', url: 'https://conquestcapped.com/guides/path-of-exile-2/expedition-farming-atlas/' };
const CC_BOSSES = { label: 'Boss rush farming (ConquestCapped)', url: 'https://conquestcapped.com/guides/path-of-exile-2/boss-rush-farming/' };
const CC_RITUAL = { label: 'Ritual farming (ConquestCapped)', url: 'https://conquestcapped.com/guides/path-of-exile-2/ritual-farming/' };
const CC_CHAOS = { label: 'Trial of Chaos farming, 12 Dec 2026 (ConquestCapped)', url: 'https://conquestcapped.com/guides/path-of-exile-2/trial-of-chaos-farming/' };
const CC_SEKHEMAS = { label: 'Trial of the Sekhemas farming, 12 Dec 2026 (ConquestCapped)', url: 'https://conquestcapped.com/guides/path-of-exile-2/sekhemas-rewards-farming/' };
const CC_TEMPLE = { label: 'Temple farming (ConquestCapped)', url: 'https://conquestcapped.com/guides/path-of-exile-2/temple-farming/' };
const CC_EARLY = { label: 'Early currency farm (ConquestCapped)', url: 'https://conquestcapped.com/guides/path-of-exile-2/early-currency-farm/' };
const SCORPIUS = { label: 'All Mechanics Farming Strategy, 0.5.5 (Mobalytics)', url: 'https://mobalytics.gg/poe-2/atlas-trees/all-mechanics-farming-strategy' };

// ------------------------------------------------------------ Atlas masters

/** maxroll's four Hilda picks for the Abyss strategy (their planner, 22 Dec 2026). */
const HILDA: MasterPlan = {
  name: 'Hilda',
  passives: [
    { name: 'Breeding Season', text: 'More rare monsters, with more modifiers.' },
    { name: 'Soul Eaters', text: 'Map bosses grow with every monster you kill first.' },
    { name: 'Ancient Inscriptions', text: 'Run four different tablet types: 32% increased tablet effect.' },
    { name: 'Claimed Territories', text: 'Your Overlord passives often add twice the content.' },
  ],
};

// The farm guides name only a farm's key master passives (maxroll and ConquestCapped,
// Dec 2026). A player has four points, so the rest go to the master's picks that help any
// mapping farm with the same set-up, read from the game's passive texts and the 1.0 master
// tier lists (aoeah, 18 Dec 2026): every farm spends all four (test/farming.test.ts).
type MasterPick = MasterPlan['passives'][number];
const STITCH: MasterPick = { name: 'Stitch the Flesh', text: 'One more revive in your maps.' };
const EVOLUTION: MasterPick = { name: 'Evolutionary Pressure', text: 'More item rarity for every mod on the map; rares roll more mods.' };
const CALIBRATION: MasterPick = { name: 'Improved Calibration', text: "The waystone's prefixes or its suffixes get 25% more effect." };
const HIDDEN_PATTERNS: MasterPick = { name: 'Hidden Patterns', text: 'A 10% chance on map completion to open nearby maps.' };
const PARTIAL: MasterPick = { name: 'Partial Translations', text: 'Tablets roll 0 to 40% more effect.' };
const MISSIONS: MasterPick = { name: 'Unexpected Missions', text: 'Corrupted waystones open maps with an extra random modifier.' };
const LONG_DAYS: MasterPick = { name: 'Long Days', text: '20% more chance of random extra content in your maps.' };
const APPRAISAL: MasterPick = { name: 'Keen Appraisal', text: '50% more Exceptional items, the bases crafters buy.' };
const HISTORIES: MasterPick = { name: 'Untold Histories', text: 'Lineage Supports drop 35% more often (pinnacle bosses get tougher).' };

/** Doryani for plain mapping: waystone mods hit harder, more maps open up. */
const DORYANI_MAPS: MasterPlan = { name: 'Doryani', passives: [CALIBRATION, EVOLUTION, HIDDEN_PATTERNS, STITCH] };
/** Jado for farms built on tablets, maxroll's Partial Translations first. */
const JADO_TABLETS: MasterPlan = { name: 'Jado', passives: [PARTIAL, LONG_DAYS, APPRAISAL, HISTORIES] };
/** The same, for corrupted waystones: Unexpected Missions adds a mod to each. */
const JADO_CORRUPTED: MasterPlan = { name: 'Jado', passives: [PARTIAL, MISSIONS, LONG_DAYS, APPRAISAL] };

// ---------------------------------------------------------------- tablet mods

const MUST_200 = ['Map has 1 additional random Modifier', 'Map has 25-35% increased number of Rare Monsters'];
const NICE_200 = ['Monsters have increased Effectiveness', 'Increased Monster Rarity', 'Increased Item Rarity', 'Increased Pack Size'];
const SEARCH_200 = (type: string) => ({ type, stats: [{ id: STAT.extraRandomMod }, { id: STAT.rareMonsters }] });

/**
 * maxroll's levelling path for the main Atlas tree (Abyss Omen farming, 19 Dec
 * 2026): every node, in order, with the choice to make on each choice node.
 * The key picks are the ones the strategy needs.
 */
const MAIN_ABYSS_PATH = [
  'Scattered Relics', 'Treasured Caches', 'Bardiyan Craftsmanship', 'Craftsman\'s Creed: Strength of Arm', 'Seasonal Blessing',
  'Divined Blessing: Seeking Shrine', 'Delwyn\'s Tracking', 'Light of the Draíocht', 'Eons of Escalation', 'Multi-Dimensional Lattice',
  'Edict\'s Aftermath', 'Serle\'s Legacy', 'Energised Runes', 'Blood on the Stones: Guardians', 'Essence Dowsing: Abrasion',
  'Fellow Outcasts', 'Dressed in Fineries', 'Well-equipped Opponents: Strength', 'Eons of Domination', 'Eons of Contamination',
  'Mountain Adept', 'Adaptive Biology', 'Water Adept', 'Grass Adept', 'Desert Adept', 'Mutating Monsters', 'Swamp Adept', 'Forest Adept',
  'The Journey Ahead: Rarity', 'Nemesis Rising: Additional Rare Monster', 'Evolving Throngs: Swarm', 'Verdant Growth',
  'Shattered Questions', 'Greater Gifts', 'Irregular Stones', 'Distant Origins', 'Uncommon Alliances', 'Crystalline Overgrowth',
  'Mysteries of Silence', 'Crystalline Patterns: Battle', 'Viridi\'s Sacrifice', 'On the Wind: Speed', 'Curious Spirits',
  'Fabled Showdown: Favour the Hero', 'Symbiotic Strongboxes', 'Overlord\'s Domain: Rogue Exile', 'The Chosen Path: Rogue Exiles',
  'Overlord\'s Influence: Shrine', 'Cataclysm\'s Wake', 'Heart of Corruption: Rogue Exiles', 'Environment of the Exceptional',
  'Healing the Land', 'Gift of the Cleansed: Shrines', 'Grass Mastery: Effectiveness', 'Water Mastery: Currency',
  'Mountain Mastery: Rarity', 'Civil Turmoil', 'Spires of the Precursors', 'Gathered Masses', 'Adversary\'s Hoard',
  'Matriarch\'s Power', 'Divine Power', 'Patriarch\'s Power', 'Famous Locals', 'Lord of the Runes', 'Intensifying Energies',
  'Civil Contentment', 'Precursor Influence', 'Forest Mastery: Rare Monsters', 'Swamp Mastery: Chaos',
  'Desert Mastery: Effectiveness', 'History of the Precursors: Cartography', 'Spirit-Touched Spoils', 'Sacred Sap: Purified',
  'Corrupted Lattices: Duplication', 'History of the Vaal: Reign of the First Queen', 'History of the Ezomytes: Eastern Phaaryl',
  'History of the Faridun: Vastiri Woes', 'Unseen Rivers: Primal', 'Legendary Duels: Renowned Jewelry',
];
const MAIN_ABYSS_KEYS: Record<string, string> = {
  'Nemesis Rising: Additional Rare Monster': 'one more rare in every pack',
  'Overlord\'s Domain: Rogue Exile': 'more Rogue Exiles',
  'The Chosen Path: Rogue Exiles': 'more Rogue Exiles',
  'Heart of Corruption: Rogue Exiles': 'more Rogue Exiles',
  'History of the Precursors: Cartography': 'a 4th tablet on City maps (tablets 25% weaker)',
  'History of the Vaal: Reign of the First Queen': 'Vaal Cities count as Forest too',
  'History of the Ezomytes: Eastern Phaaryl': 'Ezomyte Cities count as Grass too',
  'History of the Faridun: Vastiri Woes': 'Faridun Cities count as Desert too',
};
const mainAbyssTree = (note: string) => ({
  tree: 'Atlas tree',
  subtree: 'Main' as const,
  note,
  nodes: MAIN_ABYSS_PATH.map((name) => (MAIN_ABYSS_KEYS[name] ? { name, key: true, why: MAIN_ABYSS_KEYS[name] } : { name })),
});
/** ConquestCapped's Ritual tree, in the order to take it; Royal Lenience left out on purpose. */
const RITUAL_TREE: AtlasPlan = {
  tree: 'Ritual tree',
  subtree: 'Ritual',
  note: 'ConquestCapped\'s order; skip Royal Lenience',
  nodes: [
    { name: 'Reborn in Shadow', why: 'more magic and rare revives: more tribute' },
    { name: 'Bring Forth the Unseen' },
    { name: 'Royal Tithe', why: 'towards an Audience with the King' },
    { name: 'Hour of the Nameless', key: true, why: 'the Rite can offer valuable uniques' },
    { name: 'Ongoing Chants', why: 'the Rite lasts one more map' },
    { name: 'Umbral Gathering' },
    { name: 'Tempting Offers', key: true, why: 'an extra reroll' },
    { name: 'Traveller\'s Woe: Tainted', key: true, why: 'Tainted rituals: belts, charms, flasks' },
    { name: 'Spreading Darkness', key: true },
    { name: 'Mysterious Rites', why: 'the Queen\'s Ritual, with more omens' },
    { name: 'Invigorated Sacrifices: Contrition', why: 'more Favours' },
    { name: 'Prayer and Pledge' },
    { name: 'Patient Devotion', why: 'cheaper deferring' },
    { name: 'Magnanimous Offerings', why: 'free rerolls' },
    { name: 'From the Mists' },
    { name: 'Between Two Worlds' },
    { name: 'Ancient Enmities' },
  ],
};

const ABYSS_TREE_OMENS = {
  tree: 'Abyss tree',
  subtree: 'Abyss' as const,
  note: 'maxroll\'s levelling path: the full 35 points',
  nodes: [
    { name: 'Strange Aversions' },
    { name: 'Rotting Bones' },
    { name: 'Vile Treasures: Omens', key: true, why: 'Abyssal items lean to omens' },
    { name: 'Balance of Power: Ulaman', key: true, why: 'Ulaman\'s rares drop the omens' },
    { name: 'Ghastly Relics' },
    { name: 'Lord of the Pit: Agitation', key: true },
    { name: 'Sprawling Rupture' },
    { name: 'Dark Bloodlines' },
    { name: 'Unholy Influence' },
    { name: 'Armaments of Evil: Desecration', why: 'what the node did before patch 1.0.1' },
    { name: 'From Below' },
    { name: 'Dark Depths' },
    { name: 'Shadow of Undeath' },
    { name: 'Blessing of the Source' },
    { name: 'Stir the Swarm' },
    { name: 'Endless War' },
    { name: 'Abyssal Ire' },
    { name: 'Close to the Surface' },
  ],
};

export const GUIDES: FarmGuide[] = [
  // ------------------------------------------------------------------ S
  {
    id: 'grand-expedition',
    title: 'Grand Expedition',
    rank: 'S',
    mechanic: 'Expedition',
    icon: 'Expedition Logbook',
    ratings: { difficulty: 3, investment: 3, profit: 5, attention: 4 },
    why: 'Logbooks and Grand Expeditions pay big, and the chest-run version costs nothing.',
    summary: 'Logbooks open ocean on the Atlas. Run its islands for the currency chests, or juice them and chain remnants.',
    build: 'Any build for chest runs; a strong one for chaining',
    profitType: 'mixed',
    speed: 'fast',
    risk: 'low',
    variants: [
      {
        id: 'chests',
        label: 'Chest runs (budget)',
        blurb: 'Islands with an alched waystone and no tablets: open the currency chests, skip most remnants.',
        ratings: { difficulty: 2, investment: 1, profit: 3, attention: 2 },
        waystone: { tier: 'Tier 15', craft: 'Orb of Alchemy; item rarity helps the chests', extras: ['Grand Expedition islands', 'No tablets'] },
        master: DORYANI_MAPS,
        atlas: [
          {
            tree: 'Atlas tree',
            subtree: 'Main',
            note: 'the choice this farm needs; fill the rest as you like',
            nodes: [{ name: 'Water Mastery: Currency', key: true, why: 'chests in Water areas drop 20% more currency' }],
          },
          {
            tree: 'Expedition tree',
            subtree: 'Expedition',
            note: 'RaidRelay\'s chest-run choices (21 Dec)',
            nodes: [
              { name: 'Cultivate the Sea: Water', key: true, why: 'islands count as Water, for Water Mastery' },
              { name: 'Steady Development: Explosives', key: true, why: 'one more explosive reaches more chests' },
              { name: 'Strategic Advantage: Speed', key: true, why: 'Impact if packs live on behind you' },
              { name: 'Double or Nothing: Nothing', key: true, why: 'every remnant stays its own fight' },
              { name: 'Expanding Territory: Expeditions' },
              { name: 'The Quest Continues', why: 'islands roll up to three modifiers' },
            ],
          },
        ],
        steps: [
          { text: 'Use a logbook on an Uncharted Waters boat at the ocean\'s edge. Pick a region with three or more rumours.' },
          { text: 'Alch a Tier 15 waystone and open an island marked Grand Expedition. No tablets.' },
          {
            text: 'Lay explosives over the bright gold chest markers first, then the dim ones. Keep remnants out of the blast.',
            detail: 'About ten yellow chests come to a divine (ConquestCapped, 13 Dec).',
          },
          { text: 'Fight only remnants worth a divine or more. Ctrl+Q prices the reward list.' },
          { text: 'Out of logbooks? Buy them, or run Logbook farming for a while.' },
        ],
      },
      {
        id: 'chaining',
        label: 'Juiced chaining (Fubgun)',
        blurb: 'Fubgun\'s setup: juiced islands with three Irradiated tablets, carrying the best runes into big remnants.',
        ratings: { difficulty: 4, investment: 4, profit: 5, attention: 5 },
        waystone: {
          tier: 'Tier 15',
          craft: 'Corrupted, 8 mods: monster effectiveness, then monster rarity, then item rarity; never pack size',
          extras: ['Grand Expedition islands'],
        },
        tablets: [
          {
            type: 'Irradiated Tablet',
            count: 3,
            must: ['Map has 1 additional random Modifier'],
            nice: ['Monsters have increased Effectiveness', 'Increased Monster Rarity', 'Map has 25-35% increased number of Rare Monsters'],
            note: 'Islands take only Irradiated tablets. Cheaper: two of the blue mods and no extra modifier, for easier maps and less loot',
            search: { type: 'Irradiated Tablet', stats: [{ id: STAT.extraRandomMod }] },
          },
        ],
        atlas: [
          {
            tree: 'Atlas tree',
            subtree: 'Main',
            note: 'Fubgun\'s choices for juiced islands; fill the rest of the tree',
            nodes: [
              { name: 'The Journey Ahead: Effectiveness', key: true, why: 'Rarity instead for easier maps' },
              { name: 'Nemesis Rising: Additional Rare Monster', key: true },
              { name: 'Grass Mastery: Effectiveness', key: true, why: 'islands count as Grass' },
            ],
          },
          {
            tree: 'Expedition tree',
            subtree: 'Expedition',
            note: 'Fubgun\'s tree: all of it, 21 Dec 2026',
            nodes: [
              { name: 'Expanding Territory: Remnants', key: true },
              { name: 'Steady Development: Remnants', key: true },
              { name: 'Strategic Advantage: Speed', key: true },
              { name: 'Double or Nothing: Double', key: true, why: 'a 25% chance to carry a second rune' },
              { name: 'Calculated Investment: Quantity', key: true, why: '1% more item quantity per rune' },
              { name: 'Cultivate the Sea: Grass', key: true, why: 'Forest is the easier choice; Desert was nerfed' },
              { name: 'Gaining Traction', why: 'later remnants get more monster rarity' },
              { name: 'The Quest Continues' },
              { name: 'Feeling Lucky?', why: 'Liquid Verisium at the vendor, for rerolls' },
              { name: 'Sown Seeds' },
              { name: 'Face the Past' },
              { name: 'Buried Ambition' },
            ],
          },
        ],
        // Fubgun's four (his strategy page, 21 Dec 2026). He swaps to Jado (Partial Translations,
        // Unexpected Missions, Keen Appraisal) and drops monster effectiveness when a build dies.
        master: {
          name: 'Doryani',
          passives: [
            EVOLUTION,
            CALIBRATION,
            { name: 'Volatile Connection', text: 'A 15% chance each area is Cleansed or Corrupted.' },
            { name: 'Stitch the Flesh', text: 'One more revive, where a death costs the whole region.' },
          ],
        },
        steps: [
          { text: 'Corrupt an 8-mod Tier 15 waystone and slot the three Irradiated tablets.', detail: 'Tier 16 adds nothing: the islands are area level 81 already.' },
          { text: 'Rush Opulent first: every remnant after it has more monster rarity.', detail: 'Then Power, Death and Bond. Runes don\'t stack, so collect one of each.' },
          { text: 'Start on small remnants that pass a good rune. Reroll a 3-5 rune one with no good purple rune.' },
          { text: 'Keep any reward worth a divine or more, whatever it passes.' },
          { text: 'Finish on the remnants with 7 or more runes. On "all remnants have at least 5, 6 or 7" islands, reroll freely.' },
          { text: 'Pick up the rares: islands drop item level 82 gear that sells.' },
          { text: 'On the reward page, press Ctrl+Q: the app prices every row.' },
        ],
      },
      {
        id: 'logbooks',
        label: 'Logbook farming',
        blurb: 'Ordinary maps with Expedition tablets: blow up every Runic Monster flag for logbooks to sell or to open more ocean.',
        ratings: { difficulty: 2, investment: 2, profit: 2, attention: 3 },
        waystone: { tier: 'Tier 14+', craft: 'Area level 78 or more: logbooks drop from there', extras: ['Ordinary maps, not islands'] },
        tablets: [
          {
            type: 'Expedition Tablet',
            unique: 'Forgotten By Time',
            note: 'Doubles Runic Monsters: a strong logbook tablet',
            search: { name: 'Forgotten By Time', type: 'Expedition Tablet', unique: true },
          },
          {
            type: 'Expedition Tablet',
            count: 3,
            must: ['Increased Quantity of Expedition Logbooks dropped by Runic Monsters'],
            nice: ['Increased number of Runic Monster Markers'],
            note: 'Each one adds more Expedition to the map',
            search: { type: 'Expedition Tablet', stats: [{ id: STAT.expeditionLogbooks }] },
          },
        ],
        atlas: [
          {
            tree: 'Expedition tree',
            subtree: 'Expedition',
            note: 'ConquestCapped\'s logbook picks, with the Logbook Chance nodes on the way',
            nodes: [
              { name: 'Expanding Territory: Expeditions', key: true, why: 'more Expeditions in your maps' },
              { name: 'Sown Seeds', key: true, why: 'Runic Monsters drop more logbooks' },
              { name: 'Face the Past', key: true },
            ],
          },
        ],
        master: JADO_TABLETS,
        steps: [
          { text: 'Run Tier 14+ maps with two to four Expedition tablets.' },
          { text: 'Put an explosive over every red Runic Monster flag: they drop the logbooks.' },
          { text: 'Open the yellow chests on the way. Do remnants only when they are quick.' },
          { text: 'Sell spare logbooks, or use them on Uncharted Waters for chest runs or chaining.' },
        ],
      },
    ],
    steps: [],
    loot: [
      { name: 'Perfect Flux', jackpot: true },
      { name: 'Aldur\'s Legacy' },
      { name: 'Expedition Logbook' },
      { name: 'Exceptional Verisium' },
      { name: 'Liquid Verisium' },
      { name: 'Void Flux' },
      { name: 'Emergent Vigour' },
      { name: 'Carved Majesty' },
    ],
    buy: [{ name: 'Expedition Logbook' }, { name: 'Aldur\'s Saga' }, { name: 'Liquid Verisium' }],
    links: [],
    videos: [
      { id: 'bWgTECplAQQ', title: 'Updated Atlas & Tree Guide for 1.0', channel: 'Fubgun', date: '2026-12-15', minutes: 11 },
      { id: 'XgC_zWCdiWc', title: 'My #1 Currency Farm in POE2 1.0 - Expedition Guide', channel: 'DEADRABB1T', date: '2026-12-14', minutes: 15 },
      { id: 'H8_2b20KgiE', title: 'Your first divines fast: 3 best starter farms in PoE 2', channel: 'Motoheedy', date: '2026-12-11', minutes: 5 },
    ],
    tips: [
      'Logbooks are the input for Grand Expeditions: their price climbs as more players get there.',
      'Fallen Skies always has a Perfect Flux. Stardrinker drops Runeseeker\'s Call once per character.',
      'Origin of the fall, The last to fall and End of the circle are boss fights, with no chest route.',
    ],
    pitfalls: [
      'Islands take only Irradiated tablets. Expedition tablets are for the ordinary maps where logbooks drop.',
      'Grand Expeditions don\'t drop logbooks: keep a supply before you start.',
      'Since 1.0 Aldur\'s Legacy runes are socket-bound and can\'t go into the unique they came from.',
    ],
    sources: [FUBGUN, RAIDRELAY_EXPEDITION, CC_EXPEDITION, CC_TIERS, NINJA],
  },
  {
    id: 'abyss',
    title: 'Abyss omens and Rogue Exiles',
    rank: 'S',
    mechanic: 'Abyss',
    icon: 'Omen of Light',
    ratings: { difficulty: 5, investment: 5, profit: 5, attention: 4 },
    why: 'Omens of Light from Ulaman rares; the top farm on 200% Delirium cities, and cheap with chests.',
    summary: 'Full clear juiced maps for every Abyss and Rogue Exile, then clear the Abyssal Depths, where Ulaman\'s rares drop the omens.',
    build: 'Tanky with good clear; the 200% version wants the strongest builds',
    profitType: 'spiky',
    speed: 'medium',
    risk: 'high',
    variants: [
      {
        id: 'deli-200',
        label: '200% Delirium cities',
        blurb: 'maxroll\'s strategy at full juice: four tablet types on City maps soaked in 200% Delirium fog.',
        waystone: {
          tier: 'Tier 15',
          craft: 'Exalt to 6 mods, then Vaal (no Greater Exalts)',
          regex: [{ label: 'Monster rarity 55%+', value: '"r rar.*(5[5-9]|[6-9].|\\d..)%"' }],
          biomes: ['Ezomyte City', 'Faridun City', 'Vaal City'],
          extras: ['200% Delirium fog', 'City maps: a 4th tablet'],
        },
        tablets: [
          {
            type: 'Abyss Tablet',
            unique: 'Unforeseen Consequences',
            note: 'Any roll',
            search: { name: 'Unforeseen Consequences', type: 'Abyss Tablet', unique: true },
          },
          { type: 'Breach Tablet', must: MUST_200, nice: NICE_200, search: SEARCH_200('Breach Tablet') },
          { type: 'Irradiated Tablet', must: MUST_200, nice: NICE_200, search: SEARCH_200('Irradiated Tablet') },
          { type: 'Expedition Tablet', must: MUST_200, nice: NICE_200, search: SEARCH_200('Expedition Tablet') },
        ],
        atlas: [mainAbyssTree('maxroll\'s levelling path: the whole tree, 75 points'), ABYSS_TREE_OMENS],
        master: HILDA,
        steps: [
          {
            text: 'Spread Delirium fog onto City maps and build it to 200% first.',
            detail: 'The Delirium boss rush spreads it: Grand Mirrors fog the maps around them.',
            guide: 'delirium-boss-rush',
          },
          { text: 'Roll a Tier 15: Exalt to 6 mods, then Vaal it. Keep the ones the regex finds.' },
          { text: 'Slot Unforeseen Consequences and three tablets of other types.', detail: 'Four types: Hilda gives the full 32%.' },
          { text: 'Full clear: every Abyss, every rare, every Rogue Exile.' },
          { text: 'Clear every Abyssal Depths: Ulaman\'s rares there drop several omens.' },
        ],
      },
      {
        id: 'no-200',
        label: 'Without 200% Delirium',
        blurb: 'The same farm on City maps without the fog: Rogue Exile tablets do the juicing.',
        waystone: {
          tier: 'Tier 15',
          craft: 'Exalt to 6 mods, then Vaal',
          regex: [{ label: 'Monster effectiveness 29%+', value: '"r ef.*(29|[3-9].|\\d..)%"' }],
          biomes: ['Ezomyte City', 'Faridun City', 'Vaal City'],
          extras: ['City maps: a 4th tablet'],
        },
        tablets: [
          {
            type: 'Abyss Tablet',
            unique: 'Unforeseen Consequences',
            note: 'Any roll',
            search: { name: 'Unforeseen Consequences', type: 'Abyss Tablet', unique: true },
          },
          {
            type: 'Abyss Tablet',
            must: ['Abysses in Map have increased chance to lead to an Abyssal Depths'],
            search: { type: 'Abyss Tablet', stats: [{ id: STAT.abyssDepthsChance }] },
          },
          {
            type: 'Irradiated Tablet',
            count: 2,
            must: ['Map is inhabited by 1 additional Rogue Exile'],
            nice: ['Monsters have increased Effectiveness', 'Increased Monster Rarity', 'Increased Item Rarity', 'More Rare Monsters', '1 additional random Modifier'],
            note: 'Two tablets of types you haven\'t used: Hilda then gives 24%',
            search: { type: 'Irradiated Tablet', stats: [{ id: STAT.rogueExile }] },
          },
        ],
        atlas: [mainAbyssTree('maxroll\'s levelling path: the whole tree, 75 points'), ABYSS_TREE_OMENS],
        master: HILDA,
        steps: [
          { text: 'Roll a Tier 15: Exalt to 6 mods, then Vaal it. Keep the ones the regex finds.' },
          { text: 'Slot Unforeseen Consequences, an Abyssal Depths tablet and two Rogue Exile tablets.' },
          { text: 'Full clear: every Abyss, every rare, every Rogue Exile.' },
          { text: 'Clear every Abyssal Depths: Ulaman\'s rares there drop several omens.' },
        ],
      },
      {
        id: 'chests',
        label: 'Budget: Abyssal chests',
        blurb: 'Three cheap Abyss tablets on Water maps: every pit leaves a coffer.',
        ratings: { difficulty: 2, investment: 2, profit: 3, attention: 2 },
        waystone: { tier: 'Tier 15', craft: 'Alch or exalt: no juice needed', biomes: ['Water', 'Ocean (Cultivate the Sea: Water)'] },
        tablets: [
          {
            type: 'Abyss Tablet',
            must: ['30-40% chance to contain four additional Abysses'],
            search: { type: 'Abyss Tablet', stats: [{ id: STAT.abyssFourMore }] },
          },
          {
            type: 'Abyss Tablet',
            count: 2,
            must: ['Abyss Pits in Map are twice as likely to have Rewards'],
            note: 'Two of them make it always',
            search: { type: 'Abyss Tablet', stats: [{ id: STAT.abyssPitRewards }] },
          },
        ],
        atlas: [
          {
            tree: 'Atlas tree',
            subtree: 'Main',
            note: 'the choice this farm needs; fill the rest as you like',
            nodes: [{ name: 'Water Mastery: Currency', key: true, why: 'chests drop 15% more currency' }],
          },
          {
            tree: 'Abyss tree',
            subtree: 'Abyss',
            nodes: [
              { name: 'Balance of Power: Ulaman', key: true },
              { name: 'Lord of the Pit: Proliferation', key: true },
            ],
          },
          {
            tree: 'Expedition tree',
            subtree: 'Expedition',
            note: 'lets you run Ocean maps as Water',
            nodes: [{ name: 'Cultivate the Sea: Water', key: true }],
          },
        ],
        master: JADO_TABLETS,
        steps: [
          { text: 'Slot the three Abyss tablets on a Water map.' },
          { text: 'Kill every Abyss monster and close each pit.' },
          { text: 'Open the Abyssal coffer every pit leaves. Take Abyssal Ravines when offered.' },
          { text: 'Sell bones and omens in bulk.' },
        ],
      },
    ],
    steps: [],
    loot: [
      { name: 'Omen of Light', jackpot: true },
      { name: 'Omen of Abyssal Echoes' },
      { name: 'Omen of Sinistral Necromancy' },
      { name: 'Omen of Dextral Necromancy' },
      { name: 'Ancient Jawbone' },
      { name: 'Ancient Rib' },
      { name: 'Ancient Collarbone' },
      { name: 'Ulaman\'s Gaze' },
      { name: 'Kulemak\'s Invitation' },
    ],
    buy: [{ name: 'Waystone (Tier 15)' }, { name: 'Exalted Orb', note: 'six per waystone' }, { name: 'Vaal Orb' }],
    links: [],
    videos: [
      { id: '3hZmDkiFF2A', title: 'Farm Tons of Divines with Abyss! - PoE 2 1.0', channel: 'Path of Evening', date: '2026-12-17', minutes: 19 },
      { id: 'xHqC00f7myM', title: 'How I farm 30 div an hour with Abyss + Delirium', channel: 'Zorhaz', date: '2026-12-19', minutes: 6 },
      { id: 'r811d2z0768', title: 'How I Made 1,000 Divines in PoE 2 1.0 With Abyss', channel: 'Deasily', date: '2026-12-20', minutes: 9 },
      { id: 'V5aldzG2DGE', title: 'Print divines farming Abyss: farm and Atlas tree guide', channel: 'ronarray', date: '2026-12-21', minutes: 11 },
    ],
    tips: [
      'Waystone mods apply inside the Abyssal Depths; tablet mods don\'t.',
      'Keep about 100% item rarity on your gear (maxroll).',
    ],
    pitfalls: [
      'The 200% version is the hardest farm on the list: weak builds die and lose the map.',
      'City maps with Civil Contentment: since patch 1.0.1 an invading Citadel boss doesn\'t come back if you die to the map boss.',
    ],
    sources: [MAXROLL_ABYSS, MAXROLL_CHESTS, CC_TIERS, NINJA],
  },

  // ------------------------------------------------------------------ A
  {
    id: 'boss-rush',
    title: 'Boss rush: Citadels, Halls and anomalies',
    rank: 'A',
    mechanic: 'Map bosses',
    icon: 'Weathered Crisis Fragment',
    ratings: { difficulty: 4, investment: 2, profit: 4, attention: 3 },
    why: 'Castles and commanders get you to boss maps fast; fragments and Lineage gems sell well early.',
    summary: 'Run the maps with special bosses: Citadels for Crisis Fragments, Halls for Origin pieces, anomalies for Lineage gems.',
    build: 'Strong single target, and safe: several of these maps end on one death',
    profitType: 'mixed',
    speed: 'fast',
    risk: 'high',
    variants: [
      {
        id: 'citadels',
        label: 'Citadels and Halls',
        blurb: 'The three Citadels drop Crisis Fragments; the Patriarch and Matriarch Halls drop Origin pieces.',
        waystone: { tier: 'Tier 15-16', craft: 'Roll for Waystone drop chance', extras: ['Citadels', 'Patriarch and Matriarch Halls'] },
        tablets: [
          {
            type: 'Overseer Tablet',
            count: 3,
            must: ['Increased Quantity of Waystones dropped by Map Bosses'],
            nice: ['Increased Monster Rarity', 'Monsters have increased Effectiveness'],
            note: 'For sustain: fragments scale with the waystone\'s own mod, not this one',
            search: { type: 'Overseer Tablet', stats: [{ id: STAT.bossWaystones }] },
          },
        ],
        master: {
          name: 'Doryani',
          passives: [
            { name: 'Hidden Patterns', text: 'A 10% chance on map completion to open nearby maps: Citadels show up sooner.' },
            { name: 'Head of the Snake', text: 'Powerful map bosses can reveal a nearby Citadel.' },
            CALIBRATION,
            STITCH,
          ],
        },
        steps: [
          { text: 'Find the Citadels: Iron (Geonor), Copper (Jamanra) and Stone (Doryani).', detail: 'Castles and commanders get you across the Atlas faster.' },
          { text: 'Roll the waystone for Waystone drop chance: that is what scales the fragments.' },
          { text: 'Kill the boss: Iron drops Ancient, Copper Faded and Stone Weathered Crisis Fragments.' },
          { text: 'Run the Patriarch and Matriarch Halls for Origin Spark and Origin Cradle.' },
          { text: 'Sell fragments as sets of three.' },
        ],
      },
      {
        id: 'anomalies',
        label: 'Anomaly maps',
        blurb: 'Jade Isles, Sacred Reservoir, Derelict Mansion and Sealed Vault each have their own Lineage gem.',
        waystone: { tier: 'Tier 15-16', craft: 'Waystone drop chance; leave off anything that can kill you', extras: ['One death ends the map'] },
        master: {
          name: 'Jado',
          passives: [
            { name: 'Unforeseen Threats', text: 'A 5% chance on map completion to reveal a nearby Anomaly.' },
            { name: 'Untold Histories', text: 'Lineage Supports, what anomalies are for, drop 35% more often.' },
            LONG_DAYS,
            APPRAISAL,
          ],
        },
        tablets: [
          {
            type: 'Overseer Tablet',
            count: 2,
            must: ['Increased Quantity of Waystones dropped by Map Bosses'],
            search: { type: 'Overseer Tablet', stats: [{ id: STAT.bossWaystones }] },
          },
          {
            type: 'Irradiated Tablet',
            unique: 'Mastered Domain',
            note: 'Makes the map count as Forest',
            search: { name: 'Mastered Domain', type: 'Irradiated Tablet', unique: true },
          },
        ],
        atlas: [
          {
            tree: 'Atlas tree',
            subtree: 'Main',
            note: 'Forest Mastery from the 0.5.5 guide, Divine Power from the 1.0 tree',
            nodes: [
              { name: 'Forest Mastery: Lineage Gems', key: true, why: 'Mastered Domain makes the map Forest' },
              { name: 'Divine Power', key: true, why: '15% chance for an extra Lineage Support' },
            ],
          },
        ],
        steps: [
          {
            text: 'Unlock the anomaly from a nearby map.',
            detail: 'Jade Isles: a Karui Beacon. Sacred Reservoir: three Temporal Tethers. Derelict Mansion: the Hengestones. Sealed Vault: an Idol of Estazunti.',
          },
          { text: 'Slot two Overseer tablets and Mastered Domain.' },
          { text: 'Kill the boss carefully: one death and the map is gone for good.' },
          { text: 'Jade Isles drop Rakiata\'s Flow, Sacred Reservoir Garukhan\'s Resolve, Derelict Mansion Rigwald\'s Ferocity, Sealed Vault Atalui\'s Bloodletting.' },
        ],
      },
      {
        id: 'pinnacles',
        label: 'Pinnacle keys',
        blurb: 'Once your build kills them safely: league tree points, chase uniques and Reliquary Keys.',
        bring: [
          { name: 'Ancient Crisis Fragment' },
          { name: 'Simulacrum' },
          { name: 'Breachstone' },
          { name: 'An Audience with the King' },
          { name: 'Kulemak\'s Invitation' },
          { name: 'Cowardly Fate' },
        ],
        master: {
          name: 'Doryani',
          passives: [
            { name: 'Head of the Snake', text: 'Pinnacle bosses: 25% chance of an extra unique, but no revives in the fight.' },
            HIDDEN_PATTERNS,
            CALIBRATION,
            EVOLUTION,
          ],
        },
        steps: [
          { text: 'Kill each league boss once early: each first kill gives 3 league tree points.' },
          { text: 'Learn the fight before you spend an expensive key: a death costs the attempt.' },
          { text: 'Sell what you won\'t use: Reliquary Keys often sell for many divines.' },
          { text: 'Keep score. If the drops average less than the key, sell keys instead.' },
        ],
      },
    ],
    steps: [],
    loot: [
      { name: 'Weathered Crisis Fragment', jackpot: true },
      { name: 'Ancient Crisis Fragment' },
      { name: 'Faded Crisis Fragment' },
      { name: 'Origin Spark' },
      { name: 'Origin Cradle' },
      { name: 'Origin Core' },
      { name: 'Rakiata\'s Flow', note: 'Jade Isles' },
      { name: 'Garukhan\'s Resolve', note: 'Sacred Reservoir' },
      { name: 'Rigwald\'s Ferocity', note: 'Derelict Mansion' },
      { name: 'Atalui\'s Bloodletting', note: 'Sealed Vault' },
      { name: 'The Arbiter\'s Reliquary Key' },
      { name: 'Azmeri Reliquary Key' },
    ],
    links: [],
    videos: [
      { id: 'fyya0-rJvsE', title: 'How I farm my divines: full Atlas farming strategy (boss rush)', channel: 'ronarray', date: '2026-12-15', minutes: 9 },
    ],
    tips: ['Fragments scale with the waystone\'s Waystone drop chance, not the tablet mod (ConquestCapped).'],
    pitfalls: ['Halls, Jade Isles, Sacred Reservoir, Derelict Mansion and Sealed Vault end on one death and can\'t be run again.'],
    sources: [CC_TIERS, CC_BOSSES, PATCH_NOTES, NINJA],
  },
  {
    id: 'ritual',
    title: 'Ritual and the Rite of the Nameless',
    rank: 'A',
    mechanic: 'Ritual',
    icon: 'Omen of Whittling',
    ratings: { difficulty: 3, investment: 3, profit: 4, attention: 4 },
    why: 'Crafting omens sell well and keep their value; Rite chains add a shot at the best uniques.',
    summary: 'Reroll every Favour window for omens, and run Rite of the Nameless chains with Head of the King.',
    build: 'Clears Tier 15 maps; Rite chains need a strong one',
    profitType: 'mixed',
    speed: 'medium',
    risk: 'medium',
    variants: [
      {
        id: 'budget',
        label: 'Budget tablets',
        blurb: 'Three Ritual tablets and pack size: omens from day one.',
        ratings: { difficulty: 2, investment: 2, profit: 3, attention: 3 },
        waystone: { tier: 'Tier 15-16', craft: 'Pack size, corrupted; area level 79+', extras: ['Pack Size'] },
        atlas: [RITUAL_TREE],
        master: JADO_CORRUPTED,
        tablets: [
          {
            type: 'Ritual Tablet',
            count: 2,
            must: ['Ritual Favours have increased chance to be Omens'],
            nice: ['Rerolling Favours costs reduced Tribute', 'Deferring Favours costs reduced Tribute'],
            search: { type: 'Ritual Tablet', stats: [{ id: STAT.ritualOmenChance }] },
          },
          {
            type: 'Ritual Tablet',
            unique: 'Freedom of Faith',
            note: 'In almost every set-up',
            search: { name: 'Freedom of Faith', type: 'Ritual Tablet', unique: true },
          },
        ],
      },
      {
        id: 'rite',
        label: 'Rite of the Nameless chains',
        blurb: 'Head of the King opens a five-map chain to the Ritual pinnacle; City maps take a 4th tablet.',
        waystone: { tier: 'Tier 16', craft: 'Pack size, corrupted', extras: ['City maps: a 4th tablet', 'Head of the King'] },
        atlas: [RITUAL_TREE],
        // No Unexpected Missions: on a basic map it opens a random area, and Rite wants City maps.
        master: JADO_TABLETS,
        tablets: [
          {
            type: 'Ritual Tablet',
            count: 2,
            must: ['Ritual Altars allow rerolling Favours an additional time'],
            search: { type: 'Ritual Tablet', stats: [{ id: STAT.ritualExtraReroll }] },
          },
          {
            type: 'Ritual Tablet',
            must: ['Ritual Favours have increased chance to be Omens'],
            search: { type: 'Ritual Tablet', stats: [{ id: STAT.ritualOmenChance }] },
          },
          {
            type: 'Ritual Tablet',
            unique: 'Freedom of Faith',
            search: { name: 'Freedom of Faith', type: 'Ritual Tablet', unique: true },
          },
        ],
      },
    ],
    steps: [
      { text: 'Roll a pack size waystone, area level 79+.' },
      { text: 'Do every altar before you spend: tribute carries across the map.' },
      { text: 'Reroll for omens. Defer good items you can\'t afford yet.' },
      { text: 'With Head of the King, run the Rite of the Nameless chain.', detail: 'Hour of the Nameless lets it offer valuable uniques; Ongoing Chants adds a map.' },
      { text: 'Sell omens in bulk.' },
    ],
    loot: [
      { name: 'Omen of Chance', jackpot: true },
      { name: 'Omen of Whittling' },
      { name: 'Omen of Sinistral Erasure' },
      { name: 'Omen of Dextral Erasure' },
      { name: 'Omen of Sinistral Annulment' },
      { name: 'Omen of Dextral Annulment' },
      { name: 'An Audience with the King' },
    ],
    buy: [{ name: 'Head of the King', note: 'Rite chains' }],
    links: [
      { label: 'Headhunter', note: 'What the chase is worth today', search: { name: 'Headhunter', type: 'Heavy Belt', unique: true } },
      { label: 'Mageblood', note: 'The other belt Ritual can offer', search: { name: 'Mageblood', type: 'Utility Belt', unique: true } },
    ],
    videos: [
      { id: 'mj7NNNy13Y8', title: 'How to farm divines in Ritual: farming guide and Atlas tree', channel: 'ronarray', date: '2026-12-20', minutes: 11 },
    ],
    tips: ['Crafting omens have gained value through past leagues: holding a few is a fair bet.'],
    pitfalls: ['1.0 removed the four Chaotic omens from Ritual: guides that chase them are out of date.'],
    sources: [CC_TIERS, CC_RITUAL, SCORPIUS, NINJA],
  },

  // ------------------------------------------------------------------ B
  {
    id: 'breach',
    title: 'Breach rares and the Genesis Tree',
    rank: 'B',
    mechanic: 'Breach',
    icon: 'Breachstone',
    ratings: { difficulty: 3, investment: 4, profit: 4, attention: 3 },
    why: 'Great for fast builds: Genesis Tree rings and belts sell early, catalysts later.',
    summary: 'Stabilise every breach for a crowd of extra rares, then grow the Hiveblood into Wombgifts at the Genesis Tree.',
    build: 'Fast clear: breaches are a flood of monsters',
    profitType: 'steady',
    speed: 'fast',
    risk: 'medium',
    variants: [
      {
        id: 'rares',
        label: 'Rare monster farm',
        blurb: 'maxroll\'s set-up: every stabilised breach spawns several extra rares.',
        waystone: { tier: 'Tier 15', craft: '40%+ rarity and effectiveness combined', biomes: ['Faridun City', 'Desert'], extras: ['200% Delirium'] },
        tablets: [
          {
            type: 'Breach Tablet',
            unique: 'Wraeclast Besieged',
            note: '5 additional Rare Monsters when Stabilised',
            search: { name: 'Wraeclast Besieged', type: 'Breach Tablet', unique: true },
          },
          {
            type: 'Breach Tablet',
            count: 2,
            must: ['Unstable Breaches spawn 2 additional Rare Monsters when Stabilised'],
            search: { type: 'Breach Tablet', stats: [{ id: STAT.breachRareWhenStabilised }] },
          },
        ],
        atlas: [
          {
            tree: 'Atlas tree',
            subtree: 'Main',
            note: 'the choices this farm needs; fill the rest of the tree',
            nodes: [
              { name: 'History of the Ezomytes: Eastern Phaaryl', key: true, why: 'Grass' },
              { name: 'History of the Vaal: Reign of the First Queen', key: true, why: 'Forest' },
              { name: 'History of the Faridun: Vastiri Woes', key: true, why: 'Desert' },
            ],
          },
          {
            tree: 'Breach tree',
            subtree: 'Breach',
            note: 'maxroll\'s levelling path',
            nodes: [
              { name: 'Breeding Program: Lavish Fruit', key: true, why: 'Lavish Wombgifts' },
              { name: 'Moment of Risk' },
              { name: 'Shape the Chains: Empower Rares', key: true },
              { name: 'Reality Wound' },
              { name: 'Tear Open the Rift: Minor Breach', key: true },
              { name: 'Swelling Hives' },
              { name: 'Provoke the Swarm' },
              { name: 'Sole Purpose: Destruction' },
              { name: 'Reactive Hiveseeding' },
              { name: 'Essence Transference' },
              { name: 'Frantic Invasion' },
              { name: 'Study the Chains' },
              { name: 'Flesh Flower' },
              { name: 'Diverse Control' },
              { name: 'Growing Wealth' },
              { name: 'Exquisite Design' },
            ],
          },
        ],
        master: JADO_CORRUPTED,
      },
    ],
    steps: [
      { text: 'Roll a Tier 15 to 40%+ rarity and effectiveness combined.' },
      { text: 'Slot Wraeclast Besieged and two Breach tablets.' },
      { text: 'Stabilise each breach and kill every rare.' },
      { text: 'Take the Hiveblood to the Genesis Tree and grow Lavish Wombgifts.' },
      { text: 'Sell rings and belts early in the league, catalysts later.' },
    ],
    loot: [
      { name: 'Breachlord Sac', jackpot: true },
      { name: 'Breachstone' },
      { name: 'Sibilant Catalyst' },
      { name: 'Reaver Catalyst' },
      { name: 'Xoph\'s Catalyst' },
      { name: 'Tul\'s Catalyst' },
      { name: 'Esh\'s Catalyst' },
      { name: 'Chayula\'s Catalyst' },
      { name: 'Essence of the Breach' },
      { name: 'Breach Splinter' },
    ],
    links: [],
    combines: [
      { from: 'Breach Splinter', count: 300, to: 'Breachstone', how: '300 splinters make a Revelatory Wombgift: birth it at the Genesis Tree.' },
    ],
    videos: [
      { id: 'LRpEjyt25VY', title: 'Make Tons of Divines with Breach! - PoE 2 1.0', channel: 'Path of Evening', date: '2026-12-21', minutes: 26 },
    ],
    tips: ['Since 1.0 Essence of the Breach adds +20% maximum quality as a fractured mod: crafters want it.'],
    pitfalls: ['Slow builds lose most of the value: the rares come in a rush.'],
    sources: [MAXROLL_BREACH, CC_TIERS, NINJA],
  },
  {
    id: 'delirium-boss-rush',
    title: 'Delirium boss rush and Simulacrums',
    rank: 'B',
    mechanic: 'Delirium',
    icon: 'Simulacrum',
    ratings: { difficulty: 2, investment: 2, profit: 2, attention: 2 },
    why: 'Steady splinters and emotions, and it spreads the 200% fog the Abyss farm wants.',
    summary: 'Touch the mirror, rush the map boss, and let Grand Mirrors spread the fog across the Atlas. 300 splinters make a Simulacrum.',
    build: 'Hard on fresh characters; good once you can push deep fog',
    profitType: 'steady',
    speed: 'fast',
    risk: 'low',
    variants: [
      {
        id: 'rush',
        label: 'Boss rush',
        waystone: { tier: 'Tier 15', craft: 'Alch and go', extras: ['Grand Mirrors'] },
        tablets: [
          {
            type: 'Delirium Tablet',
            count: 3,
            must: ['Delirium Encounters more likely to spawn Unique Bosses'],
            nice: ['Delirium Fog spawns increased Mirror Shards', 'Increased Stack size of Simulacrum Splinters'],
            search: { type: 'Delirium Tablet', stats: [{ id: STAT.deliriumUniqueBosses }] },
          },
        ],
        atlas: [
          {
            tree: 'Atlas tree',
            subtree: 'Main',
            note: 'the choice this farm needs',
            nodes: [{ name: 'Nemesis Rising: Additional Rare Monster', key: true }],
          },
          {
            tree: 'Delirium tree',
            subtree: 'Delirium',
            note: 'the key picks first, then the rest of the tree: the full 30 points',
            nodes: [
              { name: 'Recurring Nightmares: Always the Same.', key: true, why: 'Grand Mirror fog spreads to 4 more maps' },
              { name: 'Is this about me... or you?', key: true, why: 'splinters drop in level 75+ maps' },
              { name: 'I see your true nature now!', key: true, why: 'shards can add a Grand Mirror' },
              { name: 'Come on! Face me!', key: true, why: 'more unique boss shards' },
              { name: 'The mirrors... the mirrors!' },
              { name: 'You can\'t just wake up from this one.' },
              { name: 'I know your childhood fears...' },
              { name: 'You can\'t scare me anymore!' },
              { name: 'Are you sure you want to do that?' },
              { name: 'There\'s nowhere to hide...' },
              { name: 'Is that the best you\'ve got?!' },
              { name: 'Get out of my head!' },
              { name: 'These demons are all your own...' },
              { name: 'You thought you were free?' },
              { name: 'I\'m not alone anymore!' },
            ],
          },
        ],
        master: { name: 'Doryani', passives: [HIDDEN_PATTERNS, CALIBRATION, EVOLUTION, STITCH] },
      },
    ],
    steps: [
      { text: 'Alch a Tier 15 and slot three Delirium tablets.' },
      { text: 'Touch the mirror and rush the map boss, killing unique Delirium bosses on the way.' },
      { text: 'Grand Mirrors spread fog to the maps around them: save the 200% City maps for Abyss.', guide: 'abyss' },
      { text: 'Combine 300 splinters into a Simulacrum, then sell it.' },
    ],
    loot: [
      { name: 'Simulacrum', jackpot: true },
      { name: 'Concentrated Liquid Isolation' },
      { name: 'Simulacrum Splinter' },
      { name: 'Potent Liquid Contempt' },
      { name: 'Concentrated Liquid Suffering' },
      { name: 'Concentrated Liquid Fear' },
      { name: 'Potent Liquid Ferocity' },
      { name: 'Garukhan\'s Resolve', note: 'anomalies the fog finds' },
      { name: 'Rakiata\'s Flow', note: 'anomalies the fog finds' },
    ],
    links: [],
    combines: [{ from: 'Simulacrum Splinter', count: 300, to: 'Simulacrum', how: 'A full stack of 300 splinters combines into a Simulacrum.' }],
    tips: ['Simulacrums pay best in a party: run them with friends rather than selling, if you can.'],
    pitfalls: ['Delirium monsters don\'t spawn in boss arenas since 1.0: the splinters come on the way there.'],
    sources: [MAXROLL_DELIRIUM, CC_TIERS, NINJA],
  },
  {
    id: 'trial-of-chaos',
    title: 'Trial of Chaos',
    rank: 'B',
    mechanic: 'Trial of Chaos',
    icon: 'Inscribed Ultimatum',
    ratings: { difficulty: 4, investment: 2, profit: 3, attention: 3 },
    why: 'No Atlas progress needed: currency stacks and Soul Cores for builds that kill bosses fast.',
    summary: 'Run Inscribed Ultimatums for currency and Soul Cores you only find here. Die, and everything pending is lost.',
    build: 'Fast boss damage, overcapped resistances, high chaos resistance',
    profitType: 'mixed',
    speed: 'slow',
    risk: 'high',
    variants: [
      {
        id: 'runs',
        label: 'Ultimatum runs',
        bring: [{ name: 'Inscribed Ultimatum', note: 'Area level 75+ sells best; 65+ for endgame Soul Cores' }],
      },
    ],
    steps: [
      { text: 'Start with 10-round runs; go to 30 once 10 feels safe.' },
      { text: 'Read the next room before you pick a modifier.' },
      { text: 'Leave when all three offers could kill you and the pending pile is good.' },
      { text: 'With a Divine pending, skip the rerolling and rarity wagers.' },
      { text: 'Sell Soul Cores and Fates on the trade site.' },
    ],
    loot: [
      { name: 'The Trialmaster\'s Reliquary Key', jackpot: true },
      { name: 'Cowardly Fate' },
      { name: 'Victorious Fate' },
      { name: 'Deadly Fate' },
      { name: 'Soul Core of Ticaba' },
      { name: 'Soul Core of Topotante' },
      { name: 'Soul Core of Citaqualotl' },
      { name: 'Soul Core of Tacati' },
    ],
    links: [
      { label: 'The Adorned', note: 'The trial\'s chase jewel', search: { name: 'The Adorned', type: 'Diamond', unique: true } },
      { label: 'Mahuxotl\'s Machination', note: 'Trialmaster shield', search: { name: 'Mahuxotl\'s Machination', type: 'Omen Crest Shield', unique: true } },
      { label: 'Inscribed Ultimatums', note: 'Cheapest first', icon: 'Inscribed Ultimatum', search: { type: 'Inscribed Ultimatum' } },
    ],
    tips: ['Kill rares first in Survive rooms: each takes 10 seconds off the timer.', 'Overcap your resistances: Reduced Resistances V takes off 55%.'],
    pitfalls: ['A death loses every pending reward of the run.'],
    sources: [CC_CHAOS, CC_TIERS, NINJA],
  },
  {
    id: 'trial-sekhemas',
    title: 'Trial of the Sekhemas',
    rank: 'B',
    mechanic: 'Trial of the Sekhemas',
    icon: 'Djinn Barya',
    ratings: { difficulty: 3, investment: 2, profit: 3, attention: 3 },
    why: 'Time-Lost jewels, Grand Spectrums and Zarokh\'s uniques, with no Atlas progress.',
    summary: 'Four-floor runs with a 75+ Djinn Barya: open the reward caches after each boss, then kill Zarokh.',
    build: 'A big Honour pool, mobility, and not getting hit',
    profitType: 'spiky',
    speed: 'slow',
    risk: 'medium',
    variants: [{ id: 'runs', label: 'Four-floor runs', bring: [{ name: 'Djinn Barya', note: '75+ for full runs with Zarokh' }] }],
    steps: [
      { text: 'Use a 75+ Djinn Barya for a full four-floor run.' },
      { text: 'Route by Affliction first, then reward: Merchants, then Keys over Caches.' },
      { text: 'Spend your Sacred Water before you open the next floor\'s door.' },
      { text: 'Save a Gold Key for floor 4: the Gold Spectrum cache can follow Zarokh.' },
      { text: 'Open caches in this order: Spectrum, Time-Lost, Royal, then the rest.' },
    ],
    loot: [{ name: 'Zarokh\'s Reliquary Key: Against the Darkness', jackpot: true }],
    links: [
      { label: 'Time-Lost Diamonds', note: 'Reforge Time-Lost jewels into these', search: { type: 'Time-Lost Diamond' } },
      { label: 'Djinn Baryas', note: 'Cheapest first', icon: 'Djinn Barya', search: { type: 'Djinn Barya' } },
    ],
    tips: ['Fight close: hits from nearby monsters cost up to 35% less Honour.', 'Dodge roll through traps: the roll gives immunity.'],
    pitfalls: ['Don\'t leave through a portal: you can\'t go back into a Trial in progress.'],
    sources: [CC_SEKHEMAS, CC_TIERS],
  },

  // ------------------------------------------------------------------ C
  {
    id: 'vaal-temple',
    title: 'Atziri\'s Temple',
    rank: 'C',
    mechanic: 'Vaal Temple',
    icon: 'Atziri\'s Communion',
    ratings: { difficulty: 4, investment: 2, profit: 3, attention: 5 },
    why: 'Slow to lay out, and its currency is worth more a week or two into the league.',
    summary: 'Farm Temple crystals in ordinary maps, lay out the Temple so the path runs straight to Atziri, and sell her Lineage gem.',
    build: 'Kills the Architect and Atziri',
    profitType: 'spiky',
    speed: 'slow',
    risk: 'medium',
    variants: [
      {
        id: 'atziri',
        label: 'Rush Atziri',
        waystone: { tier: 'Tier 15-16', craft: 'Alch, corrupt, go: crystal maps don\'t need juice' },
        master: JADO_CORRUPTED,
        tablets: [{ type: 'Temple Tablet', count: 3, note: 'Any will do', search: { type: 'Temple Tablet' } }],
        atlas: [
          {
            tree: 'Incursion tree',
            subtree: 'Incursion',
            note: 'picks from the 0.5.5 guide; every node is still on the 1.0 tree',
            nodes: [
              { name: 'Training and Preparation', key: true, why: 'higher temple level' },
              { name: 'Stolen Authority', why: 'a chance at Medallions' },
              { name: 'Protected Treasures' },
              { name: 'Offerings to the Queen' },
              { name: 'Military Reinforcements' },
              { name: 'Patrolling Legions' },
              { name: 'Loyal Gatekeepers', key: true },
              { name: 'Expanded Designs', why: 'when you\'re ready for the Architect' },
              { name: 'Atziri\'s Assets: Heirlooms', key: true },
            ],
          },
        ],
      },
    ],
    steps: [
      { text: 'Farm Temple crystals in normal maps with any Temple tablets.' },
      { text: 'Place pathing rooms through the middle tiles toward Atziri; other rooms go left and right.' },
      { text: 'Kill the Architect for the Royal Access Chamber, then push his next room far to one side.' },
      { text: 'Connect the Architect, the Royal Access Chamber and Atziri, then run it.' },
    ],
    loot: [
      { name: 'Atziri\'s Communion', jackpot: true },
      { name: 'Jiquani\'s Thesis' },
      { name: 'Guatelitzi\'s Thesis' },
      { name: 'Vaal Cultivation Orb' },
      { name: 'Architect\'s Orb' },
      { name: 'Crystallised Corruption' },
    ],
    links: [],
    tips: ['ConquestCapped reports one to two divines per Atziri run in the last league.'],
    pitfalls: ['Room names are from 0.5.5: check them in game before you plan a layout.'],
    sources: [CC_TEMPLE, CC_TIERS, SCORPIUS, NINJA],
  },

  // --------------------------------------------------------------- extras
  {
    id: 'loot-what-sells',
    title: 'Loot what sells',
    rank: 'extra',
    mechanic: 'Any content',
    icon: 'Divine Orb',
    ratings: { difficulty: 1, investment: 1, profit: 2, attention: 2 },
    why: 'The cheapest money in the game is what you already walk past.',
    summary: 'Make the valuable drops loud in your filter, combine what stacks, and sell in bulk.',
    build: 'Any',
    profitType: 'steady',
    speed: 'fast',
    risk: 'low',
    variants: [{ id: 'any', label: 'Any content' }],
    steps: [
      { text: 'Make the items below loud in your loot filter.', action: 'open-filter-designer' },
      { text: 'Pick up uncut gems and check their level: 19 and 20 sell.' },
      { text: 'Price check rares and uniques (Ctrl+E) before you vendor them.' },
      { text: 'Sell stackables a full stack at a time on the Currency Exchange.' },
    ],
    loot: [
      { name: 'Uncut Skill Gem (Level 20)', jackpot: true },
      { name: 'Uncut Spirit Gem (Level 20)' },
      { name: 'Perfect Jeweller\'s Orb' },
      { name: 'Fracturing Orb' },
      { name: 'Orb of Annulment' },
      { name: 'Greater Exalted Orb' },
      { name: 'Gemcutter\'s Prism' },
      { name: 'Simulacrum Splinter' },
    ],
    links: [],
    combines: [{ from: 'Simulacrum Splinter', count: 300, to: 'Simulacrum', how: 'A full stack of 300 splinters combines into a Simulacrum.' }],
    tips: ['Save in Divine Orbs: exalts lost value against them in every past league\'s first month.'],
    pitfalls: ['Selling stackables one at a time costs more in time than it earns.'],
    sources: [CC_EARLY, NINJA],
  },
  {
    id: 'sell-boss-keys',
    title: 'Sell the boss keys you won\'t run',
    rank: 'extra',
    mechanic: 'Pinnacle keys',
    icon: 'Sevira\'s First Signet',
    ratings: { difficulty: 1, investment: 1, profit: 3, attention: 1 },
    why: 'Until your build kills the boss, the key is worth more on the market.',
    summary: 'Quests and maps hand out pinnacle keys worth several divines each. Sell the ones you won\'t run soon.',
    build: 'None',
    profitType: 'spiky',
    speed: 'fast',
    risk: 'low',
    variants: [{ id: 'any', label: 'Keys' }],
    steps: [
      { text: 'Do the quest "The Sovereign of Silas" for Sevira\'s three Signets and a Perfect Forgemark.' },
      { text: 'Pick the choose-one reward worth the most today.' },
      { text: 'List keys on the Currency Exchange; the Signets sell best as a set.' },
    ],
    loot: [
      { name: 'Sevira\'s First Signet', jackpot: true },
      { name: 'Sevira\'s Second Signet' },
      { name: 'Sevira\'s Third Signet' },
      { name: 'Sovereign Iron', note: 'quest choice' },
      { name: 'Undying Hide', note: 'quest choice' },
      { name: 'Eternal Gold', note: 'quest choice' },
      { name: 'Simulacrum' },
      { name: 'Head of the King' },
      { name: 'Weathered Crisis Fragment' },
    ],
    links: [],
    tips: [
      'Pinnacle keys cost the most in the first weeks, before many players can kill the bosses.',
      'Since patch 1.0.1 the Sevira fight has unlimited revives and better loot, but 50% more boss life: worth a try yourself before you sell the Signets.',
    ],
    pitfalls: ['You get only one of the three Perfect Forgemarks: read the choose-one window.'],
    sources: [{ label: 'The Sovereign of Silas quest (wikily)', url: 'https://wikily.gg/path-of-exile-2/quests/the-sovereign-of-silas' }, NINJA],
  },
  {
    id: 'exchange-flipping',
    title: 'Currency Exchange flipping',
    rank: 'extra',
    mechanic: 'Market',
    icon: 'Exalted Orb',
    ratings: { difficulty: 3, investment: 3, profit: 2, attention: 4 },
    why: 'Small margins, but it runs while you map and grows with your capital.',
    summary: 'Buy a little under the going rate and sell a little over it on busy markets.',
    build: 'None: a few divines of capital',
    profitType: 'steady',
    speed: 'medium',
    risk: 'low',
    variants: [{ id: 'any', label: 'Flipping' }],
    steps: [
      { text: 'Pick busy markets: the big orbs, popular omens and fragments.' },
      { text: 'Check the rate and its history in the app\'s Currency exchange (F9).' },
      { text: 'Place a buy order a little under the rate and a sell order a little over it.' },
      { text: 'Count the gold fee in your margin, and move profit into divines.' },
    ],
    loot: [{ name: 'Divine Orb' }, { name: 'Exalted Orb' }, { name: 'Chaos Orb' }, { name: 'Orb of Annulment' }, { name: 'Omen of Whittling' }],
    links: [],
    tips: ['Launch weeks swing hour to hour: keep orders small until rates settle.'],
    pitfalls: ['Don\'t flip thin markets: your order sits while the price moves away.'],
    sources: [CC_EARLY, NINJA],
  },
  {
    id: 'conquerors-castles',
    title: 'Castles and commanders',
    rank: 'extra',
    mechanic: 'Conquerors of Wraeclast',
    icon: 'Sovereign Iron',
    ratings: { difficulty: 2, investment: 2, profit: 3, attention: 4 },
    why: 'Not rated yet: castle treasuries and held-castle rarity look strong but are untested.',
    summary: 'Commanders clear maps for you, and every castle you take has a treasury of Forgemarks.',
    build: 'Any; sieges need "The Blood Lord\'s Promise" done',
    profitType: 'mixed',
    speed: 'medium',
    risk: 'low',
    variants: [{ id: 'any', label: 'Castles' }],
    steps: [
      { text: 'Build your stronghold with Varric and pick a faction.' },
      { text: 'Send commanders to maps with your spare waystones.' },
      { text: 'Siege an enemy castle, clear it and open the treasury rooms.' },
      { text: 'Sell Perfect and Greater Forgemarks and Bloodvials.' },
    ],
    loot: [
      { name: 'Sovereign Iron', jackpot: true },
      { name: 'Undying Hide' },
      { name: 'Eternal Gold' },
      { name: 'Auric Gold' },
      { name: 'Sanguine Iron' },
      { name: 'Bloodvial of Sevira' },
    ],
    links: [],
    tips: ['Greater Forgemarks drop from area level 65 and Perfect ones from 75.', 'Commanders use less power per map since patch 1.0.1, so you can send them out more often.'],
    pitfalls: ['If you use a Forgemark yourself, mark your worst mod: the marked one is replaced.'],
    sources: [CC_TIERS, { label: 'Fractured reforging (ConquestCapped)', url: 'https://conquestcapped.com/guides/path-of-exile-2/fractured-reforging/' }, NINJA],
  },
];

/** "Best farm for your situation" (ConquestCapped's picks, 13 Dec 2026). */
export const SITUATIONS: Situation[] = [
  {
    id: 'budget',
    label: 'Small budget',
    text: 'Expedition chest runs and Abyssal chests need almost nothing.',
    picks: [{ guide: 'grand-expedition', variant: 'chests' }, { guide: 'abyss', variant: 'chests' }],
  },
  {
    id: 'new',
    label: 'New to endgame',
    text: 'Forgiving farms that teach you the Atlas.',
    picks: [{ guide: 'abyss', variant: 'chests' }, { guide: 'grand-expedition', variant: 'chests' }],
  },
  {
    id: 'ssf',
    label: 'Solo self-found',
    text: 'Abyss drops currency and gear you can use yourself, no trading needed.',
    picks: [{ guide: 'abyss', variant: 'chests' }],
  },
  {
    id: 'juiced',
    label: 'Juiced maps',
    text: 'Stacked Grand Expeditions, Rite chains and deep Delirium, once the build is strong.',
    picks: [
      { guide: 'abyss', variant: 'deli-200' },
      { guide: 'grand-expedition', variant: 'chaining' },
      { guide: 'ritual', variant: 'rite' },
      { guide: 'delirium-boss-rush' },
    ],
  },
  {
    id: 'party',
    label: 'Party play',
    text: 'Simulacrums and juiced Grand Expeditions scale best with friends.',
    picks: [{ guide: 'delirium-boss-rush' }, { guide: 'grand-expedition', variant: 'chaining' }],
  },
];

/** Every item name a guide refers to, for price and art lookups. */
export function guideItemNames(guides: FarmGuide[] = GUIDES): string[] {
  const names = new Set<string>();
  for (const g of guides) {
    names.add(g.icon);
    for (const i of g.loot) names.add(i.name);
    for (const i of g.buy ?? []) names.add(i.name);
    for (const v of g.variants) for (const i of v.bring ?? []) names.add(i.name);
    for (const c of g.combines ?? []) {
      names.add(c.from);
      names.add(c.to);
    }
    for (const l of g.links) {
      if (l.icon) names.add(l.icon);
      for (const n of l.exchange?.want ?? []) names.add(n);
      for (const n of l.exchange?.have ?? []) names.add(n);
    }
  }
  for (const c of ['Divine Orb', 'Exalted Orb', 'Chaos Orb']) names.add(c);
  return [...names];
}

/**
 * A guide's trade search by key: "link-<i>" for guide.links, or
 * "<variant id>-tablet-<i>" for a tablet's search. The window and main use
 * the same keys, so the renderer never sends a query of its own.
 */
export function guideSearch(guide: FarmGuide, key: string): TradeLinkSpec | undefined {
  const link = /^link-(\d+)$/.exec(key);
  if (link) return guide.links[Number(link[1])];
  const tablet = /^(.+)-tablet-(\d+)$/.exec(key);
  if (tablet) {
    const t = guide.variants.find((v) => v.id === tablet[1])?.tablets?.[Number(tablet[2])];
    if (t?.search) return { label: t.unique ?? t.type, search: t.search };
  }
  return undefined;
}

/** A variant with the guide's own steps and ratings filled in where it has none. */
export function resolveVariant(guide: FarmGuide, id?: string): Variant & { ratings: Ratings; steps: GuideStep[] } {
  const v = guide.variants.find((x) => x.id === id) ?? guide.variants[0]!;
  return { ...v, ratings: v.ratings ?? guide.ratings, steps: v.steps ?? guide.steps };
}

/** Every video the guides link to, for main to check an id against. */
export function guideVideoIds(guides: FarmGuide[] = GUIDES): Set<string> {
  return new Set(guides.flatMap((g) => (g.videos ?? []).map((v) => v.id)));
}
