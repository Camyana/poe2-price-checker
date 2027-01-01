import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';

/** The market listings beside the price check, opened by the overlay's Listings button. */

const root = join(__dirname, '..');
const item = (name: string) => readFileSync(join(root, 'test/fixtures/items', name), 'utf8');

let server: MockTradeServer;
let app: ElectronApplication;

test.beforeEach(async () => {
  server = await startMockTradeServer();
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, POE2PC_E2E: '1', POE2PC_TRADE_BASE_URL: server.url, POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')) },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

const check = (text: string) => app.evaluate((_electron, t) => void (globalThis as any).__poe2pc.checkText(t), text);

async function firstCheck(text: string): Promise<Page> {
  const opened = app.waitForEvent('window');
  await check(text);
  const page = await opened;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

async function openListings(overlay: Page): Promise<Page> {
  const opened = app.waitForEvent('window');
  await overlay.locator('#listings-button').click();
  const page = await opened;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

/** Whether a window is on screen, and where, by its page. */
const windowOf = (path: string) =>
  app.evaluate(({ BrowserWindow }, p) => {
    const w = BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().split('?')[0]!.endsWith(p));
    return w ? { visible: w.isVisible(), focusable: w.isFocusable(), ...w.getBounds() } : undefined;
  }, path);
const PANEL = '/renderer/listings/index.html';
const OVERLAY = '/renderer/index.html';

test('opens the search\'s listings beside the price check and fetches more on scroll', async () => {
  const overlay = await firstCheck(item('rare-bow-elemental.txt'));
  const button = overlay.locator('#listings-button');
  await expect(button).toBeEnabled();
  await expect(button).toHaveAttribute('aria-pressed', 'false');

  const panel = await openListings(overlay);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.locator('#league')).toHaveText('Mock League');
  // The ten the check fetched, whole items with art, price, fee and seller.
  await expect(panel.locator('.lp-card')).toHaveCount(10);
  await expect(panel.locator('.results-count')).toHaveText('10/140');
  const first = panel.locator('.lp-card').first();
  await expect(first.locator('.ic-name')).toHaveText('Dusk Mark');
  await expect(first.locator('.ic-art img')).toBeVisible();
  await expect(first.locator('.listing-price > .price')).toHaveText('1 ex');
  await expect(first.locator('.lp-fee')).toHaveText('1.5K gold');
  await expect(first.locator('.seller-name')).toHaveText('BowSeller0#0001');
  await expect(first.locator('.ic-line.matched').first()).toBeVisible();
  await panel.screenshot({ path: join(root, 'e2e/screenshots/listings-panel.png') });
  await overlay.screenshot({ path: join(root, 'e2e/screenshots/listings-button.png') });

  // Beside the overlay, not over it, and never taking the keyboard.
  const [p, o] = [(await windowOf(PANEL))!, (await windowOf(OVERLAY))!];
  expect(p.visible).toBe(true);
  expect(p.focusable).toBe(false);
  expect(p.y).toBe(o.y);

  // Scrolling to the end fetches the rest, ten at a time, and says when that's all the site gives.
  const list = panel.locator('#list');
  for (const count of [20, 23]) {
    await list.evaluate((e) => e.scrollTo(0, e.scrollHeight));
    await expect(panel.locator('.lp-card')).toHaveCount(count);
  }
  await expect(panel.locator('.results-count')).toHaveText('23/140');
  await expect(panel.locator('.lp-end')).toHaveText('The trade site only gives the cheapest 23 of 140.');
  await expect(panel.locator('.lp-card').last().locator('.listing-price > .price')).toHaveText('23 ex');
  expect(server.searches).toHaveLength(1);

  // Copy gives the item as the game would; open narrows the search to the seller.
  const last = panel.locator('.lp-card').last();
  await last.locator('.lp-tool').first().click();
  await expect(last.locator('.lp-tool').first()).toHaveClass(/done/);
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain('Recurve Bow');
  await last.locator('.lp-tool').nth(1).click();
  await expect.poll(() => app.evaluate(() => (globalThis as any).__poe2pc.tradeLinks().length)).toBe(1);
  const [link] = await app.evaluate(() => (globalThis as any).__poe2pc.tradeLinks() as string[]);
  const query = JSON.parse(new URL(link!).searchParams.get('q')!);
  expect(query.query.type).toBe('Double Limb Bow');
  expect(query.query.filters.trade_filters.filters.account).toEqual({ input: 'BowSeller22#0001' });

  // The button closes it again.
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  expect((await windowOf(PANEL))!.visible).toBe(false);
  expect((await windowOf(OVERLAY))!.visible).toBe(true);
});

test('follows the next check, and closes with the price check', async () => {
  const overlay = await firstCheck(item('rare-bow-elemental.txt'));
  const panel = await openListings(overlay);
  await expect(panel.locator('.lp-card')).toHaveCount(10);

  await check(item('rare-ring.txt'));
  await expect(panel.locator('.lp-card')).toHaveCount(5);
  await expect(panel.locator('.lp-card .ic-base').first()).toHaveText('Sapphire Ring');
  await expect(panel.locator('.lp-end')).toHaveText('The trade site only gives the cheapest 5 of 42.');

  // Currency is priced off the Currency Exchange: nothing to list.
  await check(item('currency.txt'));
  await expect(overlay.locator('#listings-button')).toBeDisabled();
  await expect.poll(async () => (await windowOf(PANEL))!.visible).toBe(false);

  await check(item('rare-ring.txt'));
  await overlay.locator('#listings-button').click();
  await expect.poll(async () => (await windowOf(PANEL))!.visible).toBe(true);
  await overlay.locator('#close').click();
  await expect.poll(async () => (await windowOf(PANEL))!.visible).toBe(false);
});

test('says why more listings did not come, and tries again', async () => {
  const overlay = await firstCheck(item('rare-bow-elemental.txt'));
  const panel = await openListings(overlay);
  await expect(panel.locator('.lp-card')).toHaveCount(10);
  server.failures.push({ path: '/api/trade2/fetch/', status: 502 });
  const list = panel.locator('#list');
  await list.evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await expect(panel.locator('.lp-end .warning')).toBeVisible();
  await panel.locator('.lp-end button').click();
  await expect(panel.locator('.lp-card')).toHaveCount(20);
});
