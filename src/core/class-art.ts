/**
 * Class and ascendancy art for the dashboard's character card and the Path
 * of Building page: the round paintings the passive tree shows behind each
 * class and ascendancy. They are the game's art, so the app bundles none of
 * it: the page loads the one it needs from poe2db, which publishes the
 * game's files one picture each.
 */

export const CLASS_ART_BASE = 'https://cdn.poe2db.tw/image/Art/2DArt/BaseClassIllustrations/';

export interface ClassArt {
  /** The painting: a 1500 px square, the art round in it. */
  url: string;
}

/**
 * The game's file for each class and ascendancy (checked 2026-12-31). Most
 * classes have no painting of their own there, so those show one of their
 * ascendancies'.
 */
const FILES: Record<string, string> = {
  Witch: 'InfernalistAscendancy',
  Infernalist: 'InfernalistAscendancy',
  'Blood Mage': 'BloodMageAscendancy',
  Lich: 'LichAscendancy',
  'Abyssal Lich': 'LichAbyssalAscendancy',
  Ranger: 'DeadeyeAscendancy',
  Deadeye: 'DeadeyeAscendancy',
  Pathfinder: 'PathfinderAscendancy',
  Duelist: 'DuelistBaseIllustration',
  'Master at Arms': 'WeaponmasterAscendancy',
  Knight: 'KnightAscendancy',
  Shadow: 'ShadowBaseIllustration',
  Assassin: 'ShadowAssassinAscendancy',
  Infiltrator: 'ShadowInfiltratorAscendancy',
  Warrior: 'TitanAscendancy',
  Titan: 'TitanAscendancy',
  Warbringer: 'WarbringerAscendancy',
  'Smith of Kitava': 'SmithOfKitavaAscendancy',
  Sorceress: 'StormcallerAscendancy',
  Stormweaver: 'StormcallerAscendancy',
  Chronomancer: 'ChronomancerAscendancy',
  'Disciple of Varashta': 'DiscipleoftheDjinnAscendancy',
  Huntress: 'AmazonAscendancy',
  Amazon: 'AmazonAscendancy',
  'Spirit Walker': 'WildspeakerAscendancy',
  Ritualist: 'PrimalistAscendancy',
  Mercenary: 'WitchhunterAscendancy',
  Tactician: 'TacticianAscendancy',
  Witchhunter: 'WitchhunterAscendancy',
  'Gemling Legionnaire': 'GemlingAscendancy',
  Monk: 'InvokerAscendancy',
  'Martial Artist': 'MartialArtistIllustration',
  Invoker: 'InvokerAscendancy',
  'Acolyte of Chayula': 'AcolyteofChayulaAscendancy',
  Druid: 'ShamanAscendancy',
  Oracle: 'OracleAscendancy',
  Shaman: 'ShamanAscendancy',
};

const BY_NAME = new Map<string, ClassArt>(Object.entries(FILES).map(([name, file]) => [name.toLowerCase(), { url: `${CLASS_ART_BASE}${file}.webp` }]));

/** The art for a class or ascendancy as the log names it ("Infiltrator", "Shadow"), if known. */
export function classArt(name: string | undefined): ClassArt | undefined {
  return name ? BY_NAME.get(name.trim().toLowerCase()) : undefined;
}

/**
 * CSS background-size and background-position that show the painting. A zoom
 * above 1 crops in on its middle (the paintings have a dark rim, and a small
 * portrait reads better closer in).
 */
export function classArtCss(_art: ClassArt, zoom = 1): { size: string; position: string } {
  const size = `${Math.round(zoom * 10000) / 100}%`;
  return { size: `${size} ${size}`, position: '50% 50%' };
}
