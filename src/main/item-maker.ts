/**
 * The item maker's side in main: what Path of Building offers to make items
 * from (read once per copy of PoB), and an item's text read by PoB.
 * trade-market.ts answers the page's calls with it.
 */
import { bundledCraftPools } from '../core/crafting/load';
import { kindOf, readItemCheck, readItemData, type ItemCheck, type ItemData } from '../core/pob/item-maker';
import type { ItemCard } from '../shared/trade-market-ipc';
import type { PobEngine } from './pob-engine/engine';

/** Item text longer than this isn't an item. */
export const MAX_ITEM_TEXT = 50_000;

const isAlloy = (name: string) => / Alloy$/.test(name);

/**
 * The modifiers alloys give, from the crafting simulator's data: PoB has the
 * modifiers but not which alloy puts them on what.
 */
export function alloyMods(baseNames: readonly string[]): ItemData['alloys'] {
  const pools = bundledCraftPools();
  const out = new Map<string, ItemData['alloys'][number]>();
  for (const name of new Set(baseNames)) {
    const base = pools.data.bases[name];
    if (!base) continue;
    for (const [alloy, mod] of pools.pool(base[1]).essences) {
      if (!isAlloy(alloy)) continue;
      const key = `${alloy}|${mod.id}`;
      const entry = out.get(key);
      if (entry) entry.bases.push(name);
      else out.set(key, { name: alloy, id: mod.id, bases: [name] });
    }
  }
  return [...out.values()];
}

export class ItemMakerSource {
  private offer?: { key: string; data: Promise<ItemData> };

  constructor(private readonly pob: PobEngine) {}

  /** What there is to make items from; asked of each copy of PoB once. */
  data(): Promise<ItemData> {
    const key = this.pob.status().install?.dir ?? '';
    if (this.offer?.key !== key) {
      const data = this.pob.itemData().then((raw) => {
        const read = readItemData(raw);
        return { ...read, alloys: alloyMods(read.bases.map((b) => b.name)) };
      });
      const offer = { key, data };
      this.offer = offer;
      data.catch(() => {
        if (this.offer === offer) this.offer = undefined;
      });
    }
    return this.offer!.data;
  }

  async check(text: string): Promise<ItemCheck> {
    return readItemCheck(await this.pob.itemCheck(text));
  }

  /** The game's name for the kind of item this base is ("Body Armours"); PoB's text doesn't say it. */
  async itemClass(baseId: string): Promise<string | undefined> {
    const base = (await this.data()).bases.find((b) => b.id === baseId);
    return base && kindOf(base)?.itemClass;
  }
}

const amount = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2))));

/**
 * What PoB worked out about an item, added to the card drawn from its text: a
 * weapon's damage, a flask's recovery, stats raised by a catalyst, what it needs.
 */
export function checkedCard(card: ItemCard, check: ItemCheck, itemClass?: string): ItemCard {
  const properties = [...card.properties];
  const has = (label: string) => properties.some((p) => p.startsWith(`${label}:`));
  const add = (label: string, value: string | undefined) => {
    if (value !== undefined && !has(label)) properties.push(`${label}: ${value}`);
  };
  const { weapon, flask, armour, req } = check;
  if (check.catalyst) add(`Quality (${check.catalyst.label} Modifiers)`, `+${check.catalyst.quality}%`);
  if (armour?.block) add('Block chance', `${amount(armour.block)}%`);
  if (weapon) {
    for (const d of weapon.damage) add(`${d.type} Damage`, `${amount(d.min)}-${amount(d.max)}`);
    if (weapon.crit) add('Critical Hit Chance', `${amount(weapon.crit)}%`);
    if (weapon.speed) add('Attacks per Second', amount(weapon.speed));
    if (weapon.dps) add('Damage per second', String(Math.round(weapon.dps)));
  }
  if (flask) {
    if (flask.life) add('Recovers', `${Math.round(flask.life)} Life over ${amount(flask.duration ?? 0)} seconds`);
    if (flask.mana) add('Recovers', `${Math.round(flask.mana)} Mana over ${amount(flask.duration ?? 0)} seconds`);
    if (flask.used && flask.charges) add('Uses', `${amount(flask.used)} of ${amount(flask.charges)} charges`);
  }
  const needs = [req.level ? `Level ${req.level}` : '', req.str ? `${req.str} Str` : '', req.dex ? `${req.dex} Dex` : '', req.int ? `${req.int} Int` : ''].filter(Boolean);
  const raised = check.lines.filter((l) => l.raised);
  const mods = card.mods.map((m) => {
    const at = raised.findIndex((l) => l.text === m.text);
    return at < 0 ? m : { ...m, text: raised.splice(at, 1)[0]!.raised! };
  });
  const { requirements: _old, ...rest } = card;
  return { ...rest, ...(itemClass ? { itemClass } : {}), mods, properties, ...(needs.length ? { requirements: needs.join(', ') } : {}) };
}
