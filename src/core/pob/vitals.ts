/**
 * The handful of numbers a beginner reads a build by, as numbers: damage,
 * life, energy shield, mana, the resistances, the attributes against what
 * the gear and gems need, spirit. Read from PoB's totals; the Path of
 * Building page's simple view draws them (globes, rings, the list of what
 * to fix first, see health.ts).
 */

export type Element = 'fire' | 'cold' | 'lightning' | 'chaos';
export const ELEMENTS: readonly Element[] = ['fire', 'cold', 'lightning', 'chaos'];
/** An elemental resistance stops counting at 75% (more only helps against curses and the like). */
export const RES_CAP = 75;

export interface Vitals {
  life?: number;
  es?: number;
  mana?: number;
  /** PoB's effective hit pool: how much damage of every kind it takes to die. */
  ehp?: number;
  /** The main skill's damage a second as saved with the build; the engine's own number is better (BuildState.damage). */
  dps?: number;
  res: Partial<Record<Element, number>>;
  /** Attributes the gear or gems need more of. */
  short: { attribute: 'str' | 'dex' | 'int'; have: number; need: number }[];
  /** `free` is under 0 when more is reserved than there is. */
  spirit?: { total: number; free?: number };
}

/** The numbers from PoB's totals ("Life", "FireResist", "ReqInt"...); undefined when there are none yet. */
export function buildVitals(stats: Record<string, number>): Vitals | undefined {
  const n = (stat: string) => (Number.isFinite(stats[stat]) ? stats[stat] : undefined);
  if (n('Life') === undefined && n('EnergyShield') === undefined) return undefined;
  const out: Vitals = { res: {}, short: [] };
  const put = (key: 'life' | 'es' | 'mana' | 'ehp', stat: string) => {
    const v = n(stat);
    if (v !== undefined && v > 0) out[key] = Math.round(v);
  };
  put('life', 'Life');
  put('es', 'EnergyShield');
  put('mana', 'Mana');
  put('ehp', 'TotalEHP');
  const dps = Math.max(n('CombinedDPS') ?? 0, n('TotalDPS') ?? 0);
  if (dps > 0) out.dps = dps;
  for (const [element, stat] of [['fire', 'FireResist'], ['cold', 'ColdResist'], ['lightning', 'LightningResist'], ['chaos', 'ChaosResist']] as const) {
    const v = n(stat);
    if (v !== undefined) out.res[element] = Math.round(v);
  }
  for (const [attribute, stat] of [['str', 'Str'], ['dex', 'Dex'], ['int', 'Int']] as const) {
    const have = n(stat) ?? 0;
    const need = n(`Req${stat}`) ?? 0;
    if (need > have) out.short.push({ attribute, have: Math.round(have), need: Math.round(need) });
  }
  const spirit = n('Spirit');
  const free = n('SpiritUnreserved');
  if (spirit !== undefined && spirit > 0) out.spirit = { total: Math.round(spirit), ...(free !== undefined ? { free: Math.round(free) } : {}) };
  return out;
}

/** 1,390,000 as "1.39M", 34,947 as "34.9k": the size of a number at a glance. */
export function shortNumber(n: number): string {
  const v = Math.abs(n);
  const cut = (x: number, unit: string) => `${n < 0 ? '−' : ''}${x >= 100 ? Math.round(x) : x >= 10 ? Math.round(x * 10) / 10 : Math.round(x * 100) / 100}${unit}`;
  if (v >= 999_500) return cut(v / 1e6, 'M');
  if (v >= 10_000) return cut(v / 1e3, 'k');
  return `${n < 0 ? '−' : ''}${Math.round(v).toLocaleString('en-GB')}`;
}
