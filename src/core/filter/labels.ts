/**
 * Plain-English names for the tags NeverSink-style filters put in rule
 * headers ("$type->exotic->exceptional $tier->overqual1q1"). Only labels:
 * the tags themselves are what the designer reads and writes.
 */

/** Tier lists ($type) by their full key. */
const TYPE_NAMES: Record<string, string> = {
  anyremaining: 'Everything else (catch-all)',
  artifact: 'Artifacts',
  chancing: 'Chancing bases',
  conditionalhide: 'Optional hiding',
  currency: 'Currency',
  'currency->catalysts': 'Catalysts',
  'currency->emotions': 'Distilled emotions',
  'currency->essence': 'Essences',
  'currency->leveling': 'Currency while levelling',
  'currency->omen': 'Omens',
  'currency->splinter': 'Splinters',
  'decorators->leveling->magic': 'Levelling: magic item highlights',
  'decorators->rareeg': 'Rare item highlights',
  'endgame->charms': 'Charms',
  'endgame->conditionalhiders->crafting': 'Optional hiding: crafting bases',
  'endgame->conditionalhiders->rare': 'Optional hiding: rares',
  'endgame->flasks': 'Flasks',
  'endgame->jewellery': 'Jewellery bases',
  'endgame->normalcraft->any': 'Crafting bases',
  'endgame->normalcraft->decorator': 'Crafting base highlights',
  'endgame->normalcraft->economy': 'Valuable crafting bases',
  'endgame->normalcraft->extra': 'More crafting bases',
  'endgame->salvagable': 'Worth salvaging (quality, sockets)',
  'exotic->exceptional': 'Exceptional bases (extra quality or sockets)',
  'exotic->state': 'Twice-corrupted items',
  exoticbases: 'Special bases',
  exoticmods: 'Rares with a sought-after mod',
  'fragments->generic': 'Fragments',
  'gear-tier-off': 'Tiered gear you switched off',
  gems: 'Gems',
  'gems->lineage': 'Lineage gems',
  'gems->special': 'Special gems',
  'gems->uncut': 'Uncut gems',
  gold: 'Gold',
  hidelayer: 'Hidden normal and magic gear (maps)',
  'jewels->generic': 'Jewels',
  legacytemp: 'Older league items',
  'leveling->charms': 'Levelling: charms',
  'leveling->decorators->rare': 'Levelling: rare highlights',
  'leveling->firstlevelsmagic': 'Levelling: first areas, magic',
  'leveling->firstlevelsnormal': 'Levelling: first areas, normal',
  'leveling->flasks->life': 'Levelling: life flasks',
  'leveling->flasks->mana': 'Levelling: mana flasks',
  'leveling->magic->remaining': 'Levelling: other magic items',
  'leveling->normalmagic->armours': 'Levelling: armour bases',
  'leveling->normalmagic->weapons': 'Levelling: weapon bases',
  'leveling->normalmagicremarkable': 'Levelling: notable normal and magic items',
  'leveling->progressivehide': 'Levelling: hidden as you outlevel them',
  'leveling->rare->armours': 'Levelling: rare armour',
  'leveling->rare->remaining': 'Levelling: other rares',
  'leveling->rare->universal': 'Levelling: rares',
  'leveling->rare->weapons': 'Levelling: rare weapons',
  'leveling->salvagable': 'Levelling: worth salvaging',
  lowstrictnessshowlayer: 'Shown on low strictness',
  'maplike->special': 'Special map items',
  miscmapitemsextra: 'Other map items',
  questlikeexception: 'Quest-like items',
  'rare->salvagable': 'Rares worth salvaging',
  'relics->generic': 'Relics',
  rr: 'Rare gear by item level',
  'rr->jewellery': 'Rare jewellery while levelling',
  'rr->jewelleryeg': 'Rare jewellery',
  'sockets->general': 'Runes, soul cores and talismans',
  'special->alwaysshow': 'Always shown',
  'specialcurrency->wombgifts': 'Wombgifts',
  uniques: 'Uniques',
  'ut->magic': 'Magic gear by mod tier',
  'ut->rare': 'Rare gear by mod tier',
  verisium: 'Verisium',
  'waystone->hiders': 'Hidden waystones',
  waystones: 'Waystones',
  xenotiering: 'Xeno items',
};

/** Tiers ($tier) that need a hand-written name. */
const TIER_NAMES: Record<string, string> = {
  exhide: 'Hidden (strictness)',
  restex: 'Unlisted items (catch-all)',
  any: 'Any',
  rest: 'The rest',
  final: 'Final catch-all',
  anyfinal: 'Final catch-all',
  hideable: 'Can be hidden',
  multispecialhigh: 'Mixed: one is Tier 1',
  multispecial: 'Mixed: one is Tier 2',
  earlyleague: 'Early league',
  overqual1q1: 'Best bases, 27%+ quality',
  overqual1q2: 'Any base, 21%+ quality',
  oversockt1s3: 'Best bases, 3+ sockets',
  oversockt1s2: 'Best bases, 2+ sockets',
  oversockt2s3: 'Any base, 3+ sockets',
  oversockt2s2: 'Any base, 2+ sockets',
  gamble: 'Your gamble bases',
  chancingoverqual: 'Chancing bases, 24%+ quality',
  chancingoversocket3: 'Chancing bases, 3+ sockets',
  chancingoversocket2: 'Chancing bases, 2+ sockets',
  superexoticbases: 'Rarest bases',
  kalandrabases: 'Kalandra bases',
  assassincoins: "Assassin's coins",
  pseudocrafts1: 'Bases with a fixed mod (top)',
  pseudocrafts2: 'Bases with a fixed mod',
  commonexoticbaseshigh: 'Common special bases, item level 82+',
  commonexoticbases: 'Common special bases',
  twicecorruptedrare: 'Twice-corrupted rares',
  twicecorruptedmagic: 'Twice-corrupted magic items',
  twicecorrupteduniques: 'Twice-corrupted uniques',
  corruptedrares: 'Corrupted rares',
  corruptedraresimplicit: 'Corrupted rares with an implicit',
  corrupteduniques: 'Corrupted uniques',
  // NeverSink shows every unique ring: the Loreweave vendor recipe takes them (Dec 19 2026).
  loreweaverecipe: 'Unique rings (Loreweave recipe)',
  any5modded: 'Corrupted with 5+ mods',
  fishingrod: 'Fishing rods',
  stackxl1lvl: 'Big piles while levelling (500+, early)',
  stackxl2lvl: 'Big piles while levelling (1000+)',
  normalmagicendgame: 'Normal and magic gear in maps',
  normalmagicendgameany: 'Normal and magic gear in maps',
  minionsceptresoptional: 'Sceptres for crafting, item level 81+ (optional)',
  regulargeardecorator: 'Gear highlight',
  magicdecoratorremover: 'Magic gear: no highlight',
  normaldecoratorremover: 'Normal gear: no highlight',
  idhider: 'Identified rares',
  hideweaponsbytype: 'Weapons you hid by type',
  vaultkeys: 'Vault keys',
  vaultkeysrare: 'Rare vault keys',
  superkeys: 'Pinnacle keys',
  logbookshigh: 'Expedition Logbooks',
  logbookslow: 'Expedition Logbooks (low level)',
  relickeyssafe: 'Relic keys',
  questitems: 'Quest items',
  questlike: 'Quest-like items',
  wisdom: 'Scrolls of Wisdom',
  wisdomstart: 'Scrolls of Wisdom (first areas)',
  sekhemaring: 'Sekhema ring',
  tinyrares: 'Small rares (rings, amulets, belts)',
  mediumrares1: 'Medium rares',
  mediumrares2: 'Medium rares',
  largerares: 'Large rares',
};

/** Words found inside tier tags, for names made up from their parts. */
const WORDS: Record<string, string> = {
  onehandmaces: 'One-hand maces',
  onehandswords: 'One-hand swords',
  twohandmaces: 'Two-hand maces',
  twohandswords: 'Two-hand swords',
  quarterstaves: 'Quarterstaves',
  shieldsar: 'Armour shields',
  shieldsares: 'Armour/energy shield shields',
  shieldsarev: 'Armour/evasion shields',
};

const DEFENCES: Record<string, string> = {
  ar: 'Armour',
  ev: 'Evasion',
  es: 'Energy shield',
  ares: 'Armour/energy shield',
  arev: 'Armour/evasion',
  eves: 'Evasion/energy shield',
};
for (const [k, v] of Object.entries(DEFENCES)) {
  TIER_NAMES[k] = `${v} bases`;
  TIER_NAMES[`${k}hider`] = `${v} bases (hidden)`;
}

const GROUP_LETTER: Record<string, string> = { a: 'best bases', b: 'good bases', c: 'other bases' };

/** Every tier list in title case, the way it used to be labelled, for tags this file does not know. */
function titleCase(key: string): string {
  return key
    .split('->')
    .map((p) => p.replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))
    .join(' › ');
}

export function typeName(key: string): string {
  return TYPE_NAMES[key.toLowerCase()] ?? titleCase(key);
}

/** "overqual1q1" → "Best bases, 27%+ quality"; "a" → "Tier A". */
export function tierName(tag: string): string {
  const t = tag.toLowerCase();
  if (TIER_NAMES[t]) return TIER_NAMES[t]!;
  if (WORDS[t]) return WORDS[t]!;
  let m: RegExpExecArray | null;
  if (/^[a-z]$/.test(t) || /^t\d+$/.test(t)) return `Tier ${t.replace(/^t(?=\d)/, '').toUpperCase()}`;
  if ((m = /^waystone_t(\d+)$/.exec(t))) return `Waystone tier ${m[1]}`;
  if ((m = /^deco_wsup_t(\d+)$/.exec(t))) return `Waystone tier ${m[1]}+ highlight`;
  if ((m = /^decomap(\d)(overleveled)?$/.exec(t))) return `Waystone highlight ${m[1]}${m[2] ? ' (over-levelled)' : ''}`;
  if ((m = /^gear(\d)([abc])$/.exec(t))) return `Mod tier ${m[1]}+, ${GROUP_LETTER[m[2]!]}`;
  if ((m = /^j(\d)([abc])$/.exec(t))) return `Jewellery mod tier ${m[1]}+, ${GROUP_LETTER[m[2]!]}`;
  if ((m = /^anyremaining(\d)(gear|j)$/.exec(t))) return `${m[2] === 'j' ? 'Jewellery' : 'Gear'} mod tier ${m[1]}+, any base`;
  if ((m = /^stack(\d)(lvl)?$/.exec(t))) return `Stack size ${m[1]}${m[2] ? ' while levelling' : ''}`;
  if ((m = /^t(\d+)_(top|other|a\d)$/.exec(t))) return `Tier ${m[1]}, ${m[2] === 'top' ? 'top' : m[2] === 'other' ? 'other' : `group ${m[2]!.toUpperCase()}`}`;
  if ((m = /^t(\d+)(ideallevel|onlevel|boss)$/.exec(t))) return `Tier ${m[1]}${{ ideallevel: ', ideal item level', onlevel: ', on level', boss: ', boss drops' }[m[2]!]}`;
  if ((m = /^jt(\d)(ideallevel)?$/.exec(t))) return `Jewellery tier ${m[1]}${m[2] ? ', ideal item level' : ''}`;
  if ((m = /^ilvl(\d+)(caster)?$/.exec(t))) return `Item level ${m[1]}+${m[2] ? ' (caster)' : ''}`;
  if ((m = /^(normal|magic)(\d+)$/.exec(t))) return `${m[1] === 'normal' ? 'Normal' : 'Magic'} ${Number(m[2]) >= 60 ? `item level ${m[2]}+` : m[2]}`;
  if ((m = /^cm(.+)$/.exec(t))) return `Sought-after mod: ${m[1] === '2handed' ? 'two-handed' : m[1] === 'casterweapons' ? 'caster weapons' : m[1]}`;
  if ((m = /^(quality2?)(armor|caster|martial|flask|charms)(any)?$/.exec(t))) {
    const what = { armor: 'armour', caster: 'caster gear', martial: 'weapons', flask: 'flasks', charms: 'charms' }[m[2]!];
    return `${m[1] === 'quality2' ? 'High quality' : 'Quality'} ${what}`;
  }
  if ((m = /^socketssmall(\d)$/.exec(t))) return `Sockets on small items ${m[1]}`;
  if ((m = /^(skill|spirit|support)(gemprogression)?(\d+|campaign|earlymaps)$/.exec(t))) {
    const kind = { skill: 'Skill gems', spirit: 'Spirit gems', support: 'Support gems' }[m[1]!];
    const when = m[3] === 'campaign' ? 'campaign' : m[3] === 'earlymaps' ? 'early maps' : m[2] ? `for level ${m[3]}` : `level ${m[3]}`;
    return `${kind}, ${when}`;
  }
  if ((m = /^outdatedlevelflask([a-e])$/.exec(t))) return `Outlevelled flasks ${m[1]!.toUpperCase()}`;
  // Anything else: split words from numbers and capitalise ("trialkeysanctum1" → "Trialkeysanctum 1").
  const spaced = t.replace(/_/g, ' ').replace(/(\D)(\d)/g, '$1 $2').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
