/**
 * The build's numbers in groups, as Path of Building's side panel lists
 * them: the main skill's damage, attributes, defences, resistances and
 * movement. Read from the totals PoB saves in the build (PlayerStat), so
 * they need no Path of Building on this PC. Pure; the PoB page draws them.
 */
import type { PobBuild } from './build';

/** How a line is coloured: an element's colour, a pool's, or a warning. */
export type StatTone = 'dps' | 'life' | 'es' | 'mana' | 'spirit' | 'fire' | 'cold' | 'lightning' | 'chaos' | 'str' | 'dex' | 'int' | 'warn';

export interface StatLine {
  label: string;
  value: string;
  tone?: StatTone;
  /** A small note after the value: "+11 over the cap", "needs 67". */
  note?: string;
}

export interface StatGroup {
  title: string;
  lines: StatLine[];
}

const whole = (n: number) => Math.round(n).toLocaleString('en-GB');
const one = (n: number) => n.toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const two = (n: number) => n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The build's numbers in groups; a group with nothing to show is left out. */
export function buildStats(build: PobBuild): StatGroup[] {
  const s = build.stats;
  const has = (stat: string) => s[stat] !== undefined && s[stat] !== 0;
  const groups: StatGroup[] = [];
  const group = (title: string, lines: (StatLine | undefined)[]) => {
    const kept = lines.filter((l): l is StatLine => !!l);
    if (kept.length) groups.push({ title, lines: kept });
  };
  const line = (label: string, stat: string, format: (n: number) => string, tone?: StatTone): StatLine | undefined =>
    has(stat) ? { label, value: format(s[stat]!), ...(tone ? { tone } : {}) } : undefined;

  // The main skill: its combined DPS first (hits plus ailments), then what makes it up.
  const combined = has('CombinedDPS') && s.CombinedDPS !== s.TotalDPS;
  group(build.mainSkill ?? 'Main skill', [
    combined ? line('Combined DPS', 'CombinedDPS', one, 'dps') : undefined,
    line('Hit DPS', 'TotalDPS', one, combined ? undefined : 'dps'),
    line('Average hit', 'AverageDamage', one),
    line('Ignite DPS', 'IgniteDPS', one),
    line('Speed', 'Speed', (n) => `${two(n)} /s`),
    line('Crit chance', 'CritChance', (n) => `${two(n)}%`),
    line('Crit damage', 'CritMultiplier', (n) => `${whole(n * 100)}%`),
    s.HitChance !== undefined && s.HitChance < 100 ? line('Hit chance', 'HitChance', (n) => `${whole(n)}%`, s.HitChance < 90 ? 'warn' : undefined) : undefined,
    line('Mana cost', 'ManaCost', whole),
  ]);

  const attribute = (label: string, stat: string, tone: StatTone): StatLine | undefined => {
    if (!has(stat)) return undefined;
    const need = s[`Req${stat}`];
    const short = need !== undefined && need > s[stat]!;
    return { label, value: whole(s[stat]!), tone: short ? 'warn' : tone, ...(need ? { note: short ? `needs ${whole(need)}` : `${whole(need)} needed` } : {}) };
  };
  group('Attributes', [attribute('Strength', 'Str', 'str'), attribute('Dexterity', 'Dex', 'dex'), attribute('Intelligence', 'Int', 'int')]);

  /** Spirit: what's free of the total, or how far the reservations go over it (PoB shows that in red). */
  const spirit = (): StatLine | undefined => {
    if (!has('Spirit')) return undefined;
    const total = s.Spirit!;
    const free = s.SpiritUnreserved;
    if (free === undefined) return { label: 'Spirit', value: whole(total), tone: 'spirit' };
    if (free < 0) return { label: 'Spirit', value: whole(total), tone: 'warn', note: `${whole(-free)} over` };
    return { label: 'Spirit', value: `${whole(free)} / ${whole(total)}`, tone: 'spirit', note: 'free' };
  };
  group('Defences', [
    line('Effective life', 'TotalEHP', whole),
    line('Life', 'Life', whole, 'life'),
    line('Energy shield', 'EnergyShield', whole, 'es'),
    line('Mana', 'Mana', whole, 'mana'),
    spirit(),
    line('Armour', 'Armour', whole),
    line('Evasion', 'Evasion', whole),
    line('Evade chance', 'EvadeChance', (n) => `${whole(n)}%`),
    line('Deflect chance', 'DeflectChance', (n) => `${whole(n)}%`),
    line('Block chance', 'EffectiveBlockChance', (n) => `${whole(n)}%`),
  ]);

  const res = (label: string, element: 'Fire' | 'Cold' | 'Lightning' | 'Chaos'): StatLine | undefined => {
    const v = s[`${element}Resist`];
    if (v === undefined) return undefined;
    const over = s[`${element}ResistOverCap`] ?? 0;
    // Elemental resistances under 75% (the cap) leave damage on the table; chaos is often low.
    const low = element !== 'Chaos' && v < 75;
    return { label, value: `${whole(v)}%`, tone: low ? 'warn' : (element.toLowerCase() as StatTone), ...(over > 0 ? { note: `+${whole(over)} over cap` } : {}) };
  };
  group('Resistances', [res('Fire', 'Fire'), res('Cold', 'Cold'), res('Lightning', 'Lightning'), res('Chaos', 'Chaos')]);

  group('Other', [
    has('EffectiveMovementSpeedMod') ? { label: 'Movement speed', value: `${s.EffectiveMovementSpeedMod! >= 1 ? '+' : ''}${one((s.EffectiveMovementSpeedMod! - 1) * 100)}%` } : undefined,
    line('Life regen', 'LifeRegenRecovery', (n) => `${one(n)} /s`),
    line('Mana regen', 'ManaRegenRecovery', (n) => `${one(n)} /s`),
  ]);
  return groups;
}
