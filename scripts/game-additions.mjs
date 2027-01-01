// What a game patch adds before the app's sources have it.
//
// The app's tables come from Path of Building and CraftedExile, which can lag a
// patch by days. RePoE's export is made from the game files within hours of
// one, so it fills the gap: new bases here on their own, new crafting mods from
// the list below (the export doesn't say which essence gives which mod). An
// entry does nothing once the source has it, and can go then.
import { asLines } from './game-ranges.mjs';

const REPO = 'https://raw.githubusercontent.com/repoe-fork/poe2/master/data';

/** The export's item class -> Path of Building's type (and sub type). Armour's sub type comes from its tags. */
const TYPES = {
  Amulet: ['Amulet'], Ring: ['Ring'], Belt: ['Belt'], Quiver: ['Quiver'], Focus: ['Focus'],
  Helmet: ['Helmet'], 'Body Armour': ['Body Armour'], Gloves: ['Gloves'], Boots: ['Boots'],
  TowerShield: ['Shield'], CrestShield: ['Shield'], Buckler: ['Shield'], Targe: ['Shield'],
  'One Hand Sword': ['One Hand Sword'], 'Two Hand Sword': ['Two Hand Sword'], 'One Hand Mace': ['One Hand Mace'], 'Two Hand Mace': ['Two Hand Mace'],
  Spear: ['Spear'], Dagger: ['Dagger'], Bow: ['Bow'], Crossbow: ['Crossbow'], Talisman: ['Talisman'], TrapTool: ['Trap'],
  Wand: ['Wand'], Sceptre: ['Sceptre'], Staff: ['Staff'], Warstaff: ['Staff', 'Warstaff'],
};
const DEFENCES = { str: 'Armour', dex: 'Evasion', int: 'Energy Shield' };

async function load(file) {
  const res = await fetch(`${REPO}/${file}`);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  return res.json();
}

function defence(tags) {
  const armour = tags.find((t) => /^(str|dex|int)(_(dex|int))*_armour$/.test(t));
  return armour?.replace(/_armour$/, '').split('_').map((stat) => DEFENCES[stat]).join('/');
}

/** The game's equipment bases by name: { itemClass, type, sub, tags, level }, without unsellable and placeholder ones. */
export async function gameBases() {
  const bases = {};
  for (const item of Object.values(await load('base_items.json'))) {
    const [type, sub] = TYPES[item.item_class] ?? [];
    if (!type || item.release_state !== 'released' || item.name.startsWith('[') || item.tags.includes('not_for_sale')) continue;
    const tags = item.tags.filter((t) => t !== 'default' && !t.startsWith('genesis_tree')).sort();
    const required = item.requirements?.level ?? item.drop_level; // jewellery has no requirements of its own
    const level = required > 1 ? required : 0;
    // A few names appear twice (variants); keep the lowest level.
    if (bases[item.name] && bases[item.name].level <= level) continue;
    bases[item.name] = { itemClass: item.item_class, type, sub: sub ?? defence(tags), tags, level };
  }
  return bases;
}

const MARTIAL = [
  'Bows', 'Claws', 'Crossbows', 'Daggers', 'Flails', 'One_Hand_Axes', 'One_Hand_Maces', 'One_Hand_Swords', 'Quarterstaves', 'Spears',
  'Talismans', 'Traps', 'Two_Hand_Axes', 'Two_Hand_Maces', 'Two_Hand_Swords',
];
const SHIELDS = ['Bucklers', 'Crest_Shields', 'Targes', 'Tower_Shields'];

/**
 * 1.0.1's crafting mods and the pools they are in. The essences' own texts say
 * "Caster Weapon" and "Martial Weapon", and the game's glossary which those are.
 */
const CRAFTS = [
  { mod: 'EssenceVampireCorruptedBloodWithEmpoweredSpells1', essence: 'Essence of the Sanguar', pools: ['Sceptres', 'Staves', 'Wands'] },
  { mod: 'EssenceVampireCorruptedBloodWithCriticalHits1', essence: 'Bloodbound Essence', pools: MARTIAL },
  { mod: 'ConquerorsShieldFociAdditionalTotem1', pools: [...SHIELDS, 'Foci'] },
  { mod: 'ConquerorsShieldFociCooldownRecovery1', pools: [...SHIELDS, 'Foci'] },
  { mod: 'ConquerorsShieldMaxBlock1', pools: SHIELDS },
  { mod: 'ConquerorsShieldFociReducedCritDamageTaken1', pools: [...SHIELDS, 'Foci'] },
];

/**
 * 1.0.1's changed odds, from its patch notes: "about" these factors, on weights
 * that were estimates already.
 */
const ODDS = [
  { mods: /^(Fire|Cold|Lightning|Chaos)DamagePercent\d/, pools: ['Rings'], factor: 1.5 },
  { mods: /^CastSpeedJewellery\d/, pools: ['Rings', 'Amulets'], factor: 1.25 },
  { mods: /^LifeRegeneration\d/, pools: ['Rings', 'Amulets'], factor: 0.8 },
];

/**
 * The runes that let more modifiers roll on an item they're socketed in: the
 * tag each one gives it (the game's own spawn rules know them by that) and
 * what it goes in. src/core/crafting/runes.ts has what they do.
 */
const RUNES = [
  { rune: "Vorana's Carnage", tag: 'berserking', pools: /^Helmets/ },
  { rune: "Uhtred's Sidereus", tag: 'chronomancy', pools: /^Boots/ },
  { rune: "Katla's Gloom", tag: 'decay', pools: /^Gloves/ },
  { rune: "Kolr's Hunt", tag: 'marksman', pools: /^Gloves/ },
  { rune: "Medved's Tending", tag: 'soul', pools: /^Body_Armours/ },
  { rune: "Thrud's Might", tag: 'destruction', pools: new RegExp(`^(${[...MARTIAL, 'Sceptres', 'Staves', 'Wands'].join('|')})$`) },
];

const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/**
 * Puts the runes' modifiers in the crafting table. Nobody has published how
 * often they roll, so each gets a stand-in: what the middle one of the item's
 * ordinary prefixes or suffixes weighs.
 */
export async function addRunes(data) {
  const [game, bases] = await Promise.all([load('mods.json'), gameBases()]);
  const at = new Map(data.mods.map((m, i) => [m.id, i]));
  const add = (id, rune) => {
    if (!at.has(id)) {
      const mod = tableMod(id, game[id]);
      at.set(id, data.mods.length);
      // The export writes "10% reduced" ranges the other way round.
      const lines = mod.lines.map((line) => line.replace(/\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)/g, (all, a, b) => (Number(a) > Number(b) ? `(${b}-${a})` : all)));
      data.mods.push({ ...mod, lines, rune });
    }
    return at.get(id);
  };
  for (const { rune, tag, pools } of RUNES) {
    const mods = Object.entries(game).filter(([, m]) => m.domain === 'item' && m.spawn_weights.some((s) => s.tag === tag && s.weight > 0));
    if (!mods.length) throw new Error(`No modifiers for ${rune}`);
    for (const name of Object.keys(data.pools).filter((p) => pools.test(p))) {
      const pool = data.pools[name];
      const base = Object.entries(data.bases).find(([b, [, p]]) => p === name && bases[b]);
      // Axes, claws and flails aren't in the game yet; their kind is all that counts here.
      const own = base ? bases[base[0]].tags : [name.toLowerCase().replace(/^(one|two)_hand_|s$/g, '')];
      const tags = new Set([...own, tag, 'default']);
      // The first tag of a modifier's list that the item has decides.
      const rolls = mods.filter(([, m]) => m.spawn_weights.find((s) => tags.has(s.tag))?.weight > 0);
      const usual = (side) => middle(pool.pool.filter(([i]) => data.mods[i].side === side).map(([, weight]) => weight));
      pool.runes = {
        ...pool.runes,
        [rune]: rolls.map(([id]) => {
          const i = add(id, rune);
          return [i, usual(data.mods[i].side), 1];
        }),
      };
    }
    console.log(`${rune}: ${mods.length} modifiers.`);
  }
}

/** Whether version a ("1.0.0.5.2") is before b. */
export function before(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
}

/** Puts the game's bases CraftedExile lacks in its table, each in the pool of the other bases of its kind. */
export async function addCraftBases(data) {
  const game = Object.entries(await gameBases());
  const kind = ({ itemClass, sub }) => `${itemClass} ${sub}`;
  const pools = new Map(game.filter(([name]) => data.bases[name]).map(([name, base]) => [kind(base), data.bases[name]]));
  for (const [name, base] of game) {
    const same = pools.get(kind(base)); // none: gloves, boots and helmets of all three defences
    if (data.bases[name] || !same) continue;
    data.bases[name] = [...same];
    console.log(`Added ${name} to ${same[1]}.`);
  }
}

/** One of the export's modifiers as the crafting table has them. */
const tableMod = (id, m) => ({
  id,
  side: m.generation_type === 'prefix' ? 'P' : 'S',
  affix: m.name,
  level: m.required_level,
  groups: m.groups,
  lines: asLines(m.text),
  ...(m.implicit_tags.length ? { tags: m.implicit_tags } : {}),
});

/** Puts 1.0.1's new mods and odds in the crafting table, if it was built from an older game. */
export async function addCrafts(data) {
  const game = await load('mods.json');
  for (const { mod: id, essence, pools } of CRAFTS) {
    if (data.mods.some((m) => m.id === id)) continue;
    const m = game[id];
    if (!m) throw new Error(`The game's export has no ${id}`);
    data.mods.push(tableMod(id, m));
    const at = data.mods.length - 1;
    for (const pool of pools) {
      if (essence) data.pools[pool].essences[essence] = at;
      else data.pools[pool].bloodforged.push(at);
    }
    console.log(`Added ${id} to ${pools.join(', ')}.`);
  }
  if (!before(data.game, '1.0.1')) return;
  for (const { mods, pools, factor } of ODDS) {
    for (const pool of pools) {
      const entries = data.pools[pool].pool.filter(([i]) => mods.test(data.mods[i].id));
      if (!entries.length) throw new Error(`No ${mods} in ${pool}`);
      for (const entry of entries) entry[1] = Math.round(entry[1] * factor);
      console.log(`${pool}: ${entries.length} ${mods} weights x ${factor}.`);
    }
  }
}

/** Essences whose own text says "Strength, Dexterity or Intelligence": the table only has the last one. */
const ONE_ATTRIBUTE = /Essence of the Infinite$/;
const ATTRIBUTES = ['Strength', 'Dexterity', 'Intelligence'];

/**
 * What the table gets wrong about essences: it gives those of Enhancement the
 * Evasion and Energy Shield modifier on every kind of armour, not the one for
 * the defences the base has, and knows one attribute of the three.
 */
export async function fixEssences(data) {
  const game = await load('mods.json');
  const find = (id) => {
    const known = data.mods.findIndex((m) => m.id === id);
    if (known >= 0) return known;
    if (!game[id]) throw new Error(`The game's export has no ${id}`);
    return data.mods.push(tableMod(id, game[id])) - 1;
  };
  // Its text isn't in the source; the wording is poe2db's, from the Essence of Delirium.
  const passive = data.mods.find((m) => m.id === 'EssenceGrantedPassive');
  if (passive && !passive.lines.length) passive.lines = ['Allocates a random Notable Passive Skill'];
  let own = 0;
  for (const pool of Object.values(data.pools)) {
    for (const [essence, at] of Object.entries(pool.essences)) {
      const mod = data.mods[at];
      if (mod.groups.includes('DefencesPercent')) {
        const [i] = pool.pool.find(([i]) => data.mods[i].groups.includes('DefencesPercent') && data.mods[i].groups.length === 1 && data.mods[i].level === mod.level) ?? [at];
        if (i !== at) own++;
        pool.essences[essence] = i;
      }
      if (ONE_ATTRIBUTE.test(essence)) {
        const which = ATTRIBUTES.find((a) => mod.id.includes(a));
        pool.oneOf = { ...pool.oneOf, [essence]: ATTRIBUTES.map((a) => find(mod.id.replace(which, a))) };
      }
    }
  }
  console.log(`Essences: ${own} now give the base's own defences.`);
}
