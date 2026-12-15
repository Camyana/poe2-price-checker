/**
 * The money making guides. Item names are exact in-game names: the window
 * looks up their art, Currency Exchange price and trade id by name, and
 * test/farming.test.ts checks every name against the live item list.
 *
 * Checked 14 Dec 2026, three days into PoE2 1.0 (league "Conquerors of
 * Wraeclast"). Setups and Atlas tree picks come from 0.5.5 farming guides
 * (Scorpius, Mobalytics, 8 Oct 2026) unless a plan says otherwise. Every
 * picked node is checked against the 1.0 trees (atlas-tree.json) by
 * test/farming.test.ts.
 */
import type { FarmGuide, TierInfo } from './types';

export const GUIDES_CHECKED = '14 Dec 2026';

export const TIERS: TierInfo[] = [
  {
    id: 1,
    name: 'Starter',
    blurb: 'No investment. Works on a fresh character and alch-and-go maps.',
    cost: 'Nothing, or an Orb of Alchemy per map.',
    difficulty: 'Any build that can finish the campaign.',
    output: 'A steady trickle: exalts per hour, the odd divine.',
  },
  {
    id: 2,
    name: 'Budget mapper',
    blurb: 'A few exalts per map in tablets and waystones. Needs a build that clears T15 maps.',
    cost: 'Tablets and rolled waystones: a few exalts per map.',
    difficulty: 'A build that clears T15/T16 maps safely, and the league tree started.',
    output: 'Several divines per evening when it goes well.',
  },
  {
    id: 3,
    name: 'Invested',
    blurb: 'A divine or more per session in logbooks, tablets or crystals, for bigger drops.',
    cost: 'Divines per session in juiced tablets, logbooks or keys.',
    difficulty: 'A strong build and a finished league tree.',
    output: 'Big single drops worth tens of divines, with swings.',
  },
  {
    id: 4,
    name: 'Endgame chase',
    blurb: 'Pinnacle bosses and chase uniques. High cost, high risk, the biggest wins.',
    cost: 'Pinnacle keys and top tablets: many divines.',
    difficulty: 'Pinnacle-ready builds.',
    output: 'Chase uniques and keys worth tens to hundreds of divines.',
  },
];

/** Trade stat ids (explicit) used by the tablet searches. Checked against /api/trade2/data/stats, 14 Dec 2026. */
const STAT = {
  breachRareWhenStabilised: 'explicit.stat_3762913035',
  breachSplinterQuantity: 'explicit.stat_624534143',
  ritualOmenChance: 'explicit.stat_4219853180',
  ritualExtraReroll: 'explicit.stat_120737942',
  abyssDepthsChance: 'explicit.stat_2722831300',
  abyssEffectivenessPerPit: 'explicit.stat_664606484',
  deliriumSplinterStack: 'explicit.stat_3836551197',
  deliriumFogLonger: 'explicit.stat_3226351972',
  expeditionLogbooks: 'explicit.stat_1083387327',
  bossWaystones: 'explicit.stat_1457896329',
  mapRarity: 'explicit.stat_2306002879',
  monsterRarity: 'explicit.stat_4142653832',
} as const;

const SCORPIUS = {
  label: 'Scorpius: All Mechanics Farming Strategy (0.5.5, Mobalytics)',
  url: 'https://mobalytics.gg/poe-2/atlas-trees/all-mechanics-farming-strategy',
};
const PATCH_NOTES = {
  label: 'PoE2 1.0.0 patch notes summary (ConquestCapped)',
  url: 'https://conquestcapped.com/guides/path-of-exile-2/patch-notes-1-0/',
};
const EARLY_FARM = {
  label: 'Early currency farm, updated 13 Dec 2026 (ConquestCapped)',
  url: 'https://conquestcapped.com/guides/path-of-exile-2/early-currency-farm/',
};
const NINJA = { label: 'Live prices: poe.ninja Currency Exchange', url: 'https://poe.ninja/poe2/economy' };

export const GUIDES: FarmGuide[] = [
  // ---------------------------------------------------------------- Tier 1
  {
    id: 'loot-what-sells',
    title: 'Loot what sells',
    tier: 1,
    mechanic: 'Any content',
    icon: 'Divine Orb',
    ratings: { cost: 1, difficulty: 1, output: 2 },
    summary:
      'The cheapest money in the game is what you already walk past. Make the valuable drops loud, combine what stacks, and sell in bulk instead of one at a time.',
    needs: ['Any character, from Act 1 on', 'A loot filter that shows the items below'],
    cost: 'Nothing.',
    output: 'A steady trickle. One Level 20 uncut gem or a stray Perfect Jeweller\'s Orb pays for a lot of early gear.',
    steps: [
      {
        text: 'Make the items under "What to sell" loud in your loot filter.',
        detail: 'The app\'s Loot filter designer can move each one to a top tier with a beam and sound.',
        action: 'open-filter-designer',
      },
      {
        text: 'Pick up every uncut gem and check its level.',
        detail: 'Uncut Skill Gems of Level 19 and 20 and Uncut Spirit Gems of Level 20 sell for far more than low ones.',
      },
      {
        text: 'Keep every splinter, fragment, omen, rune, essence, catalyst and abyssal bone. Stack them in your stash.',
      },
      {
        text: 'Combine before you sell: see "Combine for profit" below.',
        detail: '300 Simulacrum Splinters make a Simulacrum. 300 Breach Splinters make a Revelatory Wombgift, which the Genesis Tree turns into a Breachstone.',
      },
      {
        text: 'Price check rares and uniques (Ctrl+E, or your own hotkey) before you vendor or salvage them.',
        detail: 'Anything with no listings near it goes to the vendor for gold or to salvage for shards.',
      },
      {
        text: 'Sell stackables a full stack at a time on the in-game Currency Exchange.',
        detail: 'Each tile\'s button opens the current offers on the trade site.',
      },
      {
        text: 'Save in Divine Orbs, spend exalts.',
        detail: 'In every past league Exalted Orbs lost value against Divine Orbs over the first month.',
      },
    ],
    sell: [
      { name: 'Uncut Skill Gem (Level 20)' },
      { name: 'Uncut Spirit Gem (Level 20)' },
      { name: 'Uncut Skill Gem (Level 19)' },
      { name: 'Perfect Jeweller\'s Orb' },
      { name: 'Fracturing Orb' },
      { name: 'Orb of Chance' },
      { name: 'Orb of Annulment' },
      { name: 'Greater Chaos Orb' },
      { name: 'Greater Exalted Orb' },
      { name: 'Gemcutter\'s Prism' },
      { name: 'Simulacrum Splinter' },
      { name: 'Expedition Logbook' },
    ],
    links: [],
    combines: [
      {
        from: 'Simulacrum Splinter',
        count: 300,
        to: 'Simulacrum',
        how: 'A full stack of 300 splinters combines into a Simulacrum.',
      },
      {
        from: 'Breach Splinter',
        count: 300,
        to: 'Breachstone',
        how: '300 splinters make a Revelatory Wombgift; birth it at the Genesis Tree for a Breachstone.',
      },
    ],
    tips: [
      'Since 1.0 the Hooded One reshapes skill and support gems you don\'t need into uncut gems of the same level, for gold. A spare high-level gem can become a sellable uncut one.',
      'Past leagues: Orbs of Chance, common essences and Preserved bones were worth most in week one, while crafting omens, Ancient bones and refined catalysts kept or gained value.',
      'Orbs of Transmutation and Augmentation are worth almost nothing. Use them, don\'t hoard them.',
    ],
    pitfalls: [
      'Selling stackables one at a time costs you more in time and fees than it earns.',
      'A full stack of splinters sometimes won\'t combine in a stash tab. Move it to your inventory, split one off and drop it back.',
    ],
    sources: [EARLY_FARM, PATCH_NOTES, NINJA],
  },
  {
    id: 'expedition-alch-go',
    title: 'Alch-and-go Expedition',
    tier: 1,
    mechanic: 'Expedition',
    icon: 'Expedition Logbook',
    ratings: { cost: 1, difficulty: 2, output: 3 },
    summary:
      'Run cheap maps, blow up Expedition remnants and chests, and sell the logbooks. Safe for weak builds, because you choose which monsters you wake.',
    needs: ['Expedition unlocked on the Atlas', 'Any build that clears your map tier; T15 maps give the best loot'],
    cost: 'An Orb of Alchemy per waystone. Expedition Tablets are optional.',
    output: 'Expedition Logbooks (the main sale), runes, Verisium and currency from buried chests.',
    steps: [
      { text: 'Roll each waystone with an Orb of Alchemy and go.', detail: 'Skip mods your build can\'t handle. Don\'t spend exalts on these maps yet.' },
      {
        text: 'Optional: add Expedition Tablets with "increased Quantity of Expedition Logbooks dropped by Runic Monsters".',
        detail: 'Search for them with the button below.',
      },
      {
        text: 'In each Expedition, lay explosives along a path that hits as many markers and chests as you can.',
        detail: 'Logbooks drop from runic monsters, so the red runic monster markers matter most.',
      },
      {
        text: 'Read the remnant mods before you detonate.',
        detail: 'Order of value: logbook quantity, then more rare monsters, then item quantity and rarity. Skip remnants that buff monsters your build fears.',
      },
      { text: 'Kill everything you woke, open every chest, then finish the map.' },
      { text: 'Sell logbooks in bulk, or keep them for Grand Expeditions (Tier 3).' },
    ],
    atlas: [
      {
        tree: 'Expedition tree',
        subtree: 'Expedition',
        note: 'picks from the 0.5.5 guide; every node is still on the 1.0 tree',
        nodes: [
          { name: 'Steady Development: Remnants', why: 'more remnants in your maps' },
          { name: 'Sown Seeds', why: 'a chance at logbooks' },
          { name: 'Strategic Advantage: Speed', why: 'faster remnants' },
          { name: 'Expanding Territory: Remnants', why: 'more remnants' },
        ],
      },
    ],
    sell: [
      { name: 'Expedition Logbook' },
      { name: 'Liquid Verisium' },
      { name: 'Exceptional Verisium' },
      { name: 'Aldur\'s Saga' },
      { name: 'Uhtred\'s Saga' },
    ],
    links: [
      {
        label: 'Expedition Tablets with more logbooks',
        note: 'Instant buyout, cheapest first',
        icon: 'Expedition Logbook',
        search: { type: 'Expedition Tablet', stats: [{ id: STAT.expeditionLogbooks }] },
      },
    ],
    tips: [
      'You can stack this with Delirium, Irradiated or Temple tablets for extra XP and Temple crystals if you farm those too.',
      'Logbooks are the input for Grand Expeditions, so their price rises as more players reach that point.',
    ],
    pitfalls: ['Remnants only touch what sits inside the blast radius. Check the radius before you detonate.'],
    sources: [SCORPIUS, EARLY_FARM, { label: 'The Currency Meta (maxroll, archived)', url: 'https://maxroll.gg/poe2/meta/currency-meta' }],
  },
  {
    id: 'sell-boss-keys',
    title: 'Sell the boss keys you won\'t run',
    tier: 1,
    mechanic: 'Pinnacle keys',
    icon: 'Sevira\'s First Signet',
    ratings: { cost: 1, difficulty: 1, output: 3 },
    summary:
      'Quests and maps hand out pinnacle keys and fragments worth several divines each. Until your build can kill the boss, the key is worth more on the market than in your stash.',
    needs: ['Keys and fragments from quests and maps', 'No build requirement'],
    cost: 'Nothing: you already have them.',
    output: 'Several divines per key at today\'s prices (see the tiles).',
    steps: [
      { text: 'Check your stash and quest rewards for anything under "What to sell".' },
      {
        text: 'Do the Conquerors quest "The Sovereign of Silas".',
        detail: 'It gives Sevira\'s First, Second and Third Signet and lets you choose one Perfect Forgemark: Sovereign Iron, Undying Hide or Eternal Gold.',
      },
      { text: 'Pick the choose-one reward worth the most today, unless you\'ll craft with it.' },
      { text: 'List keys and fragments on the Currency Exchange, or check offers with the tile buttons.' },
      {
        text: 'Keep a key only if you\'ll kill its boss soon.',
        detail: 'Since 1.0 each league pinnacle boss gives 3 points to its league tree (Expedition\'s is unchanged).',
      },
    ],
    sell: [
      { name: 'Sevira\'s First Signet' },
      { name: 'Sevira\'s Second Signet' },
      { name: 'Sevira\'s Third Signet' },
      { name: 'Sovereign Iron', note: 'quest choice' },
      { name: 'Undying Hide', note: 'quest choice' },
      { name: 'Eternal Gold', note: 'quest choice' },
      { name: 'Simulacrum' },
      { name: 'Breachstone' },
      { name: 'An Audience with the King' },
      { name: 'Head of the King' },
      { name: 'Kulemak\'s Invitation' },
      { name: 'Faded Crisis Fragment' },
      { name: 'Weathered Crisis Fragment' },
      { name: 'Ancient Crisis Fragment' },
      { name: 'Cowardly Fate' },
      { name: 'Deadly Fate' },
      { name: 'Victorious Fate' },
    ],
    links: [],
    tips: [
      'Pinnacle keys often cost the most in the first weeks, before many players can kill the bosses.',
      'The three Signets are a set for the Bloodbound Guardians in the Sanguar Sanctuary. Buyers want all three.',
    ],
    pitfalls: ['Check the quest\'s choose-one reward window carefully: you only get one of the three Perfect Forgemarks.'],
    changes: ['Sevira\'s Signets and the Forgemarks are new in 1.0 (Conquerors of Wraeclast). Quest details come from launch-week guides.'],
    sources: [
      { label: 'The Sovereign of Silas quest (wikily)', url: 'https://wikily.gg/path-of-exile-2/quests/the-sovereign-of-silas' },
      PATCH_NOTES,
      NINJA,
    ],
  },

  // ---------------------------------------------------------------- Tier 2
  {
    id: 'conquerors-castles',
    title: 'Conquerors: commanders and castle treasuries',
    tier: 2,
    mechanic: 'Conquerors of Wraeclast (league)',
    icon: 'Sovereign Iron',
    ratings: { cost: 2, difficulty: 2, output: 3 },
    summary:
      'The league mechanic pays twice. Commanders clear maps for you in real time, and every castle you take has a treasury of Forgemarks that crafters pay divines for.',
    needs: [
      'The Act 1 quest Forged in Blood done (it unlocks Varric\'s Reforging Bench in Clearfell Encampment)',
      'A stronghold with Varric in the endgame',
      'For castle sieges: the storyline "The Blood Lord\'s Promise" finished',
    ],
    cost: 'Gold for troops and buildings, and waystones for your commanders.',
    output: 'Greater and Perfect Forgemarks, Bloodvials, gold, and an item rarity bonus while you hold a castle.',
    steps: [
      {
        text: 'Build your stronghold with Varric and pick a faction: Karui, Ezomyte or Maraketh.',
        detail: 'Spend early gold on the recruitment buildings; they decide which troops you can hire.',
      },
      {
        text: 'Recruit a commander, give them troops and a waystone, and send them to a map.',
        detail: 'They clear it in real time and bring the loot back, keeping a share of the gold.',
      },
      {
        text: 'Run up to three commanders as the stronghold grows.',
        detail: 'Waystones are the bottleneck. Keep your waystone sustain up and give commanders the spares.',
      },
      {
        text: 'Finish "The Blood Lord\'s Promise", then siege an enemy-faction castle.',
        detail: 'Clear the land around it first, then attack with your army and fight alongside it.',
      },
      {
        text: 'Clear the castle and its boss, then open the treasury rooms.',
        detail: 'Greater Forgemarks drop from area level 65 and Perfect ones from area level 75, so higher castles and maps pay more.',
      },
      { text: 'While you hold the castle, run its special maps: holding it gives you an item rarity bonus.' },
      { text: 'Sell Perfect and Greater Forgemarks and Bloodvials on the Currency Exchange.' },
    ],
    sell: [
      { name: 'Sovereign Iron', note: 'Perfect, weapons' },
      { name: 'Undying Hide', note: 'Perfect, armour' },
      { name: 'Eternal Gold', note: 'Perfect, jewellery' },
      { name: 'Auric Gold', note: 'Greater, jewellery' },
      { name: 'Sanguine Iron', note: 'Greater, weapons' },
      { name: 'Incurable Hide', note: 'Greater, armour' },
      { name: 'Bloodvial of Komaki' },
      { name: 'Bloodvial of Sevira' },
      { name: 'Bloodvial of Eldra' },
      { name: 'Bloodvial of Rithva' },
      { name: 'Raw Bloodstone', note: 'rare jewels' },
    ],
    links: [],
    tips: [
      'A Forgemark replaces the mod you mark with a random Fractured mod. Crafters pay for the Perfect and Greater ones; the Crimson and Scarlet ones are near worthless.',
      'Early reports say a smaller faction takes castles more easily, and a castle with enemies on several sides falls back faster.',
      'Do "The Sovereign of Silas" for the Signets and a free Perfect Forgemark (see "Sell the boss keys").',
    ],
    pitfalls: [
      'If you use a Forgemark yourself, mark your worst mod, not your best: the marked mod is the one replaced. You get one reforge per item.',
      'It isn\'t confirmed whether commanders keep working while you\'re logged out.',
    ],
    changes: [
      'Brand new in 1.0. Steps come from launch-week guides (11 to 14 Dec); numbers like the rarity bonus haven\'t been published.',
      'The old Reforging Bench is now the Forgemaster\'s Bench. Forgemarks use Varric\'s Reforging Bench.',
    ],
    sources: [
      { label: 'Castle sieges guide (gamingcy)', url: 'https://gamingcy.com/blog/poe-2-castle-sieges-guide' },
      { label: 'Forgemarks and reforging (outputlag)', url: 'https://outputlag.com/guides/path-of-exile-2-forgemarks-crimson-copper-iron-reforging/' },
      { label: 'Fractured reforging (ConquestCapped)', url: 'https://conquestcapped.com/guides/path-of-exile-2/fractured-reforging/' },
      { label: 'Conquerors of Wraeclast guide (poe2path)', url: 'https://poe2path.com/guides/poe2-conquerors-of-wraeclast-guide/' },
      NINJA,
    ],
  },
  {
    id: 'ritual-omens',
    title: 'Ritual omens on a budget',
    tier: 2,
    mechanic: 'Ritual',
    icon: 'Omen of Whittling',
    ratings: { cost: 2, difficulty: 2, output: 3 },
    summary:
      'Ritual altars sell Omens for tribute. Stack tablets that make favours more likely to be omens and cheaper to reroll, then reroll every window hunting the crafting omens that sell for divines.',
    needs: ['Ritual tree started', 'A build that clears T15 maps'],
    cost: 'Three Ritual Tablets and a T15/T16 waystone per map.',
    output: 'Omens of Whittling, Erasure and Annulment, plus An Audience with the King.',
    setups: [
      {
        label: 'Low budget',
        lines: [
          'Waystone: T15/T16, corrupted, as much Pack Size as you can',
          'Tablet 1: increased chance to be Omens + reduced reroll cost',
          'Tablet 2: increased chance to be Omens + reduced deferring cost',
          'Tablet 3: Freedom of Faith (unique Ritual Tablet)',
        ],
      },
      {
        label: 'Mid budget',
        lines: [
          'Head of the King, and city maps (they take a 4th tablet)',
          'Tablets 1-2: +2 additional rerolls',
          'Tablet 3: increased chance to be Omens + reduced reroll cost',
          'Tablet 4: Freedom of Faith',
        ],
      },
    ],
    steps: [
      {
        text: 'Roll a T15/T16 waystone for Pack Size and corrupt it if your build can take the extra mod.',
        detail: 'More monsters to sacrifice means more tribute.',
      },
      { text: 'Slot your Ritual Tablets (see Setups).' },
      { text: 'Do every altar in the map before you spend: tribute carries across the map\'s altars.' },
      {
        text: 'Reroll favours hunting for omens. Buy the valuable ones, defer good items you can\'t afford yet.',
        detail: 'Deferred favours come back in later rituals.',
      },
      { text: 'Sell omens in bulk on the Currency Exchange.' },
    ],
    atlas: [
      {
        tree: 'Ritual tree',
        subtree: 'Ritual',
        note: 'picks from the 0.5.5 guide; every node is still on the 1.0 tree',
        nodes: [
          { name: 'Tempting Offers', why: 'an extra reroll' },
          { name: 'Reborn in Shadow', why: 'more tribute' },
          { name: 'Magnanimous Offerings', why: 'a chance at free rerolls' },
          { name: 'Prayer and Pledge', why: 'Audience with the King boost' },
          { name: 'Royal Tithe', why: 'Audience with the King boost' },
          { name: 'Between Two Worlds' },
          { name: 'Patient Devotion', why: 'deferred items come back more often' },
          { name: 'Traveller\'s Woe', why: 'after the pinnacle kill' },
          { name: 'Spreading Darkness', why: 'after the pinnacle kill' },
          { name: 'Mysterious Rites', why: 'after the pinnacle kill' },
        ],
      },
    ],
    sell: [
      { name: 'Omen of Chance' },
      { name: 'Omen of Whittling' },
      { name: 'Omen of Sinistral Erasure' },
      { name: 'Omen of Dextral Erasure' },
      { name: 'Omen of Sinistral Annulment' },
      { name: 'Omen of Dextral Annulment' },
      { name: 'Omen of Dextral Crystallisation' },
      { name: 'Omen of Sinistral Necromancy' },
      { name: 'An Audience with the King' },
    ],
    buy: [{ name: 'Head of the King', note: 'mid budget' }],
    links: [
      {
        label: 'Ritual Tablets with more omens',
        note: '"Ritual Favours in Map have increased chance to be Omens"',
        icon: 'Omen of Whittling',
        search: { type: 'Ritual Tablet', stats: [{ id: STAT.ritualOmenChance }] },
      },
      {
        label: 'Ritual Tablets with an extra reroll',
        note: '"Ritual Altars in Map allow rerolling Favours an additional time"',
        search: { type: 'Ritual Tablet', stats: [{ id: STAT.ritualExtraReroll }] },
      },
      {
        label: 'Freedom of Faith (unique Ritual Tablet)',
        search: { name: 'Freedom of Faith', type: 'Ritual Tablet', unique: true },
      },
    ],
    tips: [
      'On day 3 of 1.0, Whittling, Annulment and Erasure omens sold for about 2 to 2.7 divines each. Check the tiles for today\'s prices.',
      'In past leagues crafting omens gained value by week four, so holding a few is a reasonable bet.',
      'In 0.5.5 Jado\'s "Partial Translations" added 0 to 40% effect to tablets: more rerolls, tribute and discounts. Check what the 1.0 Atlas masters offer.',
    ],
    pitfalls: [
      'Old guides that chase Omen of Chaotic Rarity, Chaotic Quantity, Chaotic Monsters or Chaotic Effectiveness are out of date: 1.0 removed them from Ritual.',
      'When Ritual is in every map, everyone farms it and omen prices sag. Watch the 7-day change on the tiles.',
    ],
    sources: [SCORPIUS, EARLY_FARM, PATCH_NOTES, NINJA],
  },
  {
    id: 'abyss-depths',
    title: 'Abyss: Abyssal Depths and Omens of Light',
    tier: 2,
    mechanic: 'Abyss',
    icon: 'Omen of Light',
    ratings: { cost: 2, difficulty: 4, output: 4 },
    summary:
      'The most rewarding map mechanic, and the most dangerous. Tablets that lead abysses into Abyssal Depths, plus rares carrying Amanamu\'s void cloud, drop the omens that sell for divines.',
    needs: ['A tanky build with good clear: abyssal monsters get much stronger as pits close', 'Abyss tree started'],
    cost: 'Three Abyss Tablets with the Abyssal Depths mod, and T15/T16 corrupted waystones.',
    output: 'Omens of Light and Abyssal Echoes, Ancient bones, Gaze items.',
    setups: [
      {
        label: 'Low budget',
        lines: ['Waystone: T15/T16, corrupted', 'Tablets 1-3: Abyssal Depths chance'],
      },
      {
        label: 'Mid budget',
        lines: [
          'City maps; waystone T15/T16 corrupted + Monster Rarity',
          'Tablets 1-2: Abyssal Depths chance',
          'Tablets 3-4: Effectiveness per closed Pit + Abyssal Depths chance',
        ],
      },
      {
        label: 'High budget',
        lines: ['City maps; waystone T15/T16 corrupted + Monster Rarity', 'Tablets 1-4: Effectiveness per closed Pit + Abyssal Depths chance'],
      },
    ],
    steps: [
      {
        text: 'Roll T15/T16 waystones with Monster Rarity and corrupt them.',
        detail: 'Waystone mods also apply inside the Abyssal Depths; tablet mods don\'t.',
      },
      { text: 'Slot Abyss Tablets with "Abysses in Map have increased chance to lead to an Abyssal Depths".' },
      { text: 'Follow each abyss, close its pits and kill what spawns. Each closed pit makes abyssal monsters stronger and richer.' },
      {
        text: 'Hunt rare monsters carrying Amanamu\'s void cloud: they are the omen source.',
        detail: 'Since 1.0 their omens drop by chance rather than every time.',
      },
      { text: 'Enter every Abyssal Depths you find and clear it.' },
      {
        text: 'Sell omens and bones in bulk.',
        detail: 'Crafting with bones yourself? Press F7 on the Well of Souls reveal screen to see each option\'s tier.',
      },
    ],
    atlas: [
      {
        tree: 'Abyss tree',
        subtree: 'Abyss',
        note: 'picks from the 0.5.5 guide; every node is still on the 1.0 tree. Spend spare points on the Depths Chance nodes',
        nodes: [
          { name: 'From Below', why: 'an additional pit' },
          { name: 'Dark Depths', why: 'more pits' },
          { name: 'Lord of the Pit: Proliferation' },
          { name: 'Vile Treasures: Omens', why: 'after the pinnacle kill' },
          { name: 'Balance of Power: Amanamu', why: 'after the pinnacle kill' },
        ],
      },
    ],
    sell: [
      { name: 'Omen of Light' },
      { name: 'Omen of Abyssal Echoes' },
      { name: 'Ancient Jawbone' },
      { name: 'Ancient Rib' },
      { name: 'Ancient Collarbone' },
      { name: 'Preserved Collarbone' },
      { name: 'Amanamu\'s Gaze' },
      { name: 'Tecrod\'s Gaze' },
      { name: 'Ulaman\'s Gaze' },
      { name: 'Kurgal\'s Gaze' },
      { name: 'Kulemak\'s Invitation' },
    ],
    links: [
      {
        label: 'Abyss Tablets that lead to Abyssal Depths',
        icon: 'Omen of Light',
        search: { type: 'Abyss Tablet', stats: [{ id: STAT.abyssDepthsChance }] },
      },
      {
        label: 'Abyss Tablets: Depths + Effectiveness per closed Pit',
        note: 'Mid and high budget',
        search: { type: 'Abyss Tablet', stats: [{ id: STAT.abyssDepthsChance }, { id: STAT.abyssEffectivenessPerPit }] },
      },
    ],
    tips: [
      'Doryani is the alternative Atlas master: irradiated maps, a chance at Fracturing Orbs, and more juice.',
      'Past leagues: Preserved bones peaked on day one or two; Ancient bones and Omens of Light held their value.',
    ],
    pitfalls: [
      'Tablet mods don\'t apply inside the Depths. Put your juice on the waystone if you want richer Depths.',
      'Some 0.5.5 guides called this farm nerfed while others called the Depths buffed. Check today\'s omen prices before buying expensive tablets.',
    ],
    sources: [SCORPIUS, EARLY_FARM, PATCH_NOTES, NINJA],
  },
  {
    id: 'breach-catalysts',
    title: 'Breach: splinters and catalysts',
    tier: 2,
    mechanic: 'Breach',
    icon: 'Breachstone',
    ratings: { cost: 2, difficulty: 3, output: 3 },
    summary:
      'Open breaches, kill the rares that spawn when they stabilise, and bring home splinters, Wombgifts and Hiveblood for the Genesis Tree. Early in the league, catalysts are the steadiest thing to grow there.',
    needs: ['Fast area clear: breaches are a flood of monsters', 'Breach tree started'],
    cost: 'Breach Tablets and T15/T16 waystones with Monster Effectiveness and Monster Rarity.',
    output: 'Breach Splinters (a Breachstone per 300), catalysts, and crafting bases from the Genesis Tree.',
    setups: [
      {
        label: 'Low budget',
        lines: [
          'Waystone: T15/T16, corrupted, Monster Effectiveness + Monster Rarity',
          'Tablet 1: +2/3 additional Rares when stabilised',
          'Tablet 2: Effectiveness + Rarity',
          'Tablet 3: Wraeclast Besieged (unique Breach Tablet)',
        ],
      },
      {
        label: 'Mid budget',
        lines: ['City maps', 'Tablets 1-2: additional Rares when stabilised', 'Tablet 3: Effectiveness + Rarity', 'Tablet 4: Wraeclast Besieged'],
      },
      {
        label: 'High budget',
        lines: [
          'City maps, plus 200% Delirium',
          'Tablets 1-3: additional Rares when stabilised + Effectiveness + Rarity',
          'Tablet 4: Wraeclast Besieged',
        ],
      },
    ],
    steps: [
      { text: 'Roll T15/T16 waystones for Monster Effectiveness and Monster Rarity, and corrupt them if you can take it.' },
      { text: 'Slot Breach Tablets. The key mod is "Unstable Breaches in Map spawn an additional Rare Monster when Stabilised".' },
      { text: 'Open each breach and keep killing as it grows. When it stabilises, kill every rare for the loot explosion.' },
      {
        text: 'Collect splinters, Wombgifts and Hiveblood.',
        detail: '300 Breach Splinters make a Revelatory Wombgift; birth it at the Genesis Tree for a Breachstone.',
      },
      {
        text: 'Spend Wombgifts and Hiveblood on the Genesis Tree.',
        detail: 'Catalysts are the steadiest early-league branch. Belts, rings and amulets pay more but need crafting know-how.',
      },
      { text: 'Sell catalysts and splinters in bulk.' },
    ],
    atlas: [
      {
        tree: 'Breach tree',
        subtree: 'Breach',
        note: 'picks from the 0.5.5 guide; every node is still on the 1.0 tree',
        nodes: [
          { name: 'Breeding Program: Lavish Fruit', why: 'Lavish Wombgifts early on' },
          { name: 'Diverse Control' },
          { name: 'Exquisite Design' },
          { name: 'Growing Wealth' },
          { name: 'Frantic Invasion', why: 'summons Vruun, Marshal of Xesht' },
          { name: 'Moment of Risk' },
          { name: 'Reality Wound' },
          { name: 'Shape the Chains: Empower Rares', why: 'after the pinnacle kill' },
          { name: 'Tear Open the Rift: Major Breach', why: 'after the pinnacle kill' },
        ],
      },
    ],
    sell: [
      { name: 'Breachstone' },
      { name: 'Reaver Catalyst' },
      { name: 'Sibilant Catalyst' },
      { name: 'Xoph\'s Catalyst' },
      { name: 'Tul\'s Catalyst' },
      { name: 'Esh\'s Catalyst' },
      { name: 'Chayula\'s Catalyst' },
      { name: 'Necrotic Catalyst' },
      { name: 'Refined Reaver Catalyst' },
      { name: 'Essence of the Breach' },
      { name: 'Breachlord Sac' },
      { name: 'Breach Splinter' },
    ],
    links: [
      {
        label: 'Breach Tablets: extra rare when stabilised',
        icon: 'Breachstone',
        search: { type: 'Breach Tablet', stats: [{ id: STAT.breachRareWhenStabilised }] },
      },
      {
        label: 'Breach Tablets: more splinters',
        note: '"increased Quantity of Breach Splinters dropped by Breach Monsters"',
        search: { type: 'Breach Tablet', stats: [{ id: STAT.breachSplinterQuantity }] },
      },
      {
        label: 'Wraeclast Besieged (unique Breach Tablet)',
        search: { name: 'Wraeclast Besieged', type: 'Breach Tablet', unique: true },
      },
    ],
    combines: [
      {
        from: 'Breach Splinter',
        count: 300,
        to: 'Breachstone',
        how: '300 splinters make a Revelatory Wombgift; birth it at the Genesis Tree for a Breachstone.',
      },
    ],
    tips: [
      'Breach pays more in a group, but solo works fine.',
      'Past leagues: catalysts and caster items tended to rise through the league while Breach currency drifted down.',
      'Since 1.0 Essence of the Breach adds +20% maximum quality as a fractured mod, which made it a crafting staple.',
    ],
    pitfalls: [
      'Breach Hives are low value unless GGG buffs them.',
      'A 12 Dec hotfix fixed Ailith not burning Breach Hive walls. If hives misbehave, look for newer hotfixes.',
    ],
    sources: [SCORPIUS, EARLY_FARM, PATCH_NOTES, NINJA],
  },
  {
    id: 'delirium-splinters',
    title: 'Delirium: Simulacrum splinters and liquid emotions',
    tier: 2,
    mechanic: 'Delirium',
    icon: 'Simulacrum Splinter',
    ratings: { cost: 2, difficulty: 3, output: 3 },
    summary:
      'Walk deep into the Delirium fog, kill the rares, and pick up Simulacrum Splinters and liquid emotions. 300 splinters make a Simulacrum, which sells for more than the splinters did.',
    needs: ['T11 maps or higher: splinters drop from monster level 75 up', 'Fast clear, to push deep before the fog fades'],
    cost: 'Delirium Tablets and a rolled waystone.',
    output: 'Simulacrum Splinters, Simulacrums and liquid emotions.',
    steps: [
      { text: 'Run T11+ waystones; T15/T16 give the best drops.' },
      {
        text: 'Slot Delirium Tablets.',
        detail: 'Look for "increased Stack size of Simulacrum Splinters found in Map" and mods that make the fog last longer.',
      },
      { text: 'Touch the mirror and push forward. The deeper you go, the harder and richer the monsters.' },
      { text: 'Prioritise rares and unique Delirium bosses.' },
      { text: 'Pick splinters up as you go: since 1.0 they drop during the encounter, not at the end.' },
      { text: 'Combine 300 splinters into a Simulacrum before selling, or run it yourself if your build can (Tier 4).' },
    ],
    atlas: [
      {
        tree: 'Delirium tree',
        subtree: 'Delirium',
        note: 'picked from the 1.0 node text; no 1.0 Delirium guide was out yet',
        nodes: [
          { name: 'Is this about me... or you?', why: 'splinters drop from Delirium monsters in level 75+ maps' },
          { name: 'You can\'t just wake up from this one.', why: 'fog lasts 30% longer' },
          { name: 'I know your childhood fears...', why: '25% more liquid emotions, some Ancient' },
          { name: 'Come on! Face me!', why: 'killing unique monsters pauses the mirror timer' },
        ],
      },
    ],
    sell: [
      { name: 'Simulacrum' },
      { name: 'Simulacrum Splinter' },
      { name: 'Concentrated Liquid Isolation' },
      { name: 'Concentrated Liquid Suffering' },
      { name: 'Concentrated Liquid Fear' },
      { name: 'Potent Liquid Ferocity' },
      { name: 'Potent Liquid Contempt' },
      { name: 'Liquid Despair' },
      { name: 'Liquid Disgust' },
    ],
    links: [
      {
        label: 'Delirium Tablets: bigger splinter stacks',
        icon: 'Simulacrum Splinter',
        search: { type: 'Delirium Tablet', stats: [{ id: STAT.deliriumSplinterStack }] },
      },
      {
        label: 'Delirium Tablets: fog lasts longer',
        note: '"Delirium Fog in Map lasts # additional seconds before dissipating"',
        search: { type: 'Delirium Tablet', stats: [{ id: STAT.deliriumFogLonger }] },
      },
    ],
    combines: [
      { from: 'Simulacrum Splinter', count: 300, to: 'Simulacrum', how: 'A full stack of 300 splinters combines into a Simulacrum.' },
    ],
    tips: [
      'Liquid emotions vary hugely: Concentrated ones are worth many times the Diluted ones. Check the tiles before you use or vendor them.',
      'Delirium on top of Breach (the "200% Delirium" in the high-budget Breach setup) is a classic juicing combo.',
    ],
    pitfalls: ['Since 1.0 Delirium monsters no longer spawn in boss arenas, so don\'t count on the map boss fight for splinters.'],
    sources: [PATCH_NOTES, { label: 'Simulacrum splinters (Sportskeeda)', url: 'https://www.sportskeeda.com/mmo/path-exile-2-simulacrum-splinters-poe2' }, NINJA],
  },
  {
    id: 'exchange-flipping',
    title: 'Currency Exchange flipping',
    tier: 2,
    mechanic: 'Market (no combat)',
    icon: 'Exalted Orb',
    ratings: { cost: 3, difficulty: 3, output: 2 },
    summary:
      'Buy a little under the going rate and sell a little over it on the in-game Currency Exchange. Small margins, but it runs while you map and scales with your capital.',
    needs: ['Starting capital: a few divines makes it worth the time', 'Gold for exchange fees'],
    cost: 'Capital tied up in orders, plus gold fees.',
    output: 'A few percent per completed flip on busy markets.',
    steps: [
      { text: 'Pick busy markets: Divine, Exalted and Chaos Orbs, and popular omens and fragments. Each tile shows its daily volume.' },
      {
        text: 'Check the rate and its recent history.',
        detail: 'Price check any currency (Ctrl+E, or your own hotkey): the app shows its 7-day and 24-hour chart.',
      },
      { text: 'Place a buy order a little under the going rate, and a sell order a little over it.' },
      { text: 'Collect filled orders, re-list, repeat. Count the gold fee in your margin.' },
      { text: 'Move profit into Divine Orbs regularly.' },
    ],
    sell: [
      { name: 'Divine Orb' },
      { name: 'Exalted Orb' },
      { name: 'Chaos Orb' },
      { name: 'Orb of Annulment' },
      { name: 'Omen of Whittling' },
      { name: 'Omen of Light' },
    ],
    links: [],
    tips: [
      'Exalted Orbs lost much of their divine value in the first month of past leagues. Buy exalts when you need them rather than saving in them.',
      'Launch week is volatile: rates swing hour to hour, so keep orders small until they settle.',
    ],
    pitfalls: [
      'Don\'t flip thin markets. If an item trades a few times a day, your order sits while the price moves away.',
      'Trade site bulk listings are full of 1:1 placeholders and troll prices. Trust the exchange rate, not one listing.',
    ],
    sources: [EARLY_FARM, NINJA],
  },

  // ---------------------------------------------------------------- Tier 3
  {
    id: 'grand-expeditions',
    title: 'Grand Expeditions with logbooks',
    tier: 3,
    mechanic: 'Expedition',
    icon: 'Aldur\'s Legacy',
    ratings: { cost: 3, difficulty: 3, output: 4 },
    summary:
      'Spend Expedition Logbooks to reveal Grand Expeditions, stack strong runes on the remnants inside, and finish on the big runed remnant. Aldur\'s Legacy runes and Perfect Flux are the jackpots.',
    needs: [
      'Expedition tree well along: stacking runes needs "Double or Nothing: Double", after the pinnacle kill',
      'A build for juiced T15/T16 maps',
    ],
    cost: 'Logbooks (farmed or bought), Irradiated Tablets and juiced waystones; optionally Aldur\'s Saga.',
    output: 'Aldur\'s Legacy runes, Perfect Flux, augments, runes and currency.',
    setups: [
      {
        label: 'Low budget',
        lines: [
          'No Aldur\'s Saga',
          'Waystone: T15/T16 + Item Rarity, Monster Rarity and Effectiveness',
          'Irradiated Tablet 1: 2 additional random modifiers + Item Rarity',
          'Irradiated Tablets 2-3: Monster Rarity + Effectiveness',
        ],
      },
      {
        label: 'High budget',
        lines: [
          'Aldur\'s Saga',
          'Irradiated Tablet 1: 2 additional random modifiers + Item Rarity + Effectiveness',
          'Irradiated Tablet 2: 2 additional random modifiers + Monster Rarity',
          'Irradiated Tablet 3: 2 additional random modifiers + Effectiveness',
        ],
      },
    ],
    steps: [
      { text: 'Farm logbooks with the Alch-and-go Expedition guide, or buy them with the button below.' },
      {
        text: 'Use a logbook to reveal maps on the Atlas. The number of Rumours decides how many Grand Expeditions you get.',
        detail: 'Switch "Expanding Territory" to Expeditions while you do this, and back to Remnants afterwards.',
      },
      {
        text: 'Add Aldur\'s Saga for extra modifiers if your budget allows.',
        detail: 'The other Sagas (Medved\'s, Vorana\'s, Uhtred\'s, Olroth\'s) guarantee a boss map in place of a Grand Expedition; use them only when you want that boss.',
      },
      { text: 'Inside, path through as many remnants as you can. Take the best runes early and reroll bad choices with Liquid Verisium.' },
      { text: 'Stack as many strong runes as you can, then hit the biggest runed remnant at the end for the payout.' },
      {
        text: 'On the Runes of Aldur reward page, press Ctrl+Q.',
        detail: 'The app prices every reward row from the Currency Exchange and outlines the most valuable one.',
      },
    ],
    atlas: [
      {
        tree: 'Expedition tree',
        subtree: 'Expedition',
        note: 'picks from the 0.5.5 guide; every node is still on the 1.0 tree',
        nodes: [
          { name: 'Steady Development: Remnants' },
          { name: 'Sown Seeds', why: 'logbooks' },
          { name: 'Strategic Advantage: Speed' },
          { name: 'Expanding Territory: Remnants', why: 'switch to Expeditions when using a logbook' },
          { name: 'Calculated Investment: Power' },
          { name: 'Feeling Lucky?', why: 'unlocks Liquid Verisium at the vendor' },
          { name: 'Double or Nothing: Double', why: 'stacks runes; after the pinnacle kill' },
          { name: 'Cultivate the Sea', why: 'ocean and island maps also count as another biome' },
        ],
      },
    ],
    sell: [
      { name: 'Aldur\'s Legacy' },
      { name: 'Perfect Flux' },
      { name: 'Emergent Vigour' },
      { name: 'Emergent Possibility' },
      { name: 'Carved Majesty' },
      { name: 'Greater Rune of Leadership' },
      { name: 'Void Flux' },
      { name: 'Liquid Verisium' },
    ],
    buy: [{ name: 'Expedition Logbook' }, { name: 'Aldur\'s Saga' }, { name: 'Liquid Verisium' }],
    links: [
      {
        label: 'Irradiated Tablets with Item Rarity',
        icon: 'Aldur\'s Legacy',
        search: { type: 'Irradiated Tablet', stats: [{ id: STAT.mapRarity }] },
      },
      {
        label: 'Irradiated Tablets with Monster Rarity',
        search: { type: 'Irradiated Tablet', stats: [{ id: STAT.monsterRarity }] },
      },
    ],
    tips: [
      'Rune priority from 0.5.5: S+ Opulent; S Power, Death, Bond and Oath; A Time and Rebirth; then purple runes, then blue.',
      'Expedition\'s pinnacle boss still gives its full Atlas points in 1.0; the other league bosses dropped to 3.',
    ],
    pitfalls: [
      'Since 1.0 Aldur\'s Legacy runes are socket-bound and can\'t go into the unique they came from.',
      'The 0.5.5 "Cultivate the Sea: Desert" pick leaned on biome nodes from the old core tree, which 1.0 rebuilt. Check which biome is best now.',
    ],
    sources: [SCORPIUS, PATCH_NOTES, NINJA],
  },
  {
    id: 'anomaly-lineage',
    title: 'Anomaly maps for Lineage support gems',
    tier: 3,
    mechanic: 'Atlas anomalies',
    icon: 'Rakiata\'s Flow',
    ratings: { cost: 3, difficulty: 4, output: 4 },
    summary:
      'Special Atlas maps each have a chance to drop a specific Lineage support gem worth many divines. Unlock them, juice them for map-boss loot, and don\'t die: since 1.0 they fail on death and can\'t be repeated.',
    needs: ['A safe build: one death and the map is gone', 'Waystone sustain'],
    cost: 'Two Overseer Tablets and a Mastered Domain (unique Irradiated Tablet), plus T15/T16 waystones.',
    output: 'Lineage support gems (a lottery) and waystones.',
    steps: [
      {
        text: 'Find the anomalies on the Atlas and unlock them.',
        detail:
          'Jade Isles: activate a Karui Beacon in a nearby map. Sacred Reservoir: activate three Temporal Tethers nearby. Derelict Mansion: activate the Hengestones nearby. Sealed Vault: find an Idol of Estazunti in a connected map.',
      },
      { text: 'Roll the waystone for Waystone drop chance, and leave off any mod that can kill you.' },
      {
        text: 'Slot two Overseer Tablets and a Mastered Domain.',
        detail: 'Tablet mods to look for: Monster Rarity, Effectiveness, and above all "increased Quantity of Waystones dropped by Map Bosses".',
      },
      { text: 'Run the map carefully and kill the boss.' },
      {
        text: 'Each anomaly has its own gem.',
        detail: 'Jade Isles: Rakiata\'s Flow. Sacred Reservoir: Garukhan\'s Resolve. Derelict Mansion: Rigwald\'s Ferocity. Sealed Vault: Atalui\'s Bloodletting.',
      },
      { text: 'Sell Lineage gems on the Currency Exchange.' },
    ],
    atlas: [
      {
        tree: 'Atlas tree',
        subtree: 'Main',
        note: 'Forest Mastery is from the 0.5.5 guide, Divine Power from the 1.0 tree. The 0.5.5 guide also took Jado\'s Unforeseen Threats and Untold Histories; they aren\'t on the 1.0 Atlas tree, so look for them with the Atlas masters',
        nodes: [
          { name: 'Forest Mastery: Lineage Gems', why: 'Mastered Domain makes the map count as Forest' },
          { name: 'Divine Power', why: '15% chance anomaly bosses drop an extra Lineage Support' },
        ],
      },
    ],
    sell: [
      { name: 'Atalui\'s Bloodletting', note: 'Sealed Vault' },
      { name: 'Rakiata\'s Flow', note: 'Jade Isles' },
      { name: 'Rigwald\'s Ferocity', note: 'Derelict Mansion' },
      { name: 'Garukhan\'s Resolve', note: 'Sacred Reservoir' },
      { name: 'Idol of Estazunti', note: 'opens the Sealed Vault' },
    ],
    links: [
      {
        label: 'Overseer Tablets: more waystones from map bosses',
        icon: 'Rakiata\'s Flow',
        search: { type: 'Overseer Tablet', stats: [{ id: STAT.bossWaystones }] },
      },
      {
        label: 'Mastered Domain (unique Irradiated Tablet)',
        search: { name: 'Mastered Domain', type: 'Irradiated Tablet', unique: true },
      },
    ],
    tips: ['Since 1.0 The Patriarch Halls and The Matriarch Halls follow the same fail-on-death rule. Their drops aren\'t covered here yet.'],
    pitfalls: [
      'Since 1.0 The Jade Isles, Sacred Reservoir, Derelict Mansion, Sealed Vault, The Patriarch Halls and The Matriarch Halls can be failed, and can\'t be repeated after a death.',
      'Nothing is guaranteed: treat it as a lottery and keep your costs low.',
    ],
    sources: [SCORPIUS, PATCH_NOTES, NINJA],
  },
  {
    id: 'vaal-temple',
    title: 'Vaal Temple: rush Atziri',
    tier: 3,
    mechanic: 'Vaal Temple',
    icon: 'Atziri\'s Communion',
    ratings: { cost: 3, difficulty: 4, output: 4 },
    summary:
      'Farm Temple crystals in ordinary maps, then lay out your Vaal Temple so the path runs straight to Atziri. Her Lineage gem, Atziri\'s Communion, is one of the most valuable drops in the game, and the temple\'s Vaal currency sells well too.',
    needs: ['A build that kills the Architect and Atziri', 'Incursion tree points'],
    cost: 'Temple Tablets and alch-and-go T15/T16 corrupted waystones for crystal farming.',
    output: 'Atziri\'s Communion, theses, soul cores and Vaal crafting currency.',
    steps: [
      {
        text: 'Farm Temple crystals in normal maps.',
        detail: 'Any T15/T16 corrupted waystone and any Temple Tablets. Alch and go: juicing crystal maps isn\'t worth it.',
      },
      { text: 'Place pathing rooms through the middle tiles toward Atziri. Don\'t connect other rooms straight to the middle path.' },
      { text: 'Put other rooms on the left and right tiles, without spreading too far either way.' },
      {
        text: 'Path to the Architect and kill him for the Royal Access Chamber.',
        detail: 'Then place his other room as far left or right as you can. That limits where he can spawn next.',
      },
      { text: 'Keep placing pathing rooms toward Atziri, with spare rooms around the middle as sacrificial rooms.' },
      {
        text: 'Connect the Architect, the Royal Access Chamber and Atziri, then run the temple.',
        detail: 'Done right, you meet Atziri about every other run.',
      },
    ],
    atlas: [
      {
        tree: 'Incursion tree (Vaal Temple)',
        subtree: 'Incursion',
        note: 'picks from the 0.5.5 guide; every node is still on the 1.0 tree',
        nodes: [
          { name: 'Training and Preparation', why: 'higher temple level' },
          { name: 'Stolen Authority', why: 'a chance at Medallions' },
          { name: 'Protected Treasures', why: 'toward the Architect node' },
          { name: 'Offerings to the Queen' },
          { name: 'Military Reinforcements' },
          { name: 'Patrolling Legions' },
          { name: 'Loyal Gatekeepers', why: 'all the Vaal Beacon nodes' },
          { name: 'Expanded Designs', why: 'when you\'re ready for the Architect' },
          { name: 'Atziri\'s Assets: Heirlooms' },
        ],
      },
    ],
    sell: [
      { name: 'Atziri\'s Communion' },
      { name: 'Jiquani\'s Thesis' },
      { name: 'Guatelitzi\'s Thesis' },
      { name: 'Quipolatl\'s Thesis' },
      { name: 'Jiquani\'s Soul Core of Radiance' },
      { name: 'Opiloti\'s Soul Core of Assault' },
      { name: 'Vaal Cultivation Orb' },
      { name: 'Vaal Blacksmith\'s Infuser' },
      { name: 'Architect\'s Orb' },
      { name: 'Crystallised Corruption' },
    ],
    links: [
      {
        label: 'Temple Tablets',
        note: 'Any will do for crystal farming: cheapest first',
        icon: 'Vaal Cultivation Orb',
        search: { type: 'Temple Tablet' },
      },
    ],
    tips: ['Several 0.4 and 0.5 guides called the Temple the most lucrative farm, but only with a strict layout like the one above.'],
    pitfalls: [
      'Room names are 0.5.5\'s. Check them in 1.0 before you plan a layout.',
      'Since 1.0 an item can hold only one Soul Core of Quipolatl.',
    ],
    sources: [SCORPIUS, PATCH_NOTES, NINJA],
  },

  // ---------------------------------------------------------------- Tier 4
  {
    id: 'pinnacle-bosses',
    title: 'Pinnacle bosses: run your own keys',
    tier: 4,
    mechanic: 'Pinnacle bosses',
    icon: 'Simulacrum',
    ratings: { cost: 4, difficulty: 5, output: 5 },
    summary:
      'Once your build kills them safely, pinnacle bosses turn the keys you farm into league tree points, chase uniques and Reliquary Keys. Until then, sell the keys instead (Tier 1).',
    needs: ['A build that kills the boss without dying', 'The boss\'s key or fragments'],
    cost: 'The key\'s market price: see "What you need".',
    output: 'League tree points (3 per league boss since 1.0), chase uniques and Reliquary Keys.',
    steps: [
      {
        text: 'Pick a boss and get its key.',
        detail:
          'Simulacrum (Delirium), Breachstone (Xesht, Breach), An Audience with the King (The King in the Mists, Ritual), Faded, Weathered and Ancient Crisis Fragments (The Arbiter of Ash), Kulemak\'s Invitation (Abyss), Cowardly, Deadly and Victorious Fate (The Trialmaster), Sevira\'s three Signets (Sevira, Sovereign of Silas).',
      },
      { text: 'Kill each league boss once early: the first kills give the league tree points that unlock its best nodes.' },
      { text: 'Learn the fight before you spend an expensive key. A death usually costs the attempt.' },
      { text: 'Sell drops you won\'t use. Reliquary Keys named after the bosses often sell for many divines.' },
      { text: 'Keep score: if what you get back averages less than the key\'s price, sell keys instead.' },
    ],
    sell: [
      { name: 'Azmeri Reliquary Key' },
      { name: 'Zarokh\'s Reliquary Key: Against the Darkness' },
      { name: 'The Arbiter\'s Reliquary Key' },
      { name: 'The Trialmaster\'s Reliquary Key' },
      { name: 'Xesht\'s Reliquary Key' },
      { name: 'Ritualistic Reliquary Key' },
    ],
    buy: [
      { name: 'Simulacrum' },
      { name: 'Breachstone' },
      { name: 'An Audience with the King' },
      { name: 'Faded Crisis Fragment' },
      { name: 'Weathered Crisis Fragment' },
      { name: 'Ancient Crisis Fragment' },
      { name: 'Kulemak\'s Invitation' },
      { name: 'Cowardly Fate' },
      { name: 'Deadly Fate' },
      { name: 'Victorious Fate' },
      { name: 'Sevira\'s First Signet' },
      { name: 'Sevira\'s Second Signet' },
      { name: 'Sevira\'s Third Signet' },
    ],
    links: [],
    tips: ['Practice on the cheaper keys first: compare prices under "What you need".'],
    pitfalls: ['Since 1.0 a league pinnacle boss gives 3 league tree points, down from 6. Expedition\'s is unchanged.'],
    sources: [PATCH_NOTES, { label: 'The Currency Meta (maxroll, archived)', url: 'https://maxroll.gg/poe2/meta/currency-meta' }, NINJA],
  },
  {
    id: 'ritual-belts',
    title: 'Ritual: chase Headhunter and Mageblood',
    tier: 4,
    mechanic: 'Ritual',
    icon: 'Head of the King',
    ratings: { cost: 5, difficulty: 3, output: 5 },
    summary:
      'The big-budget Ritual farm rerolls as many altar windows as it can afford, looking for the belts only Ritual sells. Tainted rituals carry more belts, so the whole setup leans on them.',
    needs: ['Ritual tree finished, pinnacle nodes included', 'Divines to spend on tablets and Head of the King'],
    cost: 'Head of the King, city maps, and four Ritual Tablets with 3 additional rerolls.',
    output: 'Headhunter or Mageblood (rare), plus a steady stream of omens.',
    setups: [
      {
        label: 'Omen-hunting',
        lines: [
          'Head of the King, city maps, T15/T16 corrupted with as much Pack Size as you can',
          'Tablets 1-2: 3 additional rerolls + increased chance to be Omens',
          'Tablet 3: 3 additional rerolls + reduced reroll cost',
          'Tablet 4: Freedom of Faith',
        ],
      },
      {
        label: 'Balanced',
        lines: [
          'Head of the King, city maps, T15/T16 corrupted with as much Pack Size as you can',
          'Tablet 1: 3 additional rerolls + reduced deferring cost',
          'Tablet 2: 3 additional rerolls + reduced reroll cost',
          'Tablet 3: 3 additional rerolls + increased chance to be Omens',
          'Tablet 4: Freedom of Faith',
        ],
      },
    ],
    steps: [
      {
        text: 'Take "Traveller\'s Woe: Tainted" and "Spreading Darkness" on the Ritual tree.',
        detail: 'Tainted rituals hold more belts; Spreading Darkness makes a ritual 50% likely to offer what it lists.',
      },
      { text: 'Run city maps with Head of the King and four tablets (see Setups).' },
      { text: 'Reroll every window you can afford and defer anything valuable.' },
      { text: 'Buy Headhunter or Mageblood the moment one shows up; sell omens to keep the farm funded.' },
    ],
    sell: [
      { name: 'Omen of Chance' },
      { name: 'Omen of Whittling' },
      { name: 'Omen of Sinistral Annulment' },
      { name: 'Omen of Dextral Annulment' },
    ],
    buy: [{ name: 'Head of the King' }],
    links: [
      { label: 'Headhunter listings', note: 'What the chase is worth today', search: { name: 'Headhunter', type: 'Heavy Belt', unique: true } },
      { label: 'Mageblood listings', search: { name: 'Mageblood', type: 'Utility Belt', unique: true } },
      {
        label: 'Ritual Tablets with an extra reroll',
        icon: 'Omen of Whittling',
        search: { type: 'Ritual Tablet', stats: [{ id: STAT.ritualExtraReroll }] },
      },
      { label: 'Freedom of Faith (unique Ritual Tablet)', search: { name: 'Freedom of Faith', type: 'Ritual Tablet', unique: true } },
    ],
    tips: ['Watch for Sacred Flame and Rathpith Globe in the favours too.', '"Invigorated Sacrifices: Attrition" makes ritual monsters stronger for more tribute.'],
    pitfalls: ['Belts are rare. Budget for many dry maps, and stop if omen sales stop covering the tablets.'],
    sources: [SCORPIUS, NINJA],
  },
];

/** Every item name a guide refers to, for price and art lookups. */
export function guideItemNames(guides: FarmGuide[] = GUIDES): string[] {
  const names = new Set<string>();
  for (const g of guides) {
    names.add(g.icon);
    for (const i of g.sell) names.add(i.name);
    for (const i of g.buy ?? []) names.add(i.name);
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
