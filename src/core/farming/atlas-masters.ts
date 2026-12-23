/**
 * The three Atlas masters' passives, laid out the way the game's master panel
 * lays them out: four rows of three, top to bottom. Each row opens as you do
 * that master's missions, and any four of the twelve can be taken at once.
 *
 * The order inside a row is not the order of the passives' ids (Doryani's top
 * row is Keystone 3, 1, 2). Checked on the game's Doryani panel (22 Dec 2026,
 * a screenshot of the player's own) against maxroll's planner, which lays out
 * all three the same way; Hilda's and Jado's rows are from that planner.
 * The text is the game's, from poe2db's Atlas Masters page (22 Dec 2026), one
 * entry per line the game shows. How each master is met is from the same
 * page, in our words.
 */
import { ATLAS_ICON_BASE } from './atlas';
import type { MasterName } from './types';

/** Points to spend on a master's passives at once. */
export const MASTER_POINTS = 4;

export interface MasterPassive {
  /** The game's id, which is also the art's file name: DoryaniKeystone1. */
  id: string;
  name: string;
  lines: readonly string[];
}

export interface AtlasMasterInfo {
  name: MasterName;
  /** The panel's title in game. */
  title: string;
  /** How to meet the master. */
  unlock: string;
  /** Four rows of three, as the panel shows them. */
  rows: readonly (readonly MasterPassive[])[];
}

const p = (id: string, name: string, ...lines: string[]): MasterPassive => ({ id, name, lines });

export const ATLAS_MASTERS: Record<MasterName, AtlasMasterInfo> = {
  Doryani: {
    name: 'Doryani',
    title: "Doryani's Science",
    unlock: 'Clear a Corruption Nexus on the Atlas.',
    rows: [
      [
        p('DoryaniKeystone3', 'Evolutionary Pressure',
          '1% increased Rarity of Items Dropped by Monsters per Explicit Modifier on the Map',
          '2% increased Effectiveness of Monsters per Explicit Modifier on the Map',
          'Rare Monsters have a 3% increased chance of Monster Modifiers per Explicit Modifier on the Map'),
        p('DoryaniKeystone1', 'Stitch the Flesh', 'Your Maps have an additional Revival, up to 6'),
        p('DoryaniKeystone2', 'Archaic Corruption',
          '13% chance when Corrupting Essences to Corrupt them an additional time',
          'Monsters released from Essences are Corrupted'),
      ],
      [
        p('DoryaniKeystone5', 'Disengaged Safeties', 'Map Areas are Irradiated'),
        p('DoryaniKeystone4', 'Improved Calibration',
          'Waystones have 25% more effect of Prefix Modifiers or 25% more effect of Suffix Modifiers when opening Maps'),
        p('DoryaniKeystone6', 'Careful Procurement', 'Magic Monster Packs have 35% chance to have an additional Modifier'),
      ],
      [
        p('DoryaniKeystone8', 'Mechanical Guardians',
          'Non-Unique Strongboxes are guarded by a dormant Construct',
          'These Strongboxes only roll Modifiers which apply to the Construct',
          'Opening the Strongbox activates the Construct',
          'Strongboxes have 2% increased Item Quantity per Modifier'),
        p('DoryaniKeystone9', 'Hidden Patterns', '10% chance when completing a Map to make nearby Maps accessible'),
        p('DoryaniKeystone7', 'Volatile Connection', '15% chance areas are Cleansed or Corrupted'),
      ],
      [
        p('DoryaniKeystone12', 'Head of the Snake',
          'Pinnacle Bosses have 25% chance to drop an additional Unique item',
          'Players may not Revive during Pinnacle Boss Encounters',
          'Powerful Map Bosses have 5% chance when defeated to reveal a nearby Citadel'),
        p('DoryaniKeystone10', 'Dam the River',
          'Azmeri Spirits may Influence Rare monsters',
          'Azmeri Spirits only Possess monsters after reaching maximum empowerment'),
        p('DoryaniKeystone11', 'Remnants of Greatness',
          'Map Bosses have 20% chance to be guarding a Precursor Terraformer which can be used to change the biome of a group of maps nearby'),
      ],
    ],
  },
  Hilda: {
    name: 'Hilda',
    title: "Hilda's Hunting",
    unlock: "Visit Hilda's Campsite, south-west of where your Atlas starts.",
    rows: [
      [
        p('HildaKeystone1', 'Breeding Season',
          '15% increased Rare Monsters',
          'Rare Monsters have 25% increased chance of Monster Modifiers'),
        p('HildaKeystone2', 'Mighty Prey', '25% chance to upgrade Map Bosses to Powerful Map Bosses'),
        p('HildaKeystone3', 'Contagious Carrion',
          'Essences have 25% chance to transfer to a random Unique Monster when the Essence Monster is slain'),
      ],
      [
        p('HildaKeystone5', 'Soul Eaters', 'Map Bosses have 2% increased Effectiveness per 100 Power of Monsters slain in the Area'),
        p('HildaKeystone4', 'Dangerous Game', 'Rogue Exiles have 20% chance to Flee to an adjacent Map and upgrade their Equipment'),
        p('HildaKeystone6', 'Will of the Draíocht', 'Azmeri Spirits cannot Possess Rare Monsters'),
      ],
      [
        p('HildaKeystone9', 'Lethal Adaptation', '40% increased Effectiveness of Unique Monsters with Modifiers'),
        p('HildaKeystone7', 'Call of the Spirits', 'Possessed Unique Monsters have 0.5% chance per empowerment to Release Spirits on death'),
        p('HildaKeystone8', 'Ancient Inscriptions',
          '8% increased effect of Explicit Modifiers on Tablets for each type of Tablet affecting Map area'),
      ],
      [
        p('HildaKeystone11', 'Gutting and Skinning',
          'Pinnacle Bosses may be scavenged for 5% chance to drop an additional Unique item',
          '1% chance Unique Monsters may be scavenged for a Unique item'),
        p('HildaKeystone12', 'Claimed Territories',
          "Overlord's Influence and Overlord's Domain Atlas Passive Skills have 45% chance to add twice as much content"),
        p('HildaKeystone10', 'Patient Battue',
          '25% chance 1 Rare Monster is replaced by a random Map Boss',
          '5% chance 3 additional Rare Monsters are replaced by a random Map Boss'),
      ],
    ],
  },
  Jado: {
    name: 'Jado',
    title: "Jado's Spycraft",
    unlock: 'Complete an Anomaly map near where your Atlas starts.',
    rows: [
      [
        p('JadoKeystone3', 'Unexpected Missions',
          'Corrupted Waystones open Maps with 1 additional random Modifiers',
          'Corrupted Waystones open a Random Map Area when used on Basic Maps'),
        p('JadoKeystone2', 'In The Wrong Hands', 'Powerful Map Bosses drop an additional unique item'),
        p('JadoKeystone1', 'Trove Seekers',
          '100% increased amount of Rare Chests',
          'Strongboxes have 100% increased chance to be Unique'),
      ],
      [
        p('JadoKeystone5', 'Mysterious Gifts',
          'Rare Strongbox Monsters have 5% chance to drop a Cryptic Key',
          'Unique Monsters have 1% chance to drop a Cryptic Key'),
        p('JadoKeystone6', 'Secrets of the Azmeri',
          'Players that kill Possessed monsters are Possessed by one Non-Released Spirit for 2 seconds per 10 empowerment of the Azmeri Spirit',
          'Players may only be Possessed by one Azmeri Spirit this way',
          '50% reduced maximum empowerment of Azmeri Spirits'),
        p('JadoKeystone4', 'Unforeseen Threats', '5% chance on completing Maps for a nearby Anomaly Map to be revealed'),
      ],
      [
        p('JadoKeystone7', 'Partial Translations',
          'Randomly gain between 0 and 40% increased effect of Explicit Modifiers on Tablets'),
        p('JadoKeystone9', 'Long Days', '20% more chance of Random Extra Content'),
        p('JadoKeystone8', 'Stolen Relics',
          'Unique Strongboxes may be the Legacy of the Order, dropping a Twilight Reliquary Key'),
      ],
      [
        p('JadoKeystone12', 'Ancient Activations',
          'Powerful Map Bosses have 5% chance to add an Ancient Modifier to a nearby Map'),
        p('JadoKeystone10', 'Keen Appraisal', '50% increased Exceptional Items found'),
        p('JadoKeystone11', 'Untold Histories',
          '35% increased chance to find Lineage Supports',
          'Pinnacle Bosses take 35% less Damage',
          'Pinnacle Bosses have an 50% increased chance to drop Lineage Supports'),
      ],
    ],
  },
};

export interface MasterPassiveAt {
  passive: MasterPassive;
  /** 0-based row and column in the panel. */
  row: number;
  col: number;
}

/** A master's passive by name (any case), with where the panel shows it. */
export function masterPassive(master: MasterName, name: string): MasterPassiveAt | undefined {
  const want = name.trim().toLowerCase();
  const rows = ATLAS_MASTERS[master].rows;
  for (let row = 0; row < rows.length; row++) {
    const col = rows[row]!.findIndex((x) => x.name.toLowerCase() === want);
    if (col >= 0) return { passive: rows[row]![col]!, row, col };
  }
  return undefined;
}

/** The passive's art: lit as the game shows a taken one, or plain. */
export function masterPassiveArt(id: string, lit: boolean): string {
  const file = lit ? id.replace('Keystone', 'KeystoneActive') : id;
  return `${ATLAS_ICON_BASE}Art/2DArt/SkillIcons/passives/AtlasMasters/${file}.webp`;
}
