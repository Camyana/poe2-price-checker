import { describe, expect, it } from 'vitest';
import { StatIndex, toTemplate } from '../src/core/trade/stat-index';
import { parseItem, parseModLine } from '../src/core/item/parser';
import { statDrafts } from '../src/core/pricing/search-provider';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

const index = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('stats.json').result);

describe('StatIndex', () => {
  it('builds templates', () => {
    expect(toTemplate('+82 to maximum Life')).toBe('+# to maximum life');
    expect(toTemplate('Adds 4 to 9 Physical Damage')).toBe('adds # to # physical damage');
  });

  it('matches mods to stat ids by source', () => {
    expect(index.match({ text: '+82 to maximum Life', source: 'explicit', values: [82] })).toMatchObject({
      id: 'explicit.stat_3299347043',
      value: 82,
    });
    expect(index.match({ text: '+15 to Strength', source: 'rune', values: [15] })?.id).toBe(
      'rune.stat_4080418644',
    );
  });

  it('averages ranges', () => {
    const m = index.match({ text: 'Adds 4 to 9 Physical Damage to Attacks', source: 'explicit', values: [4, 9] });
    expect(m?.value).toBe(6.5);
  });

  it('maps reduced onto increased with a negative value', () => {
    const m = index.match({ text: '8% reduced Mana Cost of Skills', source: 'explicit', values: [8] });
    expect(m).toMatchObject({ id: 'explicit.stat_474294393', value: -8, negated: true });
  });

  it('builds stat filter drafts at the configured percentage', () => {
    const drafts = statDrafts(parseItem(fixture('items/rare-ring.txt')), index, {
      minPercent: 90,
      enableByDefault: true,
      preferPseudo: false,
    });
    expect(drafts.filter((d) => d.source !== 'pseudo')).toHaveLength(6);
    expect(drafts.filter((d) => d.source === 'pseudo').every((d) => !d.enabled)).toBe(true);
    const life = drafts.find((d) => d.label === '+82 to maximum Life');
    expect(life).toMatchObject({ enabled: true, min: 74 });
    const mana = drafts.find((d) => d.label.includes('Mana Cost'));
    expect(mana).toMatchObject({ max: -8 });
    expect(mana?.min).toBeUndefined();
  });
});

// Stats from the live list (/api/trade2/data/stats, 2026-12-15), each worded
// one way by the site and another by the game.
const counted = new StatIndex([
  {
    id: 'explicit',
    label: 'Explicit',
    entries: [
      { id: 'explicit.stat_3885405204', text: 'Bow Attacks fire # additional Arrows', type: 'explicit' },
      { id: 'explicit.stat_1967051901', text: 'Loads an additional bolt', type: 'explicit' },
      { id: 'explicit.stat_2582079000', text: 'Has # Charm Slot', type: 'explicit' },
      { id: 'explicit.stat_4231559485', text: '-# second to base Energy Shield Recharge delay', type: 'explicit' },
      { id: 'explicit.stat_3645995347', text: '#% chance to Intimidate enemies in your Presence on kill', type: 'explicit' },
      { id: 'explicit.stat_569299859', text: '#% to all maximum Resistances', type: 'explicit' },
    ],
  },
  {
    id: 'sanctum',
    label: 'Sanctum',
    entries: [
      { id: 'sanctum.stat_3376488707', text: '#% to all Maximum Resistances', type: 'sanctum' },
      { id: 'sanctum.stat_3970123360', text: '#% increased maximum Honour', type: 'sanctum' },
    ],
  },
] as TradeStatGroup[]);

describe('StatIndex wordings that differ by count', () => {
  const match = (text: string, options?: { sanctum?: boolean }) =>
    counted.match(parseModLine(text), options);

  it('reads "an additional" as one', () => {
    expect(match('Bow Attacks fire an additional Arrow')).toMatchObject({ id: 'explicit.stat_3885405204', value: 1 });
  });

  it('matches a count against the site\'s "an additional" wording', () => {
    expect(match('Loads 2 additional bolts')).toMatchObject({ id: 'explicit.stat_1967051901', value: 2 });
  });

  it('ignores plurals and a sign inside the line', () => {
    expect(match('Has +2 Charm Slots')).toMatchObject({ id: 'explicit.stat_2582079000', value: 2 });
    expect(match('-0.3 seconds to base Energy Shield Recharge delay')?.id).toBe('explicit.stat_4231559485');
  });

  it('reads a line without its chance as 100%', () => {
    expect(match('Intimidate enemies in your Presence on kill')).toMatchObject({ id: 'explicit.stat_3645995347', value: 100 });
  });

  it('looks up a relic line in the Sanctum stats first', () => {
    expect(match('+5% to all Maximum Resistances', { sanctum: true })?.id).toBe('sanctum.stat_3376488707');
    expect(match('+5% to all Maximum Resistances')?.id).toBe('explicit.stat_569299859');
    expect(match('20% increased maximum Honour', { sanctum: true })).toMatchObject({ id: 'sanctum.stat_3970123360', value: 20 });
  });

  it('still matches nothing for a different stat', () => {
    expect(match('Bow Attacks fire an additional Bolt')).toBeUndefined();
    expect(match('Intimidate enemies on kill')).toBeUndefined();
  });
});
