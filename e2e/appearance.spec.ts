import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { appPage } from './app-page';

// The Appearance window: theme, font, text size, opacity and the price
// check's size apply to the open overlays at once and are saved. Also checks
// the tidied tray menu.

const root = join(__dirname, '..');
const item = (name: string) => readFileSync(join(root, 'test/fixtures/items', name), 'utf8');
const shots = join(__dirname, 'screenshots');

let server: MockTradeServer;
let app: ElectronApplication;
let userData: string;

test.beforeEach(async () => {
  server = await startMockTradeServer();
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, POE2PC_E2E: '1', POE2PC_TRADE_BASE_URL: server.url, POE2PC_USER_DATA: userData },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

async function priceCheck(text: string): Promise<Page> {
  const windowPromise = app.waitForEvent('window');
  await app.evaluate((_electron, t) => {
    void (globalThis as any).__poe2pc.checkText(t);
  }, text);
  const page = await windowPromise;
  await page.waitForLoadState('domcontentloaded');
  await expect(page.locator('.tt-line').first()).toBeVisible();
  return page;
}

async function openAppearance(): Promise<Page> {
  await app.evaluate(() => void (globalThis as any).__poe2pc.openAppearance());
  const page = await appPage(app, '/appearance/');
  await page.waitForLoadState('domcontentloaded');
  await expect(page.locator('body.ready')).toBeVisible();
  return page;
}

const rootVar = (page: Page, name: string) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

const savedConfig = () => JSON.parse(readFileSync(join(userData, 'config.json'), 'utf8'));

test('restyles the open price check as settings change, and saves them', async () => {
  const overlay = await priceCheck(item('rare-body-quality.txt'));
  // The default look: styles.css's own values.
  await expect.poll(() => rootVar(overlay, '--text-scale')).toBe('1');
  const nameSize = () => overlay.locator('#item-name').evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
  expect(await nameSize()).toBeCloseTo(20, 0);

  const page = await openAppearance();
  await page.setViewportSize({ width: 1340, height: 860 });
  await expect(page.locator('.theme')).toHaveCount(8);
  await expect(page.locator('.theme[aria-checked=true] .theme-name')).toHaveText('Game tooltip');

  await page.locator('.theme', { hasText: 'Midnight' }).click();
  await expect.poll(() => rootVar(overlay, '--accent')).toBe('#5fa8f0');
  await expect(page.locator('.theme[aria-checked=true] .theme-name')).toHaveText('Midnight');
  // The preview follows too.
  await expect.poll(() => page.locator('#preview').evaluate((n) => getComputedStyle(n).getPropertyValue('--accent').trim())).toBe('#5fa8f0');

  await page.locator('.font', { hasText: 'Clean sans' }).click();
  await expect.poll(() => overlay.locator('.tt-text').first().evaluate((n) => getComputedStyle(n).fontFamily)).toContain('Segoe UI');

  // Text size: 125% makes the overlay's text 25% bigger.
  await page.locator('#text-size').fill('1.25');
  await expect(page.locator('output[for=text-size]')).toHaveText('125%');
  await expect.poll(nameSize).toBeCloseTo(25, 0);

  await page.locator('#opacity').fill('0.8');
  await expect.poll(() => rootVar(overlay, '--bg')).toBe('rgba(9, 13, 22, 0.8)');

  // Price check size is the overlay's zoom.
  await page.getByRole('button', { name: 'More price check size' }).click();
  await expect(page.locator('output[for=price-size]')).toHaveText('105%');
  await expect.poll(() => overlay.evaluate(() => window.devicePixelRatio)).toBeCloseTo(1.05, 2);

  await page.screenshot({ path: join(shots, 'appearance-window.png') });
  await overlay.screenshot({ path: join(shots, 'appearance-overlay-midnight.png') });

  await expect.poll(() => savedConfig().appearance).toEqual({ theme: 'midnight', font: 'clean', textScale: 1.25, opacity: 0.8 });
  expect(savedConfig().overlay.scale).toBe(1.05);

  // Back to the defaults.
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect.poll(() => rootVar(overlay, '--text-scale')).toBe('1');
  await expect.poll(() => rootVar(overlay, '--accent')).toBe('#d9a74a');
  await expect.poll(() => savedConfig().appearance).toEqual({ theme: 'tooltip', font: 'game', textScale: 1, opacity: 0.97 });
  expect(savedConfig().overlay.scale).toBe(1);
});

test("draws item lines in the player's own font file from the data folder", async () => {
  // Any font will do: the real one can't be shipped, not even as a fixture.
  mkdirSync(join(userData, 'fonts'), { recursive: true });
  copyFileSync(join(root, 'src/renderer/fonts/MarcellusSC-Regular.ttf'), join(userData, 'fonts', 'Fontin-SmallCaps.ttf'));
  const overlay = await priceCheck(item('rare-body-quality.txt'));
  const status = () => overlay.evaluate(() => [...document.fonts].find((f) => f.family.includes('Game Font'))?.status);
  await expect.poll(status).toBe('loaded');
  expect(await overlay.locator('.tt-text').first().evaluate((n) => getComputedStyle(n).fontFamily)).toMatch(/^"Game Font"/);
});

test('styles overlays opened after the change, and leaves other windows alone', async () => {
  const page = await openAppearance();
  await page.locator('.theme', { hasText: 'Ember' }).click();
  await page.locator('#text-size').fill('0.9');
  await expect.poll(() => savedConfig().appearance?.theme).toBe('ember');

  const overlay = await priceCheck(item('rare-body-quality.txt'));
  await expect.poll(() => rootVar(overlay, '--accent')).toBe('#ef7a45');
  expect(await rootVar(overlay, '--text-scale')).toBe('0.9');
  // The Appearance window itself keeps its own root values.
  expect(await rootVar(page, '--accent')).toBe('#d9a74a');

  const sheet: string = await app.evaluate(() => (globalThis as any).__poe2pc.appearanceSheet());
  expect(sheet).toContain('--accent: #ef7a45;');
});

test('themes the mod tiers, screen check and campaign guide overlays too', async () => {
  const page = await openAppearance();
  await page.locator('.theme', { hasText: 'Verdant' }).click();
  await page.locator('#text-size').fill('1.1');
  await expect.poll(() => savedConfig().appearance?.textScale).toBe(1.1);
  const find = (part: string) => () => app.windows().find((w) => w.url().includes(part));

  await app.evaluate(async (_e, t) => (globalThis as any).__poe2pc.checkTiers(t), item('rare-ring.txt'));
  await expect.poll(() => !!find('/tiers/')(), { timeout: 15_000 }).toBe(true);
  const tiers = find('/tiers/')()!;
  await expect(tiers.locator('.tier-badge').first()).toBeVisible();
  await expect.poll(() => rootVar(tiers, '--accent')).toBe('#4fc27d');
  expect(await rootVar(tiers, '--text-scale')).toBe('1.1');
  await tiers.screenshot({ path: join(shots, 'appearance-tiers-verdant.png'), omitBackground: true });

  const right = (text: string, y: number, width: number) => ({ text, x: 900 - width, y, width, height: 22 });
  await app.evaluate(
    async (_e, lines) => (globalThis as any).__poe2pc.rewardLines(lines),
    [right('Verisium Pile', 300, 146), right('1x Chaos Orb', 363, 145), right('2x Exalted Orb', 426, 160)],
  );
  await expect.poll(() => !!find('/reveal/')(), { timeout: 15_000 }).toBe(true);
  const reveal = find('/reveal/')()!;
  await expect(reveal.locator('.reveal-badge.reward')).toHaveCount(3);
  await expect.poll(() => rootVar(reveal, '--tag-bg')).toBe('#08110c');
  await reveal.screenshot({ path: join(shots, 'appearance-reveal-verdant.png'), omitBackground: true });

  await app.evaluate(() => (globalThis as any).__poe2pc.guide.toggle());
  await expect.poll(() => !!find('/guide/')(), { timeout: 15_000 }).toBe(true);
  const guide = find('/guide/')()!;
  await expect.poll(() => rootVar(guide, '--accent')).toBe('#4fc27d');
  await guide.screenshot({ path: join(shots, 'appearance-guide-verdant.png'), omitBackground: true });
});

test("the Galaxy theme's nebula loads in every overlay", async () => {
  const page = await openAppearance();
  await page.setViewportSize({ width: 1340, height: 860 });
  await page.locator('.theme', { hasText: 'Galaxy' }).click();
  await expect.poll(() => savedConfig().appearance?.theme).toBe('galaxy');

  /** The picture behind the first panel, and whether this page may load it (its own CSP applies). */
  const art = (p: Page) =>
    p.evaluate(async () => {
      const panels = [...document.querySelectorAll('.panel')].flatMap((n) => [getComputedStyle(n), getComputedStyle(n, '::before')]);
      const url = panels.map((s) => /url\("([^"]+galaxy\.webp)"\)/.exec(s.backgroundImage)?.[1]).find(Boolean);
      if (!url) return 'no picture';
      const img = new Image();
      img.src = url;
      return img.decode().then(() => 'loaded', () => 'blocked');
    });
  expect(await art(page)).toBe('loaded');

  const overlay = await priceCheck(item('rare-body-quality.txt'));
  await expect.poll(() => art(overlay)).toBe('loaded');
  await overlay.waitForTimeout(500);
  await overlay.screenshot({ path: join(shots, 'galaxy-price.png'), omitBackground: true });

  const find = (part: string) => () => app.windows().find((w) => w.url().includes(part));
  await app.evaluate(async (_e, t) => (globalThis as any).__poe2pc.checkTiers(t), item('rare-ring.txt'));
  await expect.poll(() => !!find('/tiers/')(), { timeout: 15_000 }).toBe(true);
  const tiers = find('/tiers/')()!;
  await expect(tiers.locator('.tier-badge').first()).toBeVisible();
  await expect.poll(() => art(tiers)).toBe('loaded');
  await tiers.screenshot({ path: join(shots, 'galaxy-tiers.png'), omitBackground: true });

  await app.evaluate(() => (globalThis as any).__poe2pc.guide.toggle());
  await expect.poll(() => !!find('/guide/')(), { timeout: 15_000 }).toBe(true);
  const guide = find('/guide/')()!;
  await expect.poll(() => art(guide)).toBe('loaded');
  await guide.screenshot({ path: join(shots, 'galaxy-guide.png'), omitBackground: true });
  await page.screenshot({ path: join(shots, 'galaxy-appearance.png') });
});

test('every theme in the preview', async () => {
  const page = await openAppearance();
  await page.setViewportSize({ width: 1340, height: 860 });
  for (const name of ['Game tooltip', 'Obsidian', 'Midnight', 'Ember', 'Verdant', 'Amethyst', 'Galaxy', 'High contrast']) {
    await page.locator('.theme', { hasText: name }).click();
    await expect(page.locator('.theme[aria-checked=true] .theme-name')).toHaveText(name);
    await page.locator('#preview').screenshot({ path: join(shots, `appearance-${name.toLowerCase().replace(/ /g, '-')}.png`) });
  }
  await page.locator('#text-size').fill('1.4');
  await page.locator('#preview').screenshot({ path: join(shots, 'appearance-text-140.png') });
  await page.locator('#text-size').fill('0.8');
  await page.locator('#preview').screenshot({ path: join(shots, 'appearance-text-80.png') });
});

test('the tray menu has no dev tools and lists the hotkeys', async () => {
  const menu = (await app.evaluate(() => (globalThis as any).__poe2pc.trayMenu())) as unknown[];
  const flat = JSON.stringify(menu);
  expect(flat).not.toMatch(/dev tools|Developer/i);
  expect(menu[0]).toMatch(/^PoE2 Buddy v\d+\.\d+\.\d+ \(dev copy\)$/);
  expect(menu).toContain('Loot filter designer (Ctrl+F)');
  expect(menu).toContain('Money making guides (Ctrl+O)');
  expect(menu).toContain('Overlay appearance...');
  const hotkeys = menu.find((i) => typeof i === 'object' && (i as any).label === 'Hotkeys') as { submenu: string[] };
  expect(hotkeys.submenu).toContain('Price check: Ctrl+E');
  expect(hotkeys.submenu).toContain('Screen check: Ctrl+Q or F7');
  const advanced = menu.find((i) => typeof i === 'object' && (i as any).label === 'Advanced settings') as { submenu: string[] };
  expect(advanced.submenu).toEqual(['Edit settings file (config.json)', 'Reload settings file']);
  expect(menu[menu.length - 1]).toBe('Quit');
});
