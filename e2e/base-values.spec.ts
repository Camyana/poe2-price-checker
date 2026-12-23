import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { appPage } from './app-page';

// The Valuable bases page, with the prices of WHITE_BASES in mock-trade-server.ts.
const root = join(__dirname, '..');

let trade: MockTradeServer;
let app: ElectronApplication;
let userData: string;

async function launch(): Promise<Page> {
  const filterDir = mkdtempSync(join(tmpdir(), 'poe2pc-filters-'));
  const filter = join(filterDir, 'My filter.filter');
  copyFileSync(join(root, 'test/fixtures/filters/valuable-bases.filter'), filter);
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_USER_DATA: userData,
      POE2PC_FILTER_DIR: filterDir,
      POE2PC_ITEM_FILTER: filter,
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  await app.evaluate(() => (globalThis as any).__poe2pc.openBaseValues());
  const page = await appPage(app, '/base-values/');
  await page.setViewportSize({ width: 1180, height: 760 });
  return page;
}

test.beforeEach(async () => {
  trade = await startMockTradeServer();
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
});
test.afterEach(async () => {
  await app?.close();
  await trade?.close();
});

const plates = (page: Page) => page.locator('#list .plate');
const row = (page: Page, key: string) => page.locator(`.row[data-key="${key}"]`);

test('lists the bases worth 1 div or more, dearest first, from the filter in the game', async () => {
  const page = await launch();
  await expect(page.locator('#progress')).toBeHidden({ timeout: 30_000 });
  await expect(plates(page)).toHaveText([
    'Exceptional Ancestral Tiara',
    'Exceptional Sandsworn Sandals',
    'Exceptional Vile Robe',
    'Exceptional Sirenscale Gloves',
    'Exceptional Vile Robe',
    'Ancestral Tiara',
    // One seller asking 90 div isn't a price, so it doesn't lead the list.
    'Exceptional Sirenscale Gloves',
  ]);
  await expect(page.locator('.split')).toContainText('Fewer than 3 sellers');

  const robe = page.locator('.row', { hasText: '3 sockets' });
  await expect(robe.locator('.what')).toHaveText('Body Armours, 3 sockets');
  await expect(robe.locator('.top')).toContainText('23 div');
  await expect(robe.locator('.top')).toContainText('item level 82+');
  await expect(robe.locator('.lower')).toContainText('6 div');
  await expect(robe.locator('.lower')).toContainText('any item level');
  // In the filter's own colours.
  await expect(robe.locator('.plate')).toHaveCSS('background-color', 'rgb(70, 0, 20)');
  await expect(page.locator('#source')).toContainText('My filter');
  // The filter doesn't name this one.
  await expect(page.locator('.unlisted')).toHaveText(['Not on your filter’s list']);
  await expect(page.locator('.row', { has: page.locator('.unlisted') }).locator('.plate')).toHaveText('Exceptional Sandsworn Sandals');
  await page.screenshot({ path: 'test-results/base-values.png' });

  // By kind, by price and by name.
  await page.locator('#kinds [data-id="plain"]').click();
  await expect(plates(page)).toHaveText(['Ancestral Tiara']);
  await page.locator('#mins [data-id="0"]').click();
  await expect(plates(page)).toHaveText(['Ancestral Tiara', 'Vile Robe', 'Golden Charm']);
  await page.locator('#kinds [data-id="all"]').click();
  await page.locator('#mins [data-id="10"]').click();
  await page.locator('#search').fill('body');
  await expect(plates(page)).toHaveText(['Exceptional Vile Robe']);

  // The searches only ask for white, uncorrupted ones.
  const robes = trade.searches.map((s: any) => s.query).filter((q: any) => q.type === 'Vile Robe');
  expect(robes[0].filters.equipment_filters.filters.total_augment_sockets).toEqual({ min: 3 });
  for (const q of robes) {
    expect(q.filters.type_filters.filters.rarity).toEqual({ option: 'normal' });
    expect(q.filters.misc_filters.filters.corrupted).toEqual({ option: 'false' });
  }

  // Trade opens that search in the browser without asking the trade site for it first.
  const before = trade.searches.length;
  await page.locator('.row .btn').first().click();
  await expect.poll(() => app.evaluate(() => (globalThis as any).__poe2pc.tradeLinks().at(-1))).toContain('?q=');
  const link: string = await app.evaluate(() => (globalThis as any).__poe2pc.tradeLinks().at(-1));
  expect(decodeURIComponent(link)).toContain('"type":"Vile Robe"');
  expect(trade.searches.length).toBe(before);
});

test('keeps the prices for next time', async () => {
  let page = await launch();
  await expect(page.locator('#progress')).toBeHidden({ timeout: 30_000 });
  await expect(plates(page).first()).toBeVisible();
  const file = JSON.parse(readFileSync(join(userData, 'valuable-bases.json'), 'utf8'));
  expect(Object.keys(file.leagues)).toEqual(['Mock League']);
  await app.close();

  const before = trade.searches.length;
  page = await launch();
  await expect(plates(page).first()).toHaveText('Exceptional Ancestral Tiara');
  await expect(page.locator('#progress')).toBeHidden();
  expect(trade.searches.length).toBe(before);
});

test('takes a break when the trade site refuses a search', async () => {
  trade.failures.push({ path: '/api/trade2/fetch', status: 429, headers: { 'Retry-After': '600' } });
  const page = await launch();
  await expect(page.locator('#notice')).toContainText('The trade site asked for a break, so pricing carries on at');
  await expect(page.locator('#progress')).toBeHidden();
  await expect(page.locator('#update')).toBeDisabled();
  expect(trade.searches).toHaveLength(1);
  // Coming back to the page doesn't start it again.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(300);
  expect(trade.searches).toHaveLength(1);
  await expect(page.locator('.empty')).toHaveText('No prices yet.');
});
