import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  appearanceCss,
  appearanceVars,
  DEFAULT_APPEARANCE,
  gameFontCss,
  isOverlayPage,
  normalizeAppearance,
  normalizeOverlayScale,
  OVERLAY_FONTS,
  OVERLAY_SCALE,
  OVERLAY_THEMES,
} from '../src/core/appearance';
import { DEFAULT_CONFIG, mergeConfig } from '../src/core/config';
import { hotkeyMenuLines, keyLabel, withKey } from '../src/core/hotkey-menu';

const renderer = join(__dirname, '../src/renderer');
const css = (file: string) => readFileSync(join(renderer, file), 'utf8');
const artUrl = (file: string) => `file:///app/themes/${file}`;

describe('appearance settings', () => {
  it('defaults to the look the overlays had before themes', () => {
    expect(DEFAULT_CONFIG.appearance).toEqual({ theme: 'tooltip', font: 'game', textScale: 1, opacity: 0.97 });
    expect(DEFAULT_APPEARANCE).toEqual(DEFAULT_CONFIG.appearance);
    // styles.css's own panel colour and alpha.
    expect(appearanceVars(DEFAULT_APPEARANCE, artUrl).bg).toBe('rgba(11, 10, 9, 0.97)');
    expect(css('styles.css')).toContain('--bg: rgba(11, 10, 9, 0.97);');
    expect(OVERLAY_SCALE.default).toBe(DEFAULT_CONFIG.overlay.scale);
  });

  it('keeps saved settings and fills in old config files', () => {
    expect(mergeConfig({}).appearance).toEqual(DEFAULT_APPEARANCE);
    const saved = mergeConfig({ appearance: { theme: 'midnight', textScale: 1.2 } }).appearance;
    expect(saved).toEqual({ theme: 'midnight', font: 'game', textScale: 1.2, opacity: 0.97 });
  });

  it('falls back to the defaults and limits for hand-edited values', () => {
    expect(normalizeAppearance({ theme: 'neon', font: 'comic', textScale: 9, opacity: 0.1 })).toEqual({
      theme: 'tooltip',
      font: 'game',
      textScale: 1.4,
      opacity: 0.6,
    });
    expect(normalizeAppearance({ textScale: Number.NaN, opacity: '0.8' as unknown as number })).toMatchObject({ textScale: 1, opacity: 0.97 });
    // Snapped to the slider step.
    expect(normalizeAppearance({ textScale: 1.1500000001 }).textScale).toBe(1.15);
    expect(normalizeOverlayScale(0.871)).toBe(0.85);
    expect(normalizeOverlayScale(5)).toBe(OVERLAY_SCALE.max);
    expect(normalizeOverlayScale(undefined)).toBe(1);
  });

  it('turns the settings into CSS variables for the overlays', () => {
    const vars = appearanceVars({ theme: 'ember', font: 'clean', textScale: 1.25, opacity: 0.8 }, artUrl);
    expect(vars.bg).toBe('rgba(18, 9, 8, 0.8)');
    expect(vars['text-scale']).toBe('1.25');
    expect(vars.serif).toContain('Segoe UI');
    expect(vars.accent).toBe('#ef7a45');
    const sheet = appearanceCss({ theme: 'ember', font: 'clean', textScale: 1.25, opacity: 0.8 }, artUrl);
    // html:root outranks the overlays' own :root blocks.
    expect(sheet.startsWith('html:root {\n')).toBe(true);
    expect(sheet).toContain('  --text-scale: 1.25;\n');
    expect(sheet).toContain('  --accent: #ef7a45;\n');
  });

  it('themes only set variables the overlay style sheets use', () => {
    const declared = new Set(
      [css('styles.css'), css('reveal/reveal.css')].flatMap((text) => [...text.matchAll(/^\s*--([\w-]+):/gm)].map((m) => m[1])),
    );
    const used = new Set(
      ['styles.css', 'tiers/tiers.css', 'reveal/reveal.css', 'guide/guide.css'].flatMap((f) => [...css(f).matchAll(/var\(--([\w-]+)/g)].map((m) => m[1])),
    );
    for (const theme of OVERLAY_THEMES) {
      for (const name of Object.keys(appearanceVars({ theme: theme.id }, artUrl))) {
        expect(declared.has(name), `${theme.id}: --${name} is not declared`).toBe(true);
        expect(used.has(name), `${theme.id}: --${name} is never used`).toBe(true);
      }
    }
    expect(new Set(OVERLAY_THEMES.map((t) => t.id)).size).toBe(OVERLAY_THEMES.length);
    expect(new Set(OVERLAY_FONTS.map((f) => f.id)).size).toBe(OVERLAY_FONTS.length);
  });

  it("draws a theme's picture over the panel colour, which keeps the panel opacity", () => {
    const vars = appearanceVars({ theme: 'galaxy', opacity: 0.8 }, artUrl);
    expect(vars['panel-art']).toBe('url("file:///app/themes/galaxy.webp") center top / 720px auto');
    expect(vars.bg).toBe('rgba(13, 7, 26, 0.8)');
    expect(appearanceVars({ theme: 'amethyst' }, artUrl)['panel-art']).toBeUndefined();
    for (const theme of OVERLAY_THEMES) {
      if (theme.art) expect(existsSync(join(renderer, 'themes', theme.art.file)), theme.id).toBe(true);
    }
    // Every panel background has the picture in it, or a theme's panels would not match.
    for (const file of ['styles.css', 'crafting/crafting.css']) {
      const panels = css(file).split('\n').filter((l) => /background:.*var\(--bg\)/.test(l));
      expect(panels.length).toBeGreaterThan(0);
      for (const rule of panels) expect(rule, file).toContain('var(--panel-art), ');
    }
  });

  it('scales every font size in the overlays with the text size', () => {
    for (const file of ['styles.css', 'tiers/tiers.css', 'reveal/reveal.css', 'guide/guide.css']) {
      const sizes = [...css(file).matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1]!.trim());
      expect(sizes.length).toBeGreaterThan(0);
      for (const size of sizes) {
        if (size === 'inherit') continue;
        expect(size, `${file}: ${size}`).toMatch(/var\(--text-scale\)/);
      }
    }
  });

  it("turns ligatures off wherever the game's font may be drawn: its ffi is an empty glyph", () => {
    const files = readdirSync(renderer, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.css'));
    const faces = files.flatMap((f) => [...css(f).matchAll(/@font-face\s*{[^}]*}/g)].map((m) => ({ f, rule: m[0] })));
    const fontin = faces.filter(({ rule }) => /local\('Fontin/.test(rule));
    expect(fontin.length).toBeGreaterThan(0);
    for (const { f, rule } of fontin) expect(rule, f).toContain("font-feature-settings: 'liga' 0;");
    expect(gameFontCss('file:///C:/fonts/Fontin-SmallCaps.ttf')).toContain("font-feature-settings: 'liga' 0;");
  });

  it('styles only the overlay pages', () => {
    const dist = 'file:///D:/Dev/poe2-price-checker/dist/renderer';
    expect(isOverlayPage(`${dist}/index.html`)).toBe(true);
    expect(isOverlayPage(`${dist}/tiers/index.html`)).toBe(true);
    expect(isOverlayPage(`${dist}/listings/index.html`)).toBe(true);
    expect(isOverlayPage(`${dist}/reveal/index.html`)).toBe(true);
    expect(isOverlayPage(`${dist}/biomes/index.html`)).toBe(true);
    expect(isOverlayPage(`${dist}/guide/index.html`)).toBe(true);
    expect(isOverlayPage('file:///C:/Program%20Files/app/resources/app.asar/dist/renderer/index.html')).toBe(true);
    expect(isOverlayPage(`${dist}/crafting/index.html`)).toBe(true);
    expect(isOverlayPage(`${dist}/filter-designer/index.html`)).toBe(false);
    expect(isOverlayPage(`${dist}/appearance/index.html`)).toBe(false);
    expect(isOverlayPage(`${dist}/money-guides/index.html`)).toBe(false);
    expect(isOverlayPage(`${dist}/sales/index.html`)).toBe(false);
    expect(isOverlayPage('https://www.pathofexile.com/renderer/index.html')).toBe(false);
    expect(isOverlayPage('')).toBe(false);
  });
});

describe('tray hotkeys list', () => {
  it('names each feature with its keys', () => {
    expect(keyLabel('CommandOrControl+Shift+G')).toBe('Ctrl+Shift+G');
    expect(hotkeyMenuLines(DEFAULT_CONFIG.hotkeys)).toEqual([
      'Price check: Ctrl+E',
      'Mod tiers: F6',
      'Crafting simulator: Ctrl+T',
      'Screen check: Ctrl+Q or F7',
      'Loot filter designer: Ctrl+F',
      'Money making guides: Ctrl+O',
      'Currency exchange: F9',
      'Campaign guide: Ctrl+Shift+G',
      'Guide next / previous step: Ctrl+Shift+Right / Ctrl+Shift+Left',
      'Dashboard: F10',
      'Close an overlay: Escape',
    ]);
  });

  it('says when a key is taken or turned off', () => {
    const lines = hotkeyMenuLines({ ...DEFAULT_CONFIG.hotkeys, tierCheck: '', revealCheck: '' }, { priceCheck: true });
    expect(lines[0]).toBe('Price check: Ctrl+E (taken by another app)');
    expect(lines[1]).toBe('Mod tiers: off (set in the settings file)');
    expect(lines[3]).toBe('Screen check: Ctrl+Q');
  });

  it('adds a working key to a menu entry', () => {
    expect(withKey('Loot filter designer', 'CommandOrControl+F')).toBe('Loot filter designer (Ctrl+F)');
    expect(withKey('Loot filter designer', 'CommandOrControl+F', false)).toBe('Loot filter designer');
    expect(withKey('Money making guides', '')).toBe('Money making guides');
  });
});
