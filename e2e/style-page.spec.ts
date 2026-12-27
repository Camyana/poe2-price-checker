import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja } from './mock-ninja';
import { appPage } from './app-page';

// The designer's Style page: NeverSink's look plus four colour themes for the whole filter.
const root = join(__dirname, '..');
const fixtures = join(root, 'test/fixtures/filters');
/** Set POE2PC_STYLE_FIXTURE to a real NeverSink filter to screenshot every style with it. */
const realFilter = process.env.POE2PC_STYLE_FIXTURE;
const shots = join(root, 'e2e/screenshots');

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let app: ElectronApplication;
let filterDir: string;

async function launch(fixture: string): Promise<Page> {
  trade = await startMockTradeServer();
  ninja = await startNinja();
  filterDir = mkdtempSync(join(tmpdir(), 'poe2pc-filters-'));
  copyFileSync(fixture, join(filterDir, 'My filter.filter'));
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_NINJA_BASE_URL: ninja.url,
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
      POE2PC_FILTER_DIR: filterDir,
      POE2PC_GAME_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-game-')),
      POE2PC_DESIGNER_MODE: 'simple',
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app, '/filter-designer/');
  await page.setViewportSize({ width: 1360, height: 900 });
  await expect(page.locator('#s-wizard')).toBeVisible();
  return page;
}

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
});

const saved = () => readFileSync(join(filterDir, 'My filter.filter'), 'utf8');

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(shots, { recursive: true });
  for (let attempt = 0; ; attempt++) {
    try {
      await page.screenshot({ path: join(shots, `${name}.png`) });
      return;
    } catch (err) {
      if (attempt === 2) throw err;
      await page.waitForTimeout(300);
    }
  }
}

test('style page: pick a theme, preview others, save, and go back to NeverSink byte for byte', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch(join(fixtures, 'themes.filter'));

  // The wizard has a Style step before Play.
  await expect(page.locator('.s-stepper li[data-step="style"]')).toHaveCount(1);
  await page.locator('#s-wiz-close').click();
  // Opening the fixture brings its renamed items up to date (renamed-bases.ts), so that is what to come back to.
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  const original = saved();

  await expect(page.locator('.s-tile[data-page="style"] .s-tile-value')).toHaveText('NeverSink');
  await page.locator('.s-rail-btn[data-page="style"]').click();
  const cards = page.locator('.s-style-card');
  await expect(cards).toHaveCount(5);
  await expect(cards.locator('.s-style-name')).toHaveText(['NeverSink', 'Blossom', 'Verdant', 'Frost', 'Obsidian']);
  await expect(page.locator('.s-style-card.active')).toHaveAttribute('data-theme', 'neversink');

  // Each card shows real drops from the filter in its colours.
  const jackpot = page.locator('.s-style-card[data-theme="blossom"] .item-label[data-slot="jackpot"]');
  await expect(jackpot).toHaveCSS('color', 'rgb(230, 0, 122)');

  // Hovering a card previews it below; leaving goes back to the one in use.
  await page.locator('.s-style-card[data-theme="frost"]').hover();
  await expect(page.locator('#s-style-big .s-sub')).toHaveText('Frost');
  await expect(page.locator('#s-style-preview .item-label[data-slot="currencyA"]').first()).toHaveCSS('background-color', 'rgb(31, 111, 209)');
  await page.mouse.move(5, 5);
  await expect(page.locator('#s-style-big .s-sub')).toHaveText('NeverSink');

  // Picking one recolours the filter; Save writes it.
  await page.locator('.s-style-card[data-theme="blossom"]').click();
  await expect(page.locator('.s-style-card.active')).toHaveAttribute('data-theme', 'blossom');
  await expect(page.locator('#status')).toContainText('Blossom style');
  await page.mouse.move(5, 5);
  await shot(page, 'style-page-blossom');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toContain('# STYLE:    BLOSSOM');
  expect(saved()).toContain('SetTextColor 230 0 122 255');
  // The chase base keeps its own colours.
  expect(saved()).toContain('SetBorderColor 90 255 130 255');

  // Undo goes back one pick.
  await page.locator('.s-style-card[data-theme="obsidian"]').click();
  await expect(page.locator('.s-style-card.active')).toHaveAttribute('data-theme', 'obsidian');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.s-style-card.active')).toHaveAttribute('data-theme', 'blossom');

  // Home sums it up.
  await page.locator('.s-rail-btn[data-page="home"]').click();
  await expect(page.locator('.s-tile[data-page="style"] .s-tile-value')).toHaveText('Blossom');

  // Back to NeverSink: the file is the original again, byte for byte.
  await page.locator('.s-rail-btn[data-page="style"]').click();
  await page.locator('.s-style-card[data-theme="verdant"]').click();
  await page.locator('.s-style-card[data-theme="neversink"]').click();
  await expect(page.locator('.s-style-card.active')).toHaveAttribute('data-theme', 'neversink');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toBe(original);
});

test('style page: a filter with its own colours can\'t be restyled', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch(join(fixtures, 'currency-tiers.filter'));
  await expect(page.locator('.s-stepper li[data-step="style"]')).toHaveCount(0);
  await page.locator('#s-wiz-close').click();
  await page.locator('.s-rail-btn[data-page="style"]').click();
  await expect(page.locator('#s-style-unsupported')).toBeVisible();
  await expect(page.locator('.s-style-card:enabled')).toHaveCount(0);
  await expect(page.locator('.s-style-card.active')).toHaveCount(0);
});

test('style page screenshots with a real filter', async () => {
  test.skip(!realFilter, 'Set POE2PC_STYLE_FIXTURE to a real NeverSink filter.');
  const page = await launch(realFilter!);
  await page.locator('#s-wiz-close').click();
  await page.locator('.s-rail-btn[data-page="style"]').click();
  for (const theme of ['neversink', 'blossom', 'verdant', 'frost', 'obsidian']) {
    await page.locator(`.s-style-card[data-theme="${theme}"]`).click();
    await expect(page.locator('.s-style-card.active')).toHaveAttribute('data-theme', theme);
    await page.mouse.move(5, 5);
    await shot(page, `style-real-${theme}`);
  }
  await page.locator('.s-rail-btn[data-page="home"]').click();
  await page.locator('#s-open-setup').click();
  await page.locator('.s-stepper li[data-step="style"]').waitFor();
  for (let i = 0; i < 6; i++) {
    if ((await page.locator('.s-wizard-title').textContent()) === 'Pick a style') break;
    await page.locator('#s-wiz-next').click();
  }
  await shot(page, 'style-real-wizard');
});
