import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja } from './mock-ninja';
import { appPage } from './app-page';

// "Update every x hours": a filter's price tiers follow the prices by themselves.
const root = join(__dirname, '..');
const fixture = join(root, 'test/fixtures/filters/currency-tiers.filter');
const shots = join(root, 'e2e/screenshots');
const HOUR = 60 * 60 * 1000;

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let app: ElectronApplication | undefined;
let filterDir: string;
let userData: string;

const file = (name = 'My filter.filter') => join(filterDir, name);
const saved = (name?: string) => readFileSync(file(name), 'utf8');
const original = readFileSync(fixture, 'utf8');

test.beforeEach(async () => {
  trade = await startMockTradeServer();
  ninja = await startNinja();
  filterDir = mkdtempSync(join(tmpdir(), 'poe2pc-filters-'));
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  copyFileSync(fixture, file());
});

test.afterEach(async () => {
  await app?.close();
  await trade.close();
  await ninja.close().catch(() => undefined);
});

async function start(): Promise<void> {
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_NINJA_BASE_URL: ninja.url,
      POE2PC_USER_DATA: userData,
      POE2PC_FILTER_DIR: filterDir,
      POE2PC_GAME_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-game-')),
      POE2PC_VOICES_DIR: '',
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
}

async function openPrices(): Promise<Page> {
  await app!.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app!, '/filter-designer/');
  await page.setViewportSize({ width: 1360, height: 860 });
  const wizard = page.locator('#s-wiz-close');
  await expect(page.locator('#s-wizard, .s-tile').first()).toBeVisible();
  if (await wizard.isVisible()) await wizard.click();
  await page.locator('.s-rail-btn[data-page="prices"]').click();
  await expect(page.locator('#s-price-count')).toBeVisible();
  return page;
}

const look = (later = 0) => app!.evaluate((_e, ms) => (globalThis as any).__poe2pc.lookAtPrices(Date.now() + ms), later);
const notes = (): Promise<string[]> => app!.evaluate(() => (globalThis as any).__poe2pc.priceNotes());
const toggle = (page: Page) => page.locator('#auto-update .slider').click();

test('switched on, the filter is re-tiered and saved at once, then again when due, with the designer closed', async () => {
  await start();
  const page = await openPrices();
  await expect(page.locator('#auto-update-on')).not.toBeChecked();
  await expect(page.locator('#auto-update-hours')).toHaveValue('6');
  const n = Number(await page.locator('#s-price-count').textContent());
  expect(n).toBeGreaterThan(3);
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, 'price-updates-off.png') });

  await toggle(page);
  await expect(page.locator('#auto-update-status')).toContainText(`${n} items changed tier. Next at`);
  await expect(page.locator('#s-price-update')).toHaveText('Done');
  await expect(page.locator('#status')).toContainText(`Prices updated: ${n} items changed tier. Reload in game to see it there.`);
  await expect(page.locator('#save')).toHaveText('Saved');
  const updated = saved();
  expect(updated).not.toBe(original);
  expect(readFileSync(`${file()}.bak`, 'utf8')).toBe(original);
  expect(await notes()).toEqual([`My filter.filter: ${n} items changed tier`]);
  await page.screenshot({ path: join(shots, 'price-updates-on.png') });

  // One undo step, which Save can keep.
  await page.keyboard.press('Control+z');
  await expect(page.locator('#s-price-count')).toHaveText(String(n));
  await page.keyboard.press('Control+y');
  await expect(page.locator('#save')).toHaveText('Saved');

  // A renamed filter keeps its updates.
  await page.locator('#auto-update-hours').fill('3');
  await page.locator('#auto-update-hours').press('Enter');
  await page.locator('.s-rail-btn[data-page="home"]').click();
  await page.locator('.s-rename[data-rename="hero"]').click();
  await page.locator('.s-rename-input').fill('Mine');
  await page.locator('.s-rename-input').press('Enter');
  await expect(page.locator('#s-filter-name')).toHaveText('Mine');
  await page.locator('.s-rail-btn[data-page="prices"]').click();
  await expect(page.locator('#auto-update-on')).toBeChecked();
  await expect(page.locator('#auto-update-hours')).toHaveValue('3');

  // Started again, without opening the designer: nothing until 3 hours are over.
  await app!.close();
  await start();
  writeFileSync(file('Mine.filter'), original);
  await look(2 * HOUR);
  expect(saved('Mine.filter')).toBe(original);
  await look(3 * HOUR + 1000);
  expect(saved('Mine.filter')).toBe(updated);
  expect(await notes()).toEqual([`Mine.filter: ${n} items changed tier`]);

  // The tiers match now: the file is left alone.
  await look(10 * HOUR);
  expect(await notes()).toHaveLength(1);
});

test('edits not saved yet stay, and get the new prices too', async () => {
  await start();
  const page = await openPrices();
  await page.locator('.s-rail-btn[data-page="items"]').click();
  await page.locator('#s-search').fill('Mirror of Kalandra');
  await page.locator('.s-result[data-item="Mirror of Kalandra"]').click();
  await page.locator('.s-look[data-look="hide"]').click();
  await page.locator('.s-rail-btn[data-page="prices"]').click();
  await expect(page.locator('#save')).toHaveText('Save');
  await toggle(page);
  await expect(page.locator('#status')).toContainText('Your other changes are not saved yet.');
  await expect(page.locator('#s-price-update')).toHaveText('Done');
  const without = saved();
  expect(without).not.toBe(original);
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  // Saving adds the override, and nothing else.
  expect(saved()).not.toBe(without);
  expect(saved().endsWith(without.slice(-2000))).toBe(true);
});

test('a tier picked by hand is locked, so the next update leaves it', async () => {
  await start();
  const page = await openPrices();
  await toggle(page);
  await expect(page.locator('#auto-update-status')).toContainText('Next at');
  await page.locator('#s-price-all').click();
  const row = page.locator('.cx-row[data-item="Divine Orb"]');
  const tier = await row.locator('.cx-tier').inputValue();
  const other = tier === 'c' ? 'b' : 'c';
  await row.locator('.cx-tier').selectOption(other);
  await expect(page.locator('#status')).toContainText('Locked, so price updates leave it there.');
  await expect(row.locator('.cx-keep')).toHaveClass(/on/);
  await expect(page.locator('#cx-auto #auto-update-on')).toBeChecked();
  await page.screenshot({ path: join(shots, 'price-updates-currency-tab.png') });
  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  const picked = saved();
  await look(7 * HOUR);
  expect(saved()).toBe(picked);
  // Unlocked, it goes back where its price says.
  await row.locator('.cx-keep').click();
  await look(14 * HOUR);
  await expect(row.locator('.cx-tier')).toHaveValue(tier);
  expect(saved()).not.toBe(picked);
});

test('without prices the filter is left alone and it says when it tries again', async () => {
  await ninja.close();
  await start();
  await app!.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app!, '/filter-designer/');
  await page.locator('#s-wiz-close').click();
  await page.locator('.s-rail-btn[data-page="prices"]').click();
  await toggle(page);
  await expect(page.locator('#auto-update-status')).toContainText('Trying again at', { timeout: 20_000 });
  await expect(page.locator('#auto-update-status')).toHaveClass(/warn/);
  expect(saved()).toBe(original);
  await page.screenshot({ path: join(shots, 'price-updates-offline.png') });
  // Off again: no more tries.
  await toggle(page);
  await expect(page.locator('#auto-update-status')).toContainText('while the app runs');
  await look(24 * HOUR);
  expect(saved()).toBe(original);
});
