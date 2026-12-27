import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyTheme,
  blocks,
  carriedTheme,
  DEFAULT_THEME,
  detectTheme,
  FILTER_THEMES,
  hardToRead,
  LOOK_GROUPS,
  LOOK_INFO,
  looksOf,
  parseFilter,
  readFilterStyle,
  readFilterStyles,
  readStyle,
  readStyleHeader,
  sameLooks,
  serializeFilter,
  slotOf,
  styleGuide,
  stylePrompt,
  THEME_SLOTS,
  themeById,
  themeIndex,
  themeLook,
  writeStyleFile,
} from '../src/core/filter';

// One rule for each look NeverSink uses, plus a chase base (test/themes.test.ts).
const text = readFileSync(join(__dirname, 'fixtures/filters/themes.filter'), 'utf8');

const style = (colors: unknown, more: object = {}) => readFilterStyle('Cherry.json', JSON.stringify({ name: 'Cherry Cola', colors, ...more }));
const cherry = style({
  jackpot: { text: '#ffffff', border: '#ffffff', background: '#d0103a' },
  currencyA: { text: '#ffffff', border: '#ffd000', background: '#a01030cc' },
}).theme!;

describe('style files', () => {
  it('takes what is left out from the style it is based on', () => {
    const s = style({ uniqueA: { background: '#102030' } }, { basedOn: 'Blossom', author: 'Me', description: 'Dark  uniques' });
    expect(s.problems).toEqual([]);
    expect(s.theme).toMatchObject({ id: 'custom:Cherry.json', name: 'Cherry Cola', header: 'Cherry Cola', blurb: 'Dark uniques', custom: true });
    const blossom = themeById('blossom')!;
    expect(themeLook(s.theme!, 'jackpot')).toEqual(themeLook(blossom, 'jackpot'));
    expect(themeLook(s.theme!, 'uniqueA').text).toEqual(themeLook(blossom, 'uniqueA').text);
    expect(themeLook(s.theme!, 'uniqueA').background?.rgba).toEqual({ r: 0x10, g: 0x20, b: 0x30, a: 255 });
  });

  it('says what is wrong and keeps the rest', () => {
    const s = style({
      currencyA: { text: 'white', background: '#a01030', glow: '#ffffff' },
      curencyB: { text: '#000000' },
      currencyC: '#ffffff',
      uniqueB: { text: 'none' },
      CURRENCYD: { text: '#112233' },
    }, { basedOn: 'nebula' });
    expect(s.theme).toBeDefined();
    expect(s.problems).toEqual([
      expect.stringContaining('"basedOn": there is no "nebula"'),
      expect.stringContaining('"currencyA": "white" is not a colour for its text'),
      expect.stringContaining('"currencyA": a look has text, border and background, not "glow"'),
      expect.stringContaining('"curencyB": there is no look with this name (did you mean "currencyB"?)'),
      expect.stringContaining('"currencyC" has to be an object'),
      expect.stringContaining('"uniqueB": it needs a text colour'),
    ]);
    expect(themeLook(s.theme!, 'currencyA').background?.rgba).toMatchObject({ r: 0xa0, g: 0x10, b: 0x30 });
    expect(themeLook(s.theme!, 'currencyD').text?.rgba).toMatchObject({ r: 0x11, g: 0x22, b: 0x33 });
  });

  it('turns away files with nothing to use, and names a filter could not hold', () => {
    expect(readFilterStyle('a.json', '{ "name": "A", }').problems[0]).toMatch(/isn't valid JSON \(line 1\)/);
    expect(readFilterStyle('a.json', '[]').theme).toBeUndefined();
    expect(readFilterStyle('a.json', '{"name":"package","version":"1"}').problems[0]).toContain('no "colors"');
    expect(style({ jackpot: { text: 'red' } }).theme).toBeUndefined();
    const named = (name: string) => readFilterStyle('a.json', JSON.stringify({ name, colors: { jackpot: { text: '#ffffff' } } }));
    expect(named('frost').problems[0]).toContain('one of the app\'s own styles');
    expect(named('DEFAULT').theme).toBeUndefined();
    expect(named('x'.repeat(41)).theme).toBeUndefined();
    expect(named('Two\nlines').name).toBe('Two lines');
  });

  it('counts a name once', () => {
    const file = (name: string) => JSON.stringify({ name, colors: { jackpot: { text: '#ffffff' } } });
    const [a, b, c] = readFilterStyles([{ file: 'a.json', text: file('Cherry') }, { file: 'b.json', text: file('cherry') }, { file: 'c.json', text: file('Lime') }]);
    expect(a!.theme && c!.theme).toBeTruthy();
    expect(b!.theme).toBeUndefined();
    expect(b!.problems[0]).toContain('a.json already has the name');
  });

  it('reads back what it writes', () => {
    for (const from of [DEFAULT_THEME, themeById('obsidian')!, cherry]) {
      const written = writeStyleFile({ name: 'Copy', author: 'Me "quoted"', basedOn: 'neversink', looks: looksOf(from) });
      const back = readFilterStyle('Copy.json', written);
      expect(back.problems).toEqual([]);
      expect(back.source!.author).toBe('Me "quoted"');
      expect(sameLooks(back.theme!, from)).toBe(true);
    }
  });

  it('warns about text nobody can read, and never about the built-in styles', () => {
    expect(style({ currencyA: { text: '#a01030', background: '#a01838' } }).notes).toEqual([expect.stringContaining('"currencyA": the text is hard to read')]);
    for (const theme of FILTER_THEMES) expect(hardToRead(looksOf(theme)), theme.id).toEqual([]);
  });
});

describe('a filter in a style of the player\'s own', () => {
  it('carries the style, and goes back to NeverSink byte for byte', () => {
    const doc = parseFilter(text);
    applyTheme(doc, cherry);
    const styled = serializeFilter(doc);
    expect(styled).toContain('# STYLE:    Cherry Cola\n# @look jackpot #ffffffff #ffffffff #d0103aff\n# @look currencyA #ffffffff #ffd000ff #a01030cc\n');
    // The file is gone, or a friend never had it: the filter is enough.
    const again = parseFilter(styled);
    const state = detectTheme(again);
    expect(state.theme).toMatchObject({ name: 'Cherry Cola', custom: true });
    expect(sameLooks(state.theme, cherry)).toBe(true);
    expect(state.matched).toBe(state.styled - 1); // the chase base
    applyTheme(again, 'neversink');
    expect(serializeFilter(again)).toBe(text);
  });

  it('switches to and from every built-in style as if it had never been there', () => {
    for (const theme of FILTER_THEMES) {
      const via = parseFilter(text);
      applyTheme(via, theme);
      applyTheme(via, cherry);
      applyTheme(via, theme);
      const direct = parseFilter(text);
      applyTheme(direct, theme);
      expect(serializeFilter(via), theme.id).toBe(serializeFilter(direct));
      expect(carriedTheme(via)).toBeUndefined();
    }
  });

  it('follows a style whose file changed', () => {
    const doc = parseFilter(text);
    applyTheme(doc, cherry);
    const redder = style({ jackpot: { text: '#ffffff', border: '#ffffff', background: '#ff0000' } }).theme!;
    expect(sameLooks(detectTheme(doc).theme, redder)).toBe(false);
    applyTheme(doc, redder);
    const direct = parseFilter(text);
    applyTheme(direct, redder);
    expect(serializeFilter(doc)).toBe(serializeFilter(direct));
  });

  it('keeps looks apart that the style gives the same colours', () => {
    const same = { text: '#ffffff', border: '#ffffff', background: '#0000ff' };
    const flat = style(Object.fromEntries(THEME_SLOTS.map((slot) => [slot, same])));
    expect(flat.problems).toEqual([]);
    expect(themeIndex(flat.theme!).size).toBe(THEME_SLOTS.length);
    for (const slot of THEME_SLOTS) {
      const { background, text: letters } = themeLook(flat.theme!, slot);
      expect(background?.rgba).toEqual({ r: 0, g: 0, b: 255, a: 255 });
      expect(letters!.rgba.b).toBeGreaterThan(255 - THEME_SLOTS.length);
    }
    const doc = parseFilter(text);
    applyTheme(doc, flat.theme!);
    applyTheme(doc, 'neversink');
    expect(serializeFilter(doc)).toBe(text);
  });

  it('can give a look a colour NeverSink leaves out, and takes it off again', () => {
    const boxed = style({ uniqueC: { background: '#201008', border: '#bc6025' }, currencyE: { background: '#00000080' } }).theme!;
    const doc = parseFilter(text);
    applyTheme(doc, boxed);
    const rule = blocks(doc).find((b) => slotOf(b, boxed) === 'uniqueC')!;
    expect(readStyle(rule).backgroundColor).toEqual({ r: 0x20, g: 0x10, b: 0x08, a: 255 });
    applyTheme(doc, 'frost');
    const direct = parseFilter(text);
    applyTheme(direct, 'frost');
    expect(serializeFilter(doc)).toBe(serializeFilter(direct));
  });

  it('works with Windows line endings and a filter without a style line', () => {
    const crlf = text.replace(/\n/g, '\r\n');
    const doc = parseFilter(crlf);
    applyTheme(doc, cherry);
    expect(serializeFilter(doc)).not.toMatch(/[^\r]\n/);
    applyTheme(doc, 'neversink');
    expect(serializeFilter(doc)).toBe(crlf);
    const bare = parseFilter(text.replace(/^# STYLE:.*\n/m, ''));
    applyTheme(bare, cherry);
    expect(readStyleHeader(bare)).toBe('Cherry Cola');
    expect(detectTheme(bare).theme.name).toBe('Cherry Cola');
  });

  it('shrugs off damaged look lines', () => {
    const doc = parseFilter(text.replace('# STYLE:    DEFAULT', '# STYLE:    Odd\n# @look nothing #ffffff - -\n# @look jackpot - - -\n# @look currencyA #12345 x y'));
    const { theme } = detectTheme(doc);
    expect(theme.name).toBe('Odd');
    expect(sameLooks(theme, DEFAULT_THEME)).toBe(true);
    applyTheme(doc, 'neversink');
    expect(serializeFilter(doc)).toBe(text);
  });
});

describe('the guide for the player\'s AI', () => {
  it('covers every look once', () => {
    expect(Object.keys(LOOK_INFO).sort()).toEqual([...THEME_SLOTS].sort());
    expect(LOOK_GROUPS.flatMap((g) => g.slots)).toHaveLength(THEME_SLOTS.length);
    const guide = styleGuide();
    for (const slot of THEME_SLOTS) expect(guide.match(new RegExp(`^\\| \`${slot}\` \\|`, 'gm')), slot).toHaveLength(1);
  });

  it('has an example that works, in what gets copied too', () => {
    const prompt = stylePrompt('Deep reds', 'C:\\styles\\loot-filter');
    expect(prompt).toContain('Deep reds');
    expect(prompt).toContain('C:\\styles\\loot-filter');
    const example = /```json\n([\s\S]*?)```/.exec(prompt)![1]!;
    const s = readFilterStyle('Cherry Cola.json', example);
    expect([...s.problems, ...s.notes]).toEqual([]);
    expect(s.theme!.name).toBe('Cherry Cola');
  });
});
