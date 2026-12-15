import { describe, expect, it } from 'vitest';
import { StatIndex, toTemplate } from '../src/core/trade/stat-index';
import { parseItem } from '../src/core/item/parser';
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
    expect(life).toMatchObject({ enabled: true, min: 73 });
    const mana = drafts.find((d) => d.label.includes('Mana Cost'));
    expect(mana).toMatchObject({ max: -7 });
    expect(mana?.min).toBeUndefined();
  });
});
