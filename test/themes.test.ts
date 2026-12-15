import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyTheme,
  blocks,
  detectTheme,
  FILTER_THEMES,
  NEVERSINK_LOOKS,
  parseFilter,
  readStyle,
  readStyleHeader,
  serializeFilter,
  slotOf,
  THEME_SLOTS,
  themeById,
  themeIndex,
  themeLook,
  writeStyleHeader,
  DEFAULT_THEME,
} from '../src/core/filter';

// One rule for each look NeverSink 1.0.0a uses, plus a chase base and an odd alpha format.
const text = readFileSync(join(__dirname, 'fixtures/filters/themes.filter'), 'utf8');
const others = FILTER_THEMES.filter((t) => t.id !== 'neversink');

describe('filter styles (themes)', () => {
  it('starts with NeverSink and offers four more', () => {
    expect(FILTER_THEMES.map((t) => t.id)).toEqual(['neversink', 'blossom', 'verdant', 'frost', 'obsidian']);
    expect(DEFAULT_THEME.header).toBe('DEFAULT');
  });

  it('gives every look its own colours in every theme, so switching back is never ambiguous', () => {
    for (const theme of FILTER_THEMES) {
      expect(themeIndex(theme).size, theme.id).toBe(THEME_SLOTS.length);
      for (const slot of Object.keys(theme.looks)) expect(NEVERSINK_LOOKS, `${theme.id}.${slot}`).toHaveProperty(slot);
    }
  });

  it('never drops a colour NeverSink sets', () => {
    for (const theme of others) {
      for (const slot of THEME_SLOTS) {
        const ns = themeLook(DEFAULT_THEME, slot);
        const look = themeLook(theme, slot);
        for (const part of ['text', 'border', 'background'] as const) {
          if (ns[part]) expect(look[part], `${theme.id}.${slot}.${part}`).toBeDefined();
        }
      }
    }
  });

  it('finds every NeverSink look in the fixture', () => {
    const doc = parseFilter(text);
    const found = new Set(blocks(doc).map((b) => slotOf(b, DEFAULT_THEME)).filter(Boolean));
    expect(found.size).toBe(THEME_SLOTS.length);
  });

  it('recolours the labels only, and writes the style into the header', () => {
    const doc = parseFilter(text);
    const before = blocks(doc).map(readStyle);
    const result = applyTheme(doc, 'blossom');
    expect(readStyleHeader(doc)).toBe('BLOSSOM');
    expect(serializeFilter(doc)).toContain('# STYLE:    BLOSSOM');
    expect(result.restyled).toBeGreaterThan(50);
    expect(result.kept).toBe(1); // the chase base
    blocks(doc).forEach((b, i) => {
      const { textColor, borderColor, backgroundColor, ...rest } = readStyle(b);
      const { textColor: t0, borderColor: b0, backgroundColor: g0, ...rest0 } = before[i]!;
      expect(rest).toEqual(rest0);
      void [textColor, borderColor, backgroundColor, t0, b0, g0];
    });
    const jackpot = blocks(doc).find((b) => b.headerComment?.includes('!apex_stier'))!;
    expect(readStyle(jackpot).textColor).toEqual({ r: 0xe6, g: 0, b: 0x7a, a: 255 });
    const chase = blocks(doc).find((b) => b.type === 'chase')!;
    expect(readStyle(chase).borderColor).toEqual({ r: 90, g: 255, b: 130, a: 255 });
  });

  it('switches back to NeverSink byte for byte, from every theme', () => {
    for (const theme of others) {
      const doc = parseFilter(text);
      applyTheme(doc, theme.id);
      const themed = serializeFilter(doc);
      expect(themed).not.toBe(text);
      const again = parseFilter(themed);
      expect(detectTheme(again).theme.id).toBe(theme.id);
      applyTheme(again, 'neversink');
      expect(serializeFilter(again), theme.id).toBe(text);
    }
  });

  it('switches straight from one theme to another', () => {
    for (const a of others) {
      for (const b of others) {
        const via = parseFilter(text);
        applyTheme(via, a.id);
        applyTheme(via, b.id);
        const direct = parseFilter(text);
        applyTheme(direct, b.id);
        expect(serializeFilter(via), `${a.id} -> ${b.id}`).toBe(serializeFilter(direct));
      }
    }
  });

  it('knows the theme from the colours when the header line is missing', () => {
    const doc = parseFilter(text);
    applyTheme(doc, 'frost');
    const bare = parseFilter(serializeFilter(doc).replace(/^# STYLE:.*\n/m, ''));
    expect(readStyleHeader(bare)).toBeUndefined();
    const state = detectTheme(bare);
    expect(state.theme.id).toBe('frost');
    expect(state.fromHeader).toBe(false);
    expect(state.matched).toBe(state.styled - 1);
  });

  it('treats a style it does not know (one of NeverSink\'s own) as mostly unknown colours', () => {
    const doc = parseFilter(text.replace('# STYLE:    DEFAULT', '# STYLE:    NEBULA'));
    const state = detectTheme(doc);
    expect(state.fromHeader).toBe(false);
    expect(state.theme.id).toBe('neversink');
  });

  it('adds the header line after "# TYPE:" when a filter has none', () => {
    const doc = parseFilter('# VERSION: 1\n# TYPE: 2-SEMI-STRICT\n# AUTHOR: x\n\nShow\n\tSetTextColor 1 2 3\n');
    writeStyleHeader(doc, 'VERDANT');
    expect(serializeFilter(doc)).toBe('# VERSION: 1\n# TYPE: 2-SEMI-STRICT\n# STYLE:    VERDANT\n# AUTHOR: x\n\nShow\n\tSetTextColor 1 2 3\n');
    const bare = parseFilter('Show\n\tSetTextColor 1 2 3\n');
    writeStyleHeader(bare, 'FROST');
    expect(serializeFilter(bare)).toBe('# STYLE:    FROST\nShow\n\tSetTextColor 1 2 3\n');
    expect(themeById('frost')?.header).toBe('FROST');
  });
});
