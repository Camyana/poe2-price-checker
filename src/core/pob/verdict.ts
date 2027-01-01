/**
 * "Better for you" or not: one answer from PoB's before and after, for
 * someone who doesn't read a stat sheet. Damage and how much it takes to
 * die are weighed up, and what the change breaks (a resistance under its
 * cap, an attribute gear needs) is said in words. Pure; Compare draws it.
 */
import { RES_CAP, type Element } from './vitals';

/** As a sheet row has them (SheetRow in shared/trade-market-ipc.ts). */
interface Row {
  stat: string;
  before: number;
  after: number;
}

export type VerdictKind = 'better' | 'worse' | 'mixed' | 'same';

export interface Verdict {
  kind: VerdictKind;
  title: string;
  /** Percent changes (12.3 is +12.3%); not there when PoB has no number for it. */
  damage?: number;
  toughness?: number;
  /** What it breaks or puts right, worst first. */
  notes: { tone: 'bad' | 'good'; text: string }[];
}

export interface VerdictInput {
  /** The main damage number before and after. */
  damage?: { before: number; after: number };
  /** PoB's defence and other rows. */
  rows: readonly Row[];
  /** Warnings the item itself gives ("56 short of what your gear and gems need"). */
  warnings?: readonly string[];
}

const NAMES: Record<Element, string> = { fire: 'Fire', cold: 'Cold', lightning: 'Lightning', chaos: 'Chaos' };

/** The change in percent; from nothing to something counts as +100. */
function percent(before: number, after: number): number {
  if (before === after) return 0;
  if (before <= 0) return after > 0 ? 100 : 0;
  return ((after - before) / before) * 100;
}

export function verdict(input: VerdictInput): Verdict {
  const row = (stat: string) => input.rows.find((r) => r.stat === stat);
  const notes: Verdict['notes'] = [];
  const damage = input.damage && (input.damage.before || input.damage.after) ? percent(input.damage.before, input.damage.after) : undefined;
  // Without PoB's own pool of hits, life and energy shield together say about the same.
  const ehp = row('TotalEHP');
  const pool = (when: 'before' | 'after') => (row('Life')?.[when] ?? 0) + (row('EnergyShield')?.[when] ?? 0);
  const toughness = ehp ? percent(ehp.before, ehp.after) : pool('before') ? percent(pool('before'), pool('after')) : undefined;

  let broken = 0;
  for (const [element, stat] of [['fire', 'FireResist'], ['cold', 'ColdResist'], ['lightning', 'LightningResist']] as const) {
    const r = row(stat);
    if (!r) continue;
    const [before, after] = [Math.round(r.before), Math.round(r.after)];
    if (after < RES_CAP && after < before) {
      if (before >= RES_CAP) broken++;
      notes.push({ tone: 'bad', text: `${NAMES[element]} resistance drops to ${after}%` });
    } else if (before < RES_CAP && after > before) notes.push({ tone: 'good', text: `${NAMES[element]} resistance rises to ${after}%` });
  }
  const chaos = row('ChaosResist');
  if (chaos && Math.round(chaos.before) >= 0 && Math.round(chaos.after) < 0) notes.push({ tone: 'bad', text: `Chaos resistance drops to ${Math.round(chaos.after)}%` });
  for (const text of input.warnings ?? []) {
    broken++;
    notes.push({ tone: 'bad', text });
  }
  notes.sort((a, b) => Number(a.tone === 'good') - Number(b.tone === 'good'));

  // A percent either way is noise to a player.
  const sign = (v: number | undefined) => (v === undefined || Math.abs(v) < 1 ? 0 : Math.sign(v));
  const [d, t] = [sign(damage), sign(toughness)];
  let kind: VerdictKind;
  if (d && t && d !== t) {
    // A big gain for a sliver of the other isn't a trade-off, unless something breaks.
    const total = damage! + toughness!;
    const small = Math.min(Math.abs(damage!), Math.abs(toughness!));
    const large = Math.max(Math.abs(damage!), Math.abs(toughness!));
    kind = large >= small * 4 ? (total > 0 ? 'better' : 'worse') : 'mixed';
  } else kind = d + t > 0 ? 'better' : d + t < 0 ? 'worse' : 'same';
  if (broken && kind === 'better') kind = 'mixed';
  else if (broken && kind === 'same') kind = 'worse';
  if (kind === 'same' && notes.length) kind = notes.some((n) => n.tone === 'bad') ? 'worse' : 'better';
  const title = { better: 'Better for you', worse: 'Worse for you', mixed: 'A trade-off', same: 'About the same' }[kind];
  return { kind, title, ...(damage !== undefined ? { damage } : {}), ...(toughness !== undefined ? { toughness } : {}), notes };
}
