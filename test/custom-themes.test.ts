import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appearanceVars, normalizeAppearance, OVERLAY_THEMES, themeById } from '../src/core/appearance';
import {
  aiInstructions,
  contrast,
  customTheme,
  EXAMPLE_THEME,
  MAIN_COLORS,
  readThemeFile,
  shadesFor,
  THEME_COLORS,
  themeColors,
  themeFromFile,
  themeGuide,
  themeNotes,
  writeThemeFile,
} from '../src/core/custom-themes';
import { parseStyleColor, readStyleJson, styleFileName } from '../src/core/style-file';

const css = (file: string) => readFileSync(join(__dirname, '../src/renderer', file), 'utf8');
const artUrl = (file: string) => `file:///app/themes/${file}`;
const noPictures = () => null;
const theme = (value: object, pictureUrl: (file: string) => string | null = noPictures) =>
  customTheme('mine.json', JSON.stringify(value), pictureUrl);

describe('style files', () => {
  it('reads colours however they are written', () => {
    expect(parseStyleColor('#5FA8F0')).toBe('#5fa8f0');
    expect(parseStyleColor('5fa8f0')).toBe('#5fa8f0');
    expect(parseStyleColor('#fa0')).toBe('#ffaa00');
    expect(parseStyleColor('#5fa8f080')).toBe('#5fa8f080');
    expect(parseStyleColor('#5fa8f0ff')).toBe('#5fa8f0');
    for (const bad of ['blue', '#12345', 'rgb(1,2,3)', '#fff; } body { display: none', '', 7, null]) expect(parseStyleColor(bad)).toBeNull();
  });

  it("takes the JSON out of an AI's answer, and says which line is broken", () => {
    expect(readStyleJson('Here you go!\n\n```json\n{ "name": "Sea" }\n```\nEnjoy {it}.')).toEqual({ raw: { name: 'Sea' } });
    expect(readStyleJson('Sure: { "name": "Sea" } done')).toEqual({ raw: { name: 'Sea' } });
    expect(readStyleJson('{\n  "name": "Sea",\n}')).toEqual({ error: expect.stringContaining('(line 3)') });
    expect(readStyleJson('{\n  "name": "Sea"')).toEqual({ error: expect.stringContaining('(line 2)') });
    expect(readStyleJson('[1]')).toHaveProperty('error');
    expect(readStyleJson('  ')).toEqual({ error: 'The file is empty.' });
  });

  it('makes file names Windows takes, none twice', () => {
    expect(styleFileName('Océan: Night / 2', [])).toBe('ocean-night-2.json');
    expect(styleFileName('Ocean', ['Ocean.json', 'ocean-2.json'])).toBe('ocean-3.json');
    expect(styleFileName('海', [])).toBe('my-style.json');
    expect(styleFileName('CON', [])).toBe('my-style-con.json');
  });
});

describe('theme files', () => {
  it('have a key for every colour the overlay style sheets take, with the default look as its standard', () => {
    const sheets = css('styles.css').replace(/\r/g, '') + css('reveal/reveal.css').replace(/\r/g, '');
    const declared = new Map([...sheets.matchAll(/^ {2}--([\w-]+): ([^;]+);/gm)].map((m) => [m[1]!, m[2]!] as const));
    const standard = themeColors(themeById('tooltip'));
    for (const { key, css: name, standard: hex } of THEME_COLORS) {
      const value = declared.get(name);
      expect(value, `--${name} is not declared`).toBeDefined();
      const [r, g, b, a] = value!.startsWith('#') ? [] : value!.match(/[\d.]+/g)!.map(Number);
      const parts = [r, g, b, a === undefined ? undefined : Math.round(a * 255)].filter((n) => n !== undefined);
      const want = value!.startsWith('#') ? value : '#' + parts.map((n) => n!.toString(16).padStart(2, '0')).join('');
      expect(hex, key).toBe(key === 'panel' ? want!.slice(0, 7) : want);
      expect(standard[key]).toBe(hex);
    }
    // Nothing coloured is left out: a theme that couldn't change it would clash with it.
    // Only the name plate isn't a theme's: it has the item's rarity colour, set per rarity.
    const covered = new Set(THEME_COLORS.map((c) => c.css));
    const coloured = [...declared].filter(([, v]) => /^(#|rgba?\()/.test(v)).map(([k]) => k);
    expect(coloured.filter((name) => !covered.has(name) && !name.startsWith('plate-'))).toEqual([]);
    expect(new Set(THEME_COLORS.map((c) => c.key)).size).toBe(THEME_COLORS.length);
  });

  it('change only what they name; the rest comes from the theme they are based on', () => {
    const mine = theme({ name: 'Mine', basedOn: 'midnight', colors: { accent: '#ff0000' } });
    expect(mine).toMatchObject({ id: 'custom:mine', problems: [], notes: [] });
    const midnight = themeById('midnight');
    expect(mine.theme.vars).toEqual({ ...midnight.vars, accent: '#ff0000' });
    expect(mine.theme.panel).toEqual(midnight.panel);
    // A copy of any built-in looks like it.
    for (const built of OVERLAY_THEMES) {
      const copy = theme({ name: 'Copy', basedOn: built.id });
      const look = (id: string) => appearanceVars({ theme: id, opacity: 0.8 }, artUrl, [copy.theme]);
      expect(look(copy.id), built.id).toEqual(look(built.id));
    }
  });

  it('name every mistake and still give a theme', () => {
    const mine = theme({
      name: 'Mine',
      basedOn: 'midnigt',
      colours: {},
      accent: '#fff',
      colors: { frme: '#112233', text: 'white', panel: '#10203080', accent: '#abc', mod: '#fff; } * { display: none' },
      picture: '../../secret.png',
      pictureWidth: 9000,
    });
    expect(mine.theme.vars.accent).toBe('#aabbcc');
    expect(mine.theme.panel).toEqual([16, 32, 48]);
    expect(mine.theme.art).toBeUndefined();
    expect(JSON.stringify(mine.theme)).not.toContain('display');
    const said = mine.problems.join('\n');
    expect(said).toContain('there is no "midnigt" (did you mean "midnight"?)');
    expect(said).toContain('"colors.frme" is not a colour the overlays have (did you mean "frame"?)');
    expect(said).toContain('"colors.text" has to be a colour like "#5fa8f0"');
    expect(said).toContain('"colors.mod" has to be a colour');
    expect(said).toContain('Panel opacity slider');
    expect(said).toContain('"colours" is not a key of a theme file (did you mean "colors"?)');
    expect(said).toContain('"accent" belongs inside "colors"');
    expect(said).toContain('without a path');
    expect(said).toContain('4000 is used');
    expect(mine.problems).toHaveLength(9);
  });

  it('keep the last good version while the file is broken', () => {
    const good = theme({ name: 'Mine', colors: { accent: '#ff0000' } });
    const broken = customTheme('mine.json', '{ "name": "Mine", ', noPictures, good);
    expect(broken).toMatchObject({ stale: true, theme: good.theme });
    expect(broken.problems[0]).toMatch(/isn't valid JSON \(line 1\)/);
    // Broken from the start: the default look, under the file's name.
    const never = customTheme('mine.json', 'nope', noPictures);
    expect(never.theme).toMatchObject({ name: 'mine', panel: themeById('tooltip').panel, vars: {} });
  });

  it('draw a picture from the folder over the panel, faded into nothing', () => {
    const picture = (file: string) => (file === 'stars.png' ? 'file:///data/styles/overlay/stars.png?v=5' : null);
    const mine = theme({ name: 'Mine', colors: { panel: '#102030' }, picture: 'stars.png', pictureWidth: 300, pictureStrength: 0.4 }, picture);
    const vars = appearanceVars({ theme: mine.id, opacity: 0.8 }, artUrl, [mine.theme]);
    expect(vars['panel-art']).toBe(
      '-webkit-cross-fade(linear-gradient(transparent, transparent), url("file:///data/styles/overlay/stars.png?v=5"), 40%) center top / 300px auto',
    );
    expect(vars.bg).toBe('rgba(16, 32, 48, 0.8)');
    expect(vars['number-shade']).toContain('rgba(16, 32, 48, 0.6)');
    expect(mine.problems).toEqual([]);
    expect(theme({ name: 'Mine', picture: 'gone.png' }, picture).problems).toEqual([expect.stringContaining('there is no "gone.png"')]);

    // Galaxy's own picture: kept, changed or taken away.
    expect(theme({ name: 'Mine', basedOn: 'galaxy' }).theme.art).toEqual(themeById('galaxy').art);
    expect(theme({ name: 'Mine', basedOn: 'galaxy', pictureStrength: 0.5 }).theme.art).toMatchObject({ file: 'galaxy.webp', strength: 0.5 });
    const bare = theme({ name: 'Mine', basedOn: 'galaxy', picture: null }).theme;
    expect(bare.art).toBeUndefined();
    expect(bare.vars['bar-art']).toBeUndefined();
    expect(bare.vars['number-shade']).toBeUndefined();
  });

  it('come back the same after writing', () => {
    const { content, problems } = readThemeFile(writeThemeFile(EXAMPLE_THEME), 'deep-sea.json');
    expect(problems).toEqual([]);
    expect(content).toEqual(EXAMPLE_THEME);
    const bare = { name: 'Mine', colors: {}, picture: null };
    expect(readThemeFile(writeThemeFile(bare), 'mine.json').content).toEqual(bare);
  });

  it('are kept in the settings even while the file is gone', () => {
    expect(normalizeAppearance({ theme: 'custom:mine' }).theme).toBe('custom:mine');
    expect(appearanceVars({ theme: 'custom:mine' }, artUrl).bg).toBe('rgba(11, 10, 9, 0.97)');
  });
});

describe('readable text', () => {
  it('is what the built-in themes and the example have', () => {
    for (const built of OVERLAY_THEMES) expect(themeNotes(built), built.id).toEqual([]);
    expect(themeNotes(themeFromFile('custom:x', EXAMPLE_THEME, noPictures))).toEqual([]);
  });

  it('is asked for when a theme goes without', () => {
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21);
    const notes = theme({ name: 'Mine', colors: { panel: '#e8e8e8', text: '#555555' } }).notes.join('\n');
    expect(notes).toContain('"panel" is light');
    expect(theme({ name: 'Mine', colors: { muted: '#333333' } }).notes).toEqual([expect.stringContaining('"muted" (#333333) is hard to read on "panel"')]);
  });
});

describe("the editor's shades", () => {
  it('make a whole readable theme out of four colours', () => {
    const picks = [
      { panel: '#071318', frameBright: '#4d9aa8', accent: '#35c6c0', text: '#e0f0f2' },
      { panel: '#160810', frameBright: '#b04a7a', accent: '#ff5fa2', text: '#f7e6ee' },
      { panel: '#101010', frameBright: '#777777', accent: '#c0ff3e', text: '#eeeeee' },
    ];
    for (const pick of picks) {
      let all: Record<string, string> = { ...themeColors(themeById('tooltip')), ...pick };
      for (const main of MAIN_COLORS) all = { ...all, ...shadesFor(main, all) };
      const made = themeFromFile('custom:x', { name: 'x', colors: all }, noPictures);
      expect(themeNotes(made), pick.accent).toEqual([]);
      // The main colours themselves are left as picked.
      expect(themeColors(made)).toMatchObject(pick);
    }
  });
});

describe('the guide', () => {
  it('has every colour, every built-in theme and an example that works', () => {
    const guide = themeGuide();
    for (const { key, standard } of THEME_COLORS) expect(guide).toContain(`| \`${key}\` | \`${standard}\` |`);
    for (const { id } of OVERLAY_THEMES) expect(guide).toContain(`| \`${id}\` |`);
    const example = customTheme('deep-sea.json', guide, noPictures);
    expect(example.problems).toEqual([]);
    expect(example.theme.name).toBe('Deep Sea');
    expect(guide).not.toMatch(/undefined|NaN|\[object/);
    expect(aiInstructions('C:\\Data\\styles\\overlay')).toContain('C:\\Data\\styles\\overlay\n');
  });
});
