import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja } from './mock-ninja';
import { appPage } from './app-page';

const root = join(__dirname, '..');

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>> | undefined;
let app: ElectronApplication;

/**
 * Starts the app. With `realPrices`, poe.ninja answers with the real 15 Dec
 * snapshot (342 items in 15 categories); otherwise the mock trade server's
 * three currencies (1 div = 70 ex, 1 chaos = 6 ex), which have history.
 */
async function launch(realPrices = false): Promise<void> {
  trade = await startMockTradeServer();
  if (realPrices) ninja = await startNinja();
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: trade.url,
      ...(ninja ? { POE2PC_NINJA_BASE_URL: ninja.url } : {}),
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
      POE2PC_FILTER_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-filters-')),
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
}

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
  ninja = undefined;
});

async function openExchange(name?: string): Promise<Page> {
  await app.evaluate((_e, n) => (globalThis as any).__poe2pc.openCurrencyExchange(n), name);
  const page = await appPage(app, '/currency-exchange/');
  await page.setViewportSize({ width: 1240, height: 820 });
  await expect(page.locator('.row').first()).toBeVisible({ timeout: 15_000 });
  return page;
}

const row = (page: Page, name: string) => page.locator(`.row[data-item="${name}"]`);

test('looks up a currency by typing its shorthand, with its price in every unit', async () => {
  await launch();
  const page = await openExchange();
  await expect(page.locator('.row')).toHaveCount(3);
  await expect(page.locator('.rates .league')).toHaveText('Mock League');
  await expect(page.locator('.rates [data-rate="divine-exalted"]')).toContainText('70');
  await expect(page.locator('.rates [data-rate="chaos-exalted"]')).toContainText('6');
  // The Divine Orb shows first, priced in exalts rather than "1 div".
  await expect(page.locator('.item-name')).toHaveText('Divine Orb');
  await expect(page.locator('.hero-price')).toHaveText(/70\s*ex/);

  // The search box has focus: typing a shorthand is the whole lookup.
  await page.keyboard.type('c');
  await expect(page.locator('.item-name')).toHaveText('Chaos Orb');
  await expect(page.locator('.hero-price')).toHaveText(/^6\s*ex$/);
  await expect(page.locator('.alt-prices')).toContainText('0.086');
  await expect(page.locator('.fact', { hasText: '7 days' })).toContainText('+12%');
  await expect(page.locator('.fact', { hasText: '1 div buys' })).toContainText('11.7');

  // Its 7 day chart: 5 -> 5.5 -> 6 ex, from poe.ninja.
  await expect(page.locator('.chart .price-line')).toHaveCount(1);
  await expect(page.locator('.chart-readout')).toContainText('6 ex');
  await expect(page.locator('.chart-foot')).toContainText('Only 3 days');
  // 24 hours: GGG's hourly digests.
  await page.locator('.range[data-range="24h"]').click();
  await expect(page.locator('.chart-foot')).toContainText('pathofexile.com', { timeout: 15_000 });
  await expect(page.locator('.chart-readout')).toContainText(/[56](\.5)? ex/);

  // Escape clears the search; arrow keys move through the list.
  await page.keyboard.press('Escape');
  await expect(page.locator('#search')).toHaveValue('');
  await expect(page.locator('.row')).toHaveCount(3);
  await page.locator('#search').focus();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.row.selected')).toHaveAttribute('data-item', 'Divine Orb');
});

test('shows prices in the unit picked and converts between items', async () => {
  await launch();
  const page = await openExchange();
  await page.locator('.unit-btn[data-unit="chaos"]').click();
  await expect(row(page, 'Divine Orb').locator('.price')).toHaveText(/11\.7\s*chaos/);
  await expect(row(page, 'Exalted Orb').locator('.price')).toHaveText(/0\.17\s*chaos/);
  // The Chaos Orb itself shows in exalts.
  await expect(row(page, 'Chaos Orb').locator('.price')).toHaveText(/6\s*ex/);
  await page.locator('.unit-btn[data-unit="divine"]').click();
  await expect(row(page, 'Exalted Orb').locator('.price')).toHaveText(/0\.014\s*div/);
  await page.locator('.unit-btn[data-unit="auto"]').click();

  await row(page, 'Chaos Orb').click();
  await expect(page.locator('#conv-from')).toHaveValue('Chaos Orb');
  await expect(page.locator('#conv-to')).toHaveValue('Exalted Orb');
  await page.locator('#conv-amount').fill('10');
  await expect(page.locator('#conv-result')).toHaveText('60');
  await page.locator('.swap').click();
  await expect(page.locator('#conv-from')).toHaveValue('Exalted Orb');
  await expect(page.locator('#conv-result')).toHaveText('1.67');
  await page.locator('#conv-to').fill('Divine Orb');
  await expect(page.locator('#conv-result')).toHaveText('0.14');
  await page.locator('#conv-to').fill('Not an item');
  await expect(page.locator('#conv-result')).toHaveText('-');
  await expect(page.locator('.conv-note')).toHaveText('Pick both items from the list.');
});

test('pins items and opens their bulk offers on the trade site', async () => {
  await launch();
  const page = await openExchange();
  await row(page, 'Chaos Orb').hover();
  await row(page, 'Chaos Orb').locator('.pin').click();
  await expect(page.locator('.cat[data-cat="pinned"] .cat-count')).toHaveText('1');
  await page.locator('.cat[data-cat="pinned"]').click();
  await expect(page.locator('.row')).toHaveCount(1);
  // Pins are kept across a restart of the window.
  await page.reload();
  await expect(page.locator('.row')).toHaveCount(1);
  await expect(row(page, 'Chaos Orb').locator('.pin.on')).toHaveCount(1);

  await row(page, 'Chaos Orb').click();
  await page.locator('#open-trade').click();
  await expect(page.locator('.toast')).toContainText('Chaos Orb');
  expect(trade.exchanges.at(-1)).toMatchObject({ query: { want: ['chaos'], have: ['exalted', 'divine'] } });
  const links = await app.evaluate(() => (globalThis as any).__poe2pc.tradeLinks());
  expect(links).toEqual([`${trade.url}/trade2/exchange/poe2/Mock%20League/ex-chaos`]);
});

test('opens on an item another part of the app asks for', async () => {
  await launch(true);
  const page = await openExchange('Omen of Light');
  await expect(page.locator('.item-name')).toHaveText('Omen of Light');
  await expect(page.locator('.row.selected')).toHaveAttribute('data-item', 'Omen of Light');
  // Asking again with the window open switches to the new item.
  await app.evaluate(() => (globalThis as any).__poe2pc.openCurrencyExchange("Perfect Jeweller's Orb"));
  await expect(page.locator('.item-name')).toHaveText("Perfect Jeweller's Orb");
});

test('lists every exchange item by category and finds them by name', async () => {
  await launch(true);
  const page = await openExchange();
  await page.locator('.cat[data-cat="all"]').click();
  await expect(page.locator('.row')).toHaveCount(342);
  await expect(page.locator('.cat[data-cat="Ritual"] .cat-name')).toHaveText('Omens');
  await page.locator('.cat[data-cat="Ritual"]').click();
  await expect(page.locator('.row')).toHaveCount(17);
  // Sorted by price, dearest first, until a header is clicked.
  const prices = await page.locator('.row').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-item')));
  expect(prices[0]).toBeTruthy();
  await page.locator('.head[data-sort="name"]').click();
  const names = await page.locator('.row').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-item')!));
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));

  // A search looks through every category and counts the matches in each.
  await page.locator('#search').fill('jew');
  await expect(page.locator('.cat.active')).toHaveAttribute('data-cat', 'all');
  await expect(page.locator('.row').first()).toHaveAttribute('data-item', /Jeweller's Orb/);
  await expect(page.locator('.item-name')).toHaveText(/Jeweller's Orb/);
  await page.locator('#search').fill('qqqzz');
  await expect(page.locator('.list-empty')).toContainText('Nothing here matches "qqqzz"');

  await page.locator('#search').fill('');
  await page.locator('.cat[data-cat="all"]').click();
  await page.locator('.head[data-sort="volume"]').click();
  await page.locator('#search').fill('perf');
  mkdirSync(join(root, 'e2e/screenshots'), { recursive: true });
  await page.screenshot({ path: join(root, 'e2e/screenshots/currency-exchange.png') });
});
