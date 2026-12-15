import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  blocks,
  parentTierOf,
  parentTiers,
  parseFilter,
  planTts,
  serializeFilter,
  withTts,
  type FilterBlock,
  type TtsClip,
} from '../src/core/filter';

const text = readFileSync(join(__dirname, 'fixtures/filters/parent-tiers.filter'), 'utf8');
const clip = (item: string): TtsClip => ({ item, file: `${item}.mp3`, known: true });
const header = (h: string): FilterBlock => blocks(parseFilter(`${h}\n\tSetFontSize 30\n`))[0]!;

describe('parent tiers', () => {
  it('reads the letter from the tier tag, else from the style tag', () => {
    expect(parentTierOf(header('Show # $type->currency $tier->a'))).toBe('a');
    expect(parentTierOf(header('Show # $type->uniques $tier->t1 !apex_stier'))).toBe('s');
    expect(parentTierOf(header('Show # $type->uniques $tier->t3 !uniques_b'))).toBe('b');
    expect(parentTierOf(header('Show # $type->exotics $tier->x !exotics_ctier'))).toBe('c');
    expect(parentTierOf(header('Show # $type->currency $tier->chancing !itemproperty_achancing'))).toBe('a');
    expect(parentTierOf(header('Show # $type->currency->splinter $tier->t2 !currency_splinter2'))).toBe('b');
    expect(parentTierOf(header('Show # $type->rr->jewellery $tier->t1 !gear_jewellery1'))).toBeUndefined();
    expect(parentTierOf(header('Hide # $type->currency $tier->exhide'))).toBeUndefined();
    expect(parentTierOf(header('Show'))).toBeUndefined();
  });

  it('gathers each letter across tier lists, S first, and changes nothing', () => {
    const doc = parseFilter(text);
    const groups = parentTiers(doc);
    expect(groups.map((g) => g.key)).toEqual(['s', 'a', 'b']);
    const s = groups[0]!;
    expect(s.label).toBe('S tier');
    expect(s.lists).toEqual(['currency', 'currency->omen', 'uniques']);
    expect(s.rules).toHaveLength(3);
    expect(s.items).toBe(4);
    expect(serializeFilter(doc)).toBe(text);
  });
});

describe('spoken names switched off for a whole tier', () => {
  const clips = ['Divine Orb', 'Exalted Orb', 'Omen of Light', 'Omen of Refreshment'].map(clip);

  it('keeps the tier sound for items on an off tier and says the rest', () => {
    const doc = parseFilter(text);
    const plan = planTts(doc, clips, new Set(), { offTiers: new Set(['s']) });
    const status = Object.fromEntries(plan.map((p) => [p.item, p.status]));
    expect(status).toEqual({
      'Divine Orb': 'tierOff',
      'Exalted Orb': 'spoken',
      'Omen of Light': 'tierOff',
      'Omen of Refreshment': 'spoken',
    });
    // The rules that would speak are still listed, so the designer can say which tier.
    expect(plan.find((p) => p.item === 'Divine Orb')!.rules.map(parentTierOf)).toEqual(['s']);
  });

  it('writes no [SAY] rule for an off tier', () => {
    const out = withTts(text, clips, new Set(), { offTiers: new Set(['s', 'b']) });
    expect(out.items).toBe(1);
    expect(out.text).toContain('[SAY] Exalted Orb');
    expect(out.text).not.toContain('[SAY] Divine Orb');
    expect(out.text).not.toContain('[SAY] Omen of Refreshment');
    expect(withTts(text, clips).items).toBe(4);
  });

  it('still speaks on the tiers left on when an item sits on several', () => {
    // A stack rule on tier A comes before tier S: Divine Orb speaks there, and S keeps its sound.
    const reordered = parseFilter(
      'Show # $type->currency $tier->a\r\n\tBaseType == "Divine Orb"\r\n\tStackSize >= 2\r\n\tPlayAlertSound 1 300\r\n\r\n' + text,
    );
    const p2 = planTts(reordered, [clip('Divine Orb')], new Set(), { offTiers: new Set(['s']) });
    expect(p2[0]!.status).toBe('spoken');
    expect(p2[0]!.rules.map(parentTierOf)).toEqual(['a']);
  });
});
