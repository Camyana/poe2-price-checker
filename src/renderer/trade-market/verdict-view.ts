/**
 * The answer first: "Better for you", with what it does to damage and to
 * how much you can take, and anything it breaks. Drawn above PoB's numbers
 * wherever a change is compared (an item, gems, passives, a made item).
 * The answer itself is worked out in core/pob/verdict.ts.
 */
import type { BuildChange } from '../../core/pob/compare';
import { verdict, type Verdict } from '../../core/pob/verdict';
import { shortNumber } from '../../core/pob/vitals';
import type { BuildDamage, SheetCompare, SheetPart, SheetRow } from '../../shared/trade-market-ipc';
import { el } from './doll';
import { icon, type IconName } from './icons';

export interface VerdictSource {
  /** PoB's own numbers, once they're in. */
  sheet?: SheetCompare;
  /** The estimate from the item's stats, for what PoB's sheet doesn't warn about, and without PoB. */
  estimate?: readonly BuildChange[];
  /** What the build's damage goes by. */
  damage?: BuildDamage;
  /** A part's headline number. */
  headline(p: SheetPart): SheetRow | undefined;
}

/** The estimate's keys as PoB's stats. */
const STATS: Record<string, string> = { life: 'Life', energy_shield: 'EnergyShield', mana: 'Mana', fire_res: 'FireResist', cold_res: 'ColdResist', lightning_res: 'LightningResist', chaos_res: 'ChaosResist' };

/** The build's damage before and after: its damage skill's when that's shown, else the first skill's; the part that does most. */
function damageOf(s: VerdictSource): { before: number; after: number; name: string } | undefined {
  const skills = s.sheet?.offence ?? [];
  const skill = skills.find((x) => x.id === s.damage?.id) ?? skills[0];
  if (!skill) return undefined;
  let best: SheetRow | undefined;
  let part: SheetPart | undefined;
  for (const p of skill.parts) {
    const head = s.headline(p);
    if (head && (!best || Math.max(head.before, head.after) > Math.max(best.before, best.after))) [best, part] = [head, p];
  }
  return best && { before: best.before, after: best.after, name: skill.parts.length > 1 && part?.name ? `${skill.name}: ${part.name}` : skill.name };
}

export function readVerdict(s: VerdictSource): Verdict & { skill?: string; from: { damage?: [number, number]; toughness?: [number, number] } } {
  const damage = damageOf(s);
  const rows = s.sheet ? [...s.sheet.defence, ...s.sheet.other] : (s.estimate ?? []).flatMap((c) => (STATS[c.key] ? [{ stat: STATS[c.key]!, before: c.before, after: c.after }] : []));
  // PoB doesn't say when an attribute falls short of what's worn; the estimate does.
  const warnings = (s.estimate ?? []).flatMap((c) => (c.warning && !c.key.endsWith('_res') && c.after < c.before ? [`${c.label}: ${c.warning}`] : []));
  const v = verdict({ ...(damage ? { damage } : {}), rows, warnings });
  const ehp = rows.find((r) => r.stat === 'TotalEHP');
  return { ...v, ...(damage ? { skill: damage.name } : {}), from: { ...(damage ? { damage: [damage.before, damage.after] } : {}), ...(ehp ? { toughness: [ehp.before, ehp.after] } : {}) } };
}

const MARKS: Record<Verdict['kind'], IconName> = { better: 'up', worse: 'down', mixed: 'swap', same: 'equal' };
const words = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n) >= 100 ? Math.round(Math.abs(n)).toLocaleString('en-GB') : Math.round(Math.abs(n) * 10) / 10}%`;

function meter(kind: 'sword' | 'shield', label: string, value: number | undefined, from: [number, number] | undefined, hint: string): HTMLElement {
  const tone = value === undefined || Math.abs(value) < 0.05 ? 'same' : value > 0 ? 'up' : 'down';
  const box = el('div', `vd-meter ${tone}`);
  box.title = hint;
  box.append(icon(kind));
  const text = el('div', 'vd-meter-words');
  text.append(el('span', 'vd-label', label), el('b', undefined, value === undefined ? '?' : tone === 'same' ? 'No change' : words(value)));
  if (from && tone !== 'same') text.append(el('small', undefined, `${shortNumber(from[0])} → ${shortNumber(from[1])}`));
  box.append(text);
  return box;
}

/** A few of the changes as chips: the pools, resistances and speed everyone knows. */
const CHIPS: [stat: string, label: string, tone: string, unit: string][] = [
  ['Life', 'Life', 'life', ''],
  ['EnergyShield', 'Energy shield', 'es', ''],
  ['Mana', 'Mana', 'mana', ''],
  ['FireResist', 'Fire', 'fire', '%'],
  ['ColdResist', 'Cold', 'cold', '%'],
  ['LightningResist', 'Lightning', 'lightning', '%'],
  ['ChaosResist', 'Chaos', 'chaos', '%'],
];

function chips(s: VerdictSource): HTMLElement | undefined {
  const rows = s.sheet?.defence ?? (s.estimate ?? []).flatMap((c) => (STATS[c.key] ? [{ stat: STATS[c.key]!, before: c.before, after: c.after }] : []));
  const box = el('div', 'vd-chips');
  for (const [stat, label, tone, unit] of CHIPS) {
    const r = rows.find((x) => x.stat === stat);
    const d = r ? Math.round(r.after) - Math.round(r.before) : 0;
    if (!d) continue;
    const chip = el('span', `vd-chip tone-${tone} ${d > 0 ? 'up' : 'down'}`);
    chip.append(el('i'), label, el('b', undefined, `${d > 0 ? '+' : '−'}${Math.abs(d).toLocaleString('en-GB')}${unit}`));
    box.append(chip);
  }
  return box.childElementCount ? box : undefined;
}

export function verdictCard(s: VerdictSource, working = false): HTMLElement {
  if (working) {
    const box = el('div', 'verdict working');
    const mark = el('div', 'vd-mark');
    mark.append(el('span', 'pob-spin'));
    box.append(mark, el('b', 'vd-title', 'Working it out...'));
    return box;
  }
  const v = readVerdict(s);
  const box = el('div', `verdict ${v.kind}`);
  box.dataset.verdict = v.kind;
  const mark = el('div', 'vd-mark');
  mark.append(icon(MARKS[v.kind]));
  box.append(mark, el('b', 'vd-title', v.title));
  const meters = el('div', 'vd-meters');
  // Without PoB there's no damage to show.
  if (s.sheet) meters.append(meter('sword', 'Damage', v.damage, v.from.damage, v.skill ? `${v.skill}, a second` : 'Your skill\u2019s damage a second'));
  meters.append(meter('shield', 'Toughness', v.toughness, v.from.toughness, 'How much damage it takes to kill you'));
  box.append(meters);
  const chipRow = chips(s);
  if (chipRow) box.append(chipRow);
  if (v.notes.length) {
    const list = el('ul', 'vd-notes');
    for (const n of v.notes.slice(0, 4)) {
      const li = el('li', n.tone);
      li.append(icon(n.tone === 'bad' ? 'alert' : 'check'), n.text);
      list.append(li);
    }
    box.append(list);
  }
  return box;
}
