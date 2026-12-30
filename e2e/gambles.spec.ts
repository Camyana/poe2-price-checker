import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja, type UniqueLine } from './mock-ninja';
import { appPage } from './app-page';

// "Gamble": bases worth an Orb of Chance, and the price from which they show in the filter.
const root = join(__dirname, '..');
/** Set POE2PC_GAMBLE_FIXTURE to a real filter and POE2PC_GAMBLE_PRICES to a list of unique prices to screenshot the page with them. */
const fixture = process.env.POE2PC_GAMBLE_FIXTURE ?? join(root, 'test/fixtures/filters/build-strictness.filter');
const shots = join(root, 'e2e/screenshots');

const line = (name: string, baseType: string, primaryValue: number, listingCount: number): UniqueLine => ({ name, baseType, primaryValue, listingCount });
const UNIQUES: Record<string, UniqueLine[]> = {
  UniqueAccessories: [
    line('Mageblood', 'Utility Belt', 560, 3630),
    line("Cat O' Nine Tails", 'Utility Belt', 0.05, 3100),
    line('Headhunter', 'Heavy Belt', 294, 357),
    line('The Gnashing Sash', 'Wide Belt', 179, 20),
    line('Astramentis', 'Stellar Amulet', 1.18, 1500),
    line('Defiance of Destiny', 'Jade Amulet', 0.29, 2100),
  ],
  UniqueArmours: [line('The Vertex', 'Tribal Mask', 8.5, 420), line('The Wanderer', 'Leather Vest', 6, 310), line('Blood Price', 'Fierce Greathelm', 30, 2)],
  UniqueTablets: [line('The Grand Project', 'Irradiated Tablet', 9, 240)],
};
if (process.env.POE2PC_GAMBLE_PRICES) UNIQUES.UniqueWeapons = JSON.parse(readFileSync(process.env.POE2PC_GAMBLE_PRICES, 'utf8')) as UniqueLine[];

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let app: ElectronApplication;
let filterDir: string;

async function launch(mode: 'simple' | 'advanced'): Promise<Page> {
  trade = await startMockTradeServer();
  ninja = await startNinja({}, process.env.POE2PC_GAMBLE_PRICES ? { UniqueWeapons: UNIQUES.UniqueWeapons! } : UNIQUES);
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
      POE2PC_DESIGNER_MODE: mode,
      POE2PC_GAME_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-game-')),
      POE2PC_VOICES_DIR: '',
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app, '/filter-designer/');
  await page.setViewportSize({ width: 1360, height: 980 });
  mkdirSync(shots, { recursive: true });
  return page;
}

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
});

const saved = () => readFileSync(join(filterDir, 'My filter.filter'), 'utf8').replace(/\r\n/g, '\n');
const gambleBases = () => /\$tier->gamble\b[^]*?\n#?\tBaseType == (.*)\n/.exec(saved())?.[1];
const row = (page: Page, base: string) => page.locator(`.gm-row[data-gamble="${base}"]`);

async function openGamble(page: Page): Promise<void> {
  await expect(page.locator('#s-wizard, .s-tile').first()).toBeVisible();
  if (await page.locator('#s-wiz-close').isVisible()) await page.locator('#s-wiz-close').click();
  await page.locator('.s-rail-btn[data-page="gamble"]').click();
  await expect(page.locator('.gm-row[data-gamble]').first()).toBeVisible();
}

test('simple: the gambles ranked by value with their chances, and a price that puts them in the filter', async () => {
  test.skip(!!process.env.POE2PC_GAMBLE_PRICES, 'Assertions target the prices above.');
  const page = await launch('simple');
  await openGamble(page);
  const rows = page.locator('.gm-row[data-gamble]');
  expect(await rows.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.gamble))).toEqual([
    'Utility Belt', 'Heavy Belt', 'Fierce Greathelm', 'Irradiated Tablet', 'Tribal Mask', 'Leather Vest', 'Stellar Amulet', 'Jade Amulet',
  ]);
  // Base, what the orb makes of it, what that sells for, and the chance.
  await expect(row(page, 'Heavy Belt')).toContainText('Headhunter');
  await expect(row(page, 'Heavy Belt')).toContainText('294 div');
  await expect(row(page, 'Heavy Belt')).toContainText('1 in 3,500');
  await expect(row(page, 'Heavy Belt')).toContainText('1 hit in 3,492 orbs');
  await expect(row(page, 'Heavy Belt')).toContainText("Never Zerphi's Genesis: only from The Trialmaster");
  await expect(row(page, 'Utility Belt')).toContainText('Under 1 in 1,100');
  await expect(row(page, 'Utility Belt')).toContainText('no hits in 3,207 orbs');
  await expect(row(page, 'Utility Belt')).toContainText("Or Cat O' Nine Tails (1 in 22)");
  await expect(row(page, 'Tribal Mask')).toContainText('1 in 125');
  await expect(row(page, 'Leather Vest')).toContainText('Unknown');
  await expect(row(page, 'Fierce Greathelm')).toContainText('only 2 listed');

  // The threshold: bases from 1 div, but not one with a price from two sellers.
  await expect(page.locator('#gamble-state')).toHaveText('6 bases at this price');
  await page.locator('#gamble-min').fill('5');
  await page.locator('#gamble-min').press('Enter');
  await expect(page.locator('#gamble-state')).toHaveText('5 bases at this price');
  await expect(page.locator('#save')).toHaveText('Saved');
  await page.locator('#gamble-filter .slider').click();
  await expect(page.locator('#gamble-state')).toHaveText('5 bases in the filter');
  await expect(page.locator('#status')).toContainText('5 gamble bases will stand out');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(gambleBases()).toBe('"Heavy Belt" "Irradiated Tablet" "Leather Vest" "Tribal Mask" "Utility Belt"');
  expect(saved()).toContain('\t# @gamble from 5 divine\n');

  // Lower, in another currency, changes the filter at once.
  await page.locator('#gamble-filter [data-unit="exalted"]').click();
  await expect(page.locator('#gamble-state')).toHaveText('7 bases in the filter');
  await page.locator('#gamble-min').fill('100');
  await page.locator('#gamble-min').press('Enter');
  await expect(page.locator('#gamble-state')).toHaveText('6 bases in the filter');

  // One base in or out by hand, whatever the price.
  await row(page, 'Leather Vest').locator('.gm-pick').click();
  await expect(row(page, 'Leather Vest').locator('.gm-pick')).toHaveText('Not shown');
  await row(page, 'Fierce Greathelm').locator('.gm-pick').click();
  await expect(row(page, 'Fierce Greathelm').locator('.gm-pick')).toHaveText('Shown');
  await expect(page.locator('#gamble-state')).toHaveText('6 bases in the filter · 2 picks of yours');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(gambleBases()).toBe('"Fierce Greathelm" "Heavy Belt" "Irradiated Tablet" "Stellar Amulet" "Tribal Mask" "Utility Belt"');

  // Find one.
  await page.locator('#gamble-search').fill('vertex');
  await expect(rows).toHaveCount(1);
  await page.locator('#gamble-search').fill('');

  // Home shows the count; off again, the filter is as it was.
  await page.locator('.s-rail-btn[data-page="home"]').click();
  await expect(page.locator('.s-tile[data-page="gamble"], .s-tile', { hasText: 'Gamble' }).first()).toContainText('6 bases');
  await page.locator('.s-rail-btn[data-page="gamble"]').click();
  await page.locator('#gamble-filter .slider').click();
  await expect(page.locator('#gamble-state')).toContainText('at this price');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toBe(readFileSync(fixture, 'utf8').replace(/\r\n/g, '\n'));
});

test('advanced: the same page from the sidebar', async () => {
  const page = await launch('advanced');
  await expect(page.locator('#file-select')).toHaveValue(/My filter\.filter$/);
  await page.locator('#gamble-view').click();
  await expect(page.locator('.tiers-head h1')).toHaveText('Gamble');
  await expect(row(page, 'Heavy Belt')).toContainText('Headhunter');
  await page.locator('#gamble-filter .slider').click();
  await expect(page.locator('#gamble-state')).toContainText('in the filter');
  await expect(page.locator('#gamble-view .category-count')).not.toBeEmpty();
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(shots, 'gamble-advanced.png') });
});

test('screenshots', async () => {
  const page = await launch('simple');
  await openGamble(page);
  await page.screenshot({ path: join(shots, 'gamble-off.png') });
  await page.locator('#gamble-filter .slider').click();
  await expect(page.locator('#gamble-state')).toContainText('in the filter');
  await page.locator('#gamble-all').evaluate((el) => (el as HTMLElement).offsetParent && (el as HTMLElement).click());
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, 'gamble-on.png') });
  await page.setViewportSize({ width: 960, height: 800 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(shots, 'gamble-narrow.png') });
  await page.setViewportSize({ width: 1360, height: 980 });
  await page.locator('.s-rail-btn[data-page="home"]').click();
  await page.screenshot({ path: join(shots, 'gamble-home.png') });
});
