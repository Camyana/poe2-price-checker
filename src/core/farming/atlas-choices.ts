/**
 * The options of the Atlas choice nodes (the keystones where you pick one of
 * several bonuses), in the game's order. In game a choice node shows the
 * number of the option taken, 1 for the first, so the guides say "option 3"
 * where the player will look for a 3 on the node.
 *
 * Each option is [its name, its text in game]. The name is the game's own
 * (the node's title reads "Lord of the Pit: Agitation" once it is taken); the
 * text is what the node's tooltip lists for it, a line per "\n".
 *
 * Hand-written: RePoE's export (atlas-tree.json) has the choice nodes but not
 * their options. The order and names are the game files' passive variants for
 * the 1.0 trees, the texts the game's (22 Dec 2026: read from maxroll's planner
 * data and poe2db, which agree, and checked in game: Balance of Power: Ulaman
 * shows 3, Vile Treasures: Omens 2, Lord of the Pit: Agitation 2, with the
 * same option texts). The Journey Ahead's Rarity text is written from its stat
 * (15% item rarity), which has no text of its own. Patch 1.0.1's changes
 * (Armaments of Evil, On the Wind: Trapped) are from poe2way.com's and poe2db's
 * pages of the nodes, 24 Dec 2026, not checked in game. Update it with the tree.
 */
import type { AtlasTreeId } from './atlas';

/** [name, text]: the text's lines joined by "\n". */
export type AtlasChoiceOption = readonly [name: string, text: string];

export const ATLAS_CHOICES: Record<AtlasTreeId, Record<string, readonly AtlasChoiceOption[]>> = {
  Main: {
    'Blood on the Stones': [
      ['Bosses', 'Summoning Circle Bosses are Powerful'],
      ['Guardians', 'Summoning Circle Runes are guarded by 2 Packs of Random Monsters'],
    ],
    'Corrupted Lattices': [
      ['Stable Prison', 'Corrupting Essences cannot immediately release the Monster and will always change their Essences'],
      ['Duplication', 'Monsters Released from Corrupted Essences have 25% chance to be Duplicated'],
      ['Deepened Corruption', 'Corrupting Essences Corrupts them an additional time'],
      ['Ruptured Flesh', 'When Corrupting Essences would release Rare Monsters they are instead immediately killed'],
    ],
    "Craftsman's Creed": [
      ['Strength of Arm', 'Strength'],
      ['Skill of Hand', 'Dexterity'],
      ['Sharpness of Mind', 'Intelligence'],
      ['Starkness of Heart', 'No additional Prefix Modifiers'],
    ],
    'Crystalline Patterns': [
      ['Battle', 'Greater Essence of Battle and Perfect Essence of Battle'],
      ['Sorcery', 'Greater Essence of Sorcery and Perfect Essence of Sorcery'],
      ['Alacrity', 'Greater/Perfect Essence of Haste and Greater/Perfect Essence of Alacrity'],
      ['Infinite', 'Greater Essence of the Infinite and Perfect Essence of the Infinite'],
      ['Seeking', 'Greater Essence of Seeking and Perfect Essence of Seeking'],
      ['Opulence', 'Greater Essence of Opulence and Perfect Essence of Opulence'],
      ['Command', 'Greater Essence of Command and Perfect Essence of Command'],
    ],
    'Desert Mastery': [
      ['Alchemy', '20% chance base Regal Orbs drop as Alchemy Orbs'],
      ['Regal', '20% chance Alchemy Orbs drop as base Regal Orbs'],
      ['Effectiveness', '10% increased Effectiveness of Monsters'],
    ],
    'Divined Blessing': [
      ['Seeking Shrine', '15% increased Rarity of Items Dropped by Shrine Worshippers\nSeeking Shrines'],
      ['Enlightening Shrine', '15% increased Experience from Shrine Worshippers\nEnlightening Shrines'],
      ['Gloom Shrine', 'Hits against Shrine Worshippers Gain 15% of Damage as Extra Chaos Damage\nGloom Shrines'],
    ],
    'Essence Dowsing': [
      ['Body', 'Greater Essence of the Body and Perfect Essence of the Body'],
      ['Mind', 'Greater Essence of the Mind and Perfect Essence of the Mind'],
      ['Enhancement', 'Greater Essence of Enhancement and Perfect Essence of Enhancement'],
      ['Abrasion', 'Greater Essence of Abrasion and Perfect Essence of Abrasion'],
      ['Flames', 'Greater/Perfect Essence of Flames and Greater/Perfect Essence of Insulation'],
      ['Ice', 'Greater/Perfect Essence of Ice and Greater/Perfect Essence of Thawing'],
      ['Electricity', 'Greater/Perfect Essence of Electricity and Greater/Perfect Essence of Grounding'],
      ['Ruin', 'Greater Essence of Ruin and Perfect Essence of Ruin'],
    ],
    'Evolving Throngs': [
      ['Adaptation', 'Magic Monster Packs have 25% chance to have an additional Modifier'],
      ['Swarm', '30% increased Magic Pack Size'],
    ],
    'Fabled Showdown': [
      ['Favour the Hero', '25% chance Shrine Buffs are reapplied when entering the Boss arena'],
      ['Favour the Villain', '25% chance Shrine Buffs are instead applied to the Boss when activated, granting an additional reward'],
    ],
    'Forest Mastery': [
      ['Uncut Gems', '60% increased chance to find Uncut Gems'],
      ['Lineage Gems', '60% increased chance to find Lineage Supports'],
      ['Rare Monsters', '18% increased Rare Monsters'],
    ],
    'Gift of the Cleansed': [
      ['Shrines', '100% increased chance of Shrines\n50% increased Effect of Buffs granted by Shrines\n25% chance for Shrines to have an additional Effect'],
      ['Summoning Stones', '100% increased chance of Summoning Circles\nSummoning Circle Bosses have 25% chance to have an additional Monster Modifier\nSummoning Circle Bosses with additional Monster Modifiers have a 5% chance to drop a Fracturing Orb'],
      ['Azmeri Spirits', '100% increased chance of Azmeri Spirits\n100% increased chance for Azmeri Spirits to be Sacred Spirits\n50% increased Azmeri Spirit empowerment when defeating Spirit-Influenced Monsters'],
    ],
    'Grass Mastery': [
      ['Greater Currency', '12% chance Basic Currencies are upgraded to Greater Currencies'],
      ['Perfect Currency', '6% chance Greater Currencies are upgraded to Perfect Currencies'],
      ['Effectiveness', '20% increased Effectiveness of Monsters'],
    ],
    'Heart of Corruption': [
      ['Rogue Exiles', '100% increased chance of Rogue Exiles\nRogue Exiles are Corrupted'],
      ['Essences', '100% increased chance of Essences\nEssence Monsters in Corruption Areas have an additional Essence'],
      ['Strongboxes', '100% increased chance of Strongboxes\nStrongboxes are Rare, Corrupted and have maximum Modifiers\nStrongboxes have 2% increased Item Quantity per Modifier'],
    ],
    'History of the Ezomytes': [
      ['Eastern Phaaryl', 'Grass'],
      ['Northern Ezomyr', 'Swamp'],
    ],
    'History of the Faridun': [
      ['Vastiri Woes', 'Desert'],
      ['Mutewind Alliance', 'Mountain'],
    ],
    'History of the Precursors': [
      ['Cartography', 'An additional Tablet may be used\n25% reduced effect of Explicit Modifiers on Tablets'],
      ['Citadels', 'Defeat 5 Powerful Map Bosses to cause the Citadel Boss to reach their Pinnacle of Power'],
      ['Outskirts', 'Every second map completed gathers a Fragment of Precursor Power within the Citadel\nDefeating Citadel Bosses adds a League or Content modifier to a surrounding non-City Area for each Fragment of Precursor Power gathered'],
    ],
    'History of the Vaal': [
      ['Reign of the First Queen', 'Forest'],
      ['Grand Waterways', 'Water'],
    ],
    'Legendary Duels': [
      ['Renowned Weapons', 'Weapons'],
      ['Renowned Armours', 'Armour'],
      ['Renowned Jewelry', 'Jewellery'],
    ],
    'Mountain Mastery': [
      ['Tablets', '60% increased Quantity of Tablets found'],
      ['Runes', '60% increased Quantity of Runes found'],
      ['Rarity', '8% increased Rarity of Items found'],
    ],
    'Nemesis Rising': [
      ['Effectiveness', '25% increased Effectiveness of Rare Monsters in your Maps'],
      ['Monster Modifiers', 'Rare Monsters have 50% increased chance of Monster Modifiers'],
      ['Additional Rare Monster', 'Rare Monster Packs in your Maps have a 75% increased chance to have an Additional Rare Monster'],
      ['Rarity', '15% increased Rarity of Items Dropped by Rare Monsters'],
    ],
    'On the Wind': [
      ['Speed', 'Azmeri Spirits have 50% increased Movement Speed'],
      ['Stability', 'Azmeri Spirits no longer dematerialise when there are no players nearby'],
      ['Trapped', 'Natural Azmeri Spirits are trapped in brambles and cannot Influence monsters until they are released'],
    ],
    "Overlord's Domain": [
      ['Essence', '1 additional Essences'],
      ['Summoning Circle', 'A Summoning Circle Reactivation Runes'],
      ['Rogue Exile', '1 additional Rogue Exiles'],
    ],
    "Overlord's Influence": [
      ['Strongbox', '1 additional Strongboxes'],
      ['Shrine', '1 additional Shrines'],
      ['Azmeri Spirit', '1 additional Azmeri Spirits'],
    ],
    'Sacred Sap': [
      ['Purified', '25% increased chance for Azmeri Spirits in your Maps to be Sacred Spirits'],
      ['Commingled', 'Monsters Possessed by Sacred Spirits have 20% reduced chance to Release Spirits on death\nWhen a Monster is Possessed by a Sacred Spirit it is also Possessed by another random Spirit'],
      ['Distilled', '50% increased Azmeri Spirit empowerment when defeating Spirit-Influenced Monsters'],
    ],
    'Swamp Mastery': [
      ['Exalted', '30% chance Chaos Orbs drop as Exalted Orbs'],
      ['Chaos', '15% chance Exalted Orbs drop as Chaos Orbs'],
      ['Pack Size', '8% increased Pack Size'],
    ],
    // The 1.0 node: an older one of the same name listed Essences first.
    'The Chosen Path': [
      ['Strongboxes', 'Strongboxes'],
      ['Shrines', 'Shrines'],
      ['Azmeri Spirits', 'Azmeri Spirits'],
      ['Rogue Exiles', 'Rogue Exiles'],
      ['Essences', 'Essences'],
      ['Summoning Circles', 'Summoning Circles'],
    ],
    'The Journey Ahead': [
      ['Pack Size', '10% increased Pack Size'],
      ['Effectiveness', '25% increased Effectiveness of Monsters in your Maps'],
      ['Rarity', '15% increased Rarity of Items found in your Maps'],
    ],
    'Unseen Rivers': [
      ['Primal', 'Primal Spirits'],
      ['Wild', 'Wild Spirits'],
      ['Vivid', 'Vivid Spirits'],
    ],
    'Water Mastery': [
      ['Currency', 'Chests contain 20% increased Currency'],
      ['Jewellery', 'Chests contain 20% increased Jewellery'],
      ['Gold', '60% increased Gold found'],
    ],
    'Well-equipped Opponents': [
      ['Strength', 'Strength'],
      ['Dexterity', 'Dexterity'],
      ['Intelligence', 'Intelligence'],
    ],
  },
  Abyss: {
    'Armaments of Evil': [
      ['Desecration', 'Tier 5 Rare Equipment dropped by Abyssal monsters have a Desecrated Modifier'],
      ['Double Desecration', '10% chance to add 2 Desecrated Modifiers'],
      ['Sockets', 'Guarantee maximum Sockets'],
    ],
    'Balance of Power': [
      ['Amanamu', 'Amanamu'],
      ['Kurgal', 'Kurgal'],
      ['Ulaman', 'Ulaman'],
      ['Anarchy', 'Any Faction'],
    ],
    'Lord of the Pit': [
      ['Proliferation', 'Abyss Pits are scattered throughout Areas with Abysses'],
      ['Agitation', 'Abyssal Monsters have 10% increased Effectiveness for each closed Pit, up to 100%'],
      ['Extension', 'Abysses have a 20% chance to contain an additional Abyss'],
    ],
    'Vile Treasures': [
      ['Eyes', 'Abyssal Eyes'],
      ['Omens', 'Omens'],
      ['Lineage Supports', 'Lineage Supports'],
    ],
  },
  Breach: {
    'Breeding Program': [
      ['Lavish Fruit', 'Lavish Wombgifts'],
      ['Ornate Fruit', 'Ornate Wombgifts'],
      ['Banded Fruit', 'Banded Wombgifts'],
      ['Signet Fruit', 'Signet Wombgifts'],
    ],
    'Shape the Chains': [
      ['Empower Rares', '30% increased Effectiveness of Rare Breach Monsters'],
      ['Bolster Strength', 'Breaches have 20% reduced Pack Size\n20% increased Effectiveness of Breach Monsters'],
      ['Grow Quantity', 'Breaches have 15% increased Pack Size'],
    ],
    'Sole Purpose': [
      ['Versatility', '100% increased damage of skills created'],
      ['Destruction', '50% increased number of skills created'],
    ],
    'Tear Open the Rift': [
      ['Major Breach', 'Consume an additional Breachstone to add Modifiers to all revealed Maps'],
      ['Minor Breach', 'Add a Modifier to one revealed Map'],
    ],
  },
  Delirium: {
    'Recurring Nightmares': [
      ['Always Different.', 'Maps within the Delirium Fog have +30% additional Deliriousness'],
      ['Always the Same.', 'Delirium Fog spreads to +4 additional Maps'],
    ],
  },
  Expedition: {
    'Calculated Investment': [
      ['Power', '25% chance Verisium Remnants count as affected by a Power Rune'],
      ['Experience', '5% increased Experience from Monsters per Runic Modifier'],
      ['Quantity', '1% increased Quantity of Items dropped by Monsters per Runic Modifier'],
    ],
    'Cultivate the Sea': [
      ['Water', 'Water'],
      ['Mountain', 'Mountain'],
      ['Grass', 'Grass'],
      ['Forest', 'Forest'],
      ['Swamp', 'Swamp'],
      ['Desert', 'Desert'],
    ],
    'Double or Nothing': [
      ['Double', '25% chance to add an additional Runic Modifier'],
      ['Nothing', 'Will not add Runic Modifiers'],
      ['Default', 'Adds a single Runic Modifier (no change)'],
    ],
    'Expanding Territory': [
      ['Remnants', '10% chance for an additional Verisium Remnant Encounter'],
      ['Expeditions', '25% increased chance of Expedition Encounters'],
    ],
    'Steady Development': [
      ['Remnants', 'Remnant'],
      ['Explosives', 'Explosive'],
    ],
    'Strategic Advantage': [
      ['Speed', 'Explosives only wait for 50% of Monsters to be slain before continuing'],
      ['Impact', 'Runic Monsters spawn with an additional 20% of Life missing'],
    ],
  },
  Incursion: {
    "Atziri's Assets": [
      ['Offerings', 'Vaal Unique Item'],
      ['Designs', 'Medallion'],
      ['Wealth', 'Temple Currency'],
      ['Heirlooms', '20% chance of an extra Atziri Unique'],
    ],
  },
  Ritual: {
    'Invigorated Sacrifices': [
      ['Repetition', 'Revived monsters from Rituals have 5% reduced penalty to Tribute granted'],
      ['Contrition', 'Skills from Ritual Altars deal 50% increased Damage\nRitual Altars offer 10% increased number of Favours'],
      ['Attrition', 'Revived monsters from Rituals have 20% increased Toughness and 10% increased Damage for each time they have been Revived\nRevived monsters from Rituals have 50% reduced penalty to Tribute granted'],
    ],
    "Traveller's Woe": [
      ['Contaminated', 'Contaminated'],
      ['Infested', 'Infested'],
      ['Tainted', 'Tainted'],
      ['Smothered', 'Smothered'],
      ['Sapping', 'Sapping'],
    ],
  },
};

export interface AtlasChoiceNode {
  /** The node's name, e.g. "Balance of Power". */
  node: string;
  /** Every option of the node, in the game's order: option 1 first. */
  options: { name: string; lines: string[] }[];
}

export interface AtlasChoice extends AtlasChoiceNode {
  /** The option to take, e.g. "Ulaman". */
  option: string;
  /** Its number in game, counting from 1. */
  number: number;
}

const lower = (t: string) => t.trim().toLowerCase();

/** A choice node's options, by the node's name; undefined for any other node. */
export function atlasChoiceNode(tree: AtlasTreeId, name: string): AtlasChoiceNode | undefined {
  const want = lower(name);
  for (const [node, options] of Object.entries(ATLAS_CHOICES[tree])) {
    if (lower(node) === want) return { node, options: options.map(([o, text]) => ({ name: o, lines: text.split('\n') })) };
  }
  return undefined;
}

/**
 * The option a guide pick takes. Picks name a choice as "Node: Option";
 * a plain node name, or an option the node doesn't have, gives undefined.
 */
export function atlasChoice(tree: AtlasTreeId, pick: string): AtlasChoice | undefined {
  const colon = pick.indexOf(':');
  if (colon < 0) return undefined;
  const node = atlasChoiceNode(tree, pick.slice(0, colon));
  const option = lower(pick.slice(colon + 1));
  const at = node?.options.findIndex((o) => lower(o.name) === option) ?? -1;
  return node && at >= 0 ? { ...node, option: node.options[at]!.name, number: at + 1 } : undefined;
}
