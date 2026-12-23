/**
 * Art for the things the guides draw that the Currency Exchange doesn't
 * list: tablets, unique tablets, trial keys. Paths are the game's art paths
 * (from the RePoE export and trade listings), served as webp by poe2db, the
 * same CDN as the Atlas node art. Checked to load, 22 Dec 2026.
 */
import { ATLAS_ICON_BASE } from './atlas';

const ART: Record<string, string> = {
  'Abyss Tablet': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletAbyss',
  'Breach Tablet': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletBreach',
  'Delirium Tablet': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletDelirium',
  'Expedition Tablet': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletExpedition',
  'Ritual Tablet': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletRitual',
  'Irradiated Tablet': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletGeneric',
  'Overseer Tablet': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletBoss',
  'Temple Tablet': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletIncursion',
  'Unforeseen Consequences': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletAbyssUnique1',
  'Wraeclast Besieged': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletBreachUnique1',
  'Freedom of Faith': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletRitualUnique1',
  'Forgotten By Time': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletExpeditionUnique1',
  'Mastered Domain': 'Art/2DItems/Currency/PrecursorTablets/PrecursorTabletMasteredDomain',
  'Waystone (Tier 15)': 'Art/2DItems/Maps/EndgameMaps/EndgameMap15',
  'Inscribed Ultimatum': 'Art/2DItems/Maps/UltimatumTrialItem',
  'Djinn Barya': 'Art/2DItems/Currency/Sanctum/BalbalaCoin1',
};

/** Art URL for an item the exchange doesn't list, or undefined. */
export function guideArt(name: string): string | undefined {
  const path = ART[name];
  return path ? `${ATLAS_ICON_BASE}${path}.webp` : undefined;
}
