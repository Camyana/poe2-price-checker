import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseBuild } from '../src/core/pob/build';
import { buildStats, type StatGroup } from '../src/core/pob/stats';

const xml = readFileSync(join(__dirname, 'fixtures/pob/ranger.xml'), 'utf8');
const line = (groups: StatGroup[], title: string, label: string) => groups.find((g) => g.title === title)?.lines.find((l) => l.label === label);
/** The fixture with some of its saved totals changed. */
const withStats = (stats: Record<string, number>) => {
  let text = xml;
  for (const [stat, value] of Object.entries(stats)) {
    const re = new RegExp(`<PlayerStat stat="${stat}" value="[^"]*"/>`);
    const tag = `<PlayerStat stat="${stat}" value="${value}"/>`;
    text = re.test(text) ? text.replace(re, tag) : text.replace('<PlayerStat ', `${tag}\n\t\t<PlayerStat `);
  }
  return buildStats(parseBuild(text));
};

describe('the build side panel numbers', () => {
  it('groups what PoB saved with the build, leaving out empty groups', () => {
    const groups = buildStats(parseBuild(xml));
    expect(groups.map((g) => g.title)).toEqual(['Attributes', 'Defences', 'Resistances']);
    expect(line(groups, 'Defences', 'Life')).toEqual({ label: 'Life', value: '2,400', tone: 'life' });
    // Energy shield 0: not listed.
    expect(line(groups, 'Defences', 'Energy shield')).toBeUndefined();
    expect(line(groups, 'Defences', 'Spirit')).toEqual({ label: 'Spirit', value: '10 / 100', tone: 'spirit', note: 'free' });
  });

  it('warns about uncapped resistances and missing attributes, and notes over-cap', () => {
    const groups = withStats({ ReqInt: 90 });
    expect(line(groups, 'Resistances', 'Lightning')?.tone).toBe('warn');
    expect(line(groups, 'Resistances', 'Fire')).toMatchObject({ value: '75%', note: '+10 over cap' });
    expect(line(groups, 'Attributes', 'Dexterity')).toMatchObject({ value: '210', tone: 'dex', note: '180 needed' });
    expect(line(groups, 'Attributes', 'Intelligence')).toMatchObject({ value: '60', tone: 'warn', note: 'needs 90' });
  });

  it('says how far reservations go over the spirit', () => {
    expect(line(withStats({ SpiritUnreserved: -211 }), 'Defences', 'Spirit')).toEqual({ label: 'Spirit', value: '100', tone: 'warn', note: '211 over' });
  });

  it('names the main skill group after the main skill, combined DPS first', () => {
    const groups = withStats({ TotalDPS: 1000, CombinedDPS: 1500, IgniteDPS: 500, Speed: 2.5 });
    const main = groups[0]!;
    expect(main.title).toBe(parseBuild(xml).mainSkill ?? 'Main skill');
    expect(main.lines.slice(0, 2)).toEqual([
      { label: 'Combined DPS', value: '1,500.0', tone: 'dps' },
      { label: 'Hit DPS', value: '1,000.0' },
    ]);
    expect(line(groups, main.title, 'Speed')?.value).toBe('2.50 /s');
  });
});
