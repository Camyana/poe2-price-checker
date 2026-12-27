import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLOSEST_UNIQUE, startMockTradeServer, type MockTradeServer } from './mock-trade-server';

/*
 * A check that matches nothing shows the closest listings instead
 * (src/core/pricing/closest.ts): here a unique ring with four good rolls
 * that no listed copy beats in all four (a Vigilant View, 2026-12-19). The
 * check searches all four, then "match 3 of 4", and shows those with a note
 * saying so. Search from the overlay keeps "3", switching a filter puts
 * Match back to all of them, and an edited search that finds nothing says so
 * rather than loosening it again.
 */

const root = join(__dirname, '..');

/** A made-up unique ring, advanced copy (roll ranges in brackets). */
const RING = `Item Class: Rings
Rarity: Unique
${CLOSEST_UNIQUE}
Sapphire Ring
--------
Requires: Level 30
--------
Item Level: 79
--------
{ Implicit Modifier — Elemental, Cold, Resistance }
+25(20-30)% to Cold Resistance
--------
{ Unique Modifier — Life }
+68(40-70) to maximum Life
{ Unique Modifier — Elemental, Fire, Resistance }
+39(25-40)% to Fire Resistance
{ Unique Modifier — Elemental, Lightning, Resistance }
+29(20-30)% to Lightning Resistance
{ Unique Modifier — Attribute }
+12(8-12) to Strength
--------
A ring made up for tests.
`;

let server: MockTradeServer;
let app: ElectronApplication | undefined;

type Query = { query: { name?: string; stats?: { type: string; value?: { min?: number }; filters: { id: string }[] }[] } };
const ringSearches = () => (server.searches as Query[]).filter((q) => q.query.name === CLOSEST_UNIQUE);

test.beforeEach(async () => {
  server = await startMockTradeServer();
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: server.url,
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
    },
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
  const windowPromise = app!.waitForEvent('window');
  await app!.evaluate((_electron, t) => {
    void (globalThis as any).__poe2pc.checkText(t);
  }, text);
  const page = await windowPromise;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

async function snapshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', `${name}.png`) });
}

test('shows the closest listings when nothing beats every roll', async () => {
  const page = await priceCheck(RING);
  await expect(page.locator('.listing').first()).toBeVisible();
  await expect(page.locator('.listing')).toHaveCount(5);
  await expect(page.getByText('Nothing listed matches all 4 filters, so these are the closest: 3 of 4. Yours may be worth more.')).toBeVisible();
  // All four, then three of them.
  expect(ringSearches().map((q) => q.query.stats?.map((g) => `${g.type}${g.value?.min ?? ''}:${g.filters.length}`))).toEqual([['and:4'], ['count3:4']]);
  // The Match box shows what found them.
  await expect(page.locator('.match input')).toHaveValue('3');
  await expect(page.locator('.est-empty')).toHaveCount(0);
  await snapshot(page, 'closest-match');

  // Searching again keeps "3 of 4".
  await page.locator('button.search').click();
  await expect.poll(() => ringSearches().length).toBe(3);
  expect(ringSearches()[2]!.query.stats?.[0]).toMatchObject({ type: 'count', value: { min: 3 } });
  await expect(page.getByText('so these are the closest')).toHaveCount(0);

  // One stat more: all 5 of them, not "3 of 5", which would find more and cheaper copies.
  const cold = page.locator('.tt-line', { hasText: '+25% to Cold Resistance' });
  await cold.locator('.tt-text').click();
  await expect(page.locator('.match')).toHaveText('Match  of 5');
  await expect(page.locator('.match input')).toHaveValue('');
  await snapshot(page, 'match-all');
  // A number the player typed goes the same way.
  await page.locator('.match input').fill('2');
  await page.locator('.match input').blur();
  await expect(page.locator('.match input')).toHaveValue('2');
  await cold.locator('.tt-text').click();
  await expect(page.locator('.match')).toHaveText('Match  of 4');
  await expect(page.locator('.match input')).toHaveValue('');

  // An edited search that finds nothing says so, rather than loosening it again.
  await page.locator('button.search').click();
  await expect.poll(() => ringSearches().length).toBe(4);
  await expect(page.getByText('No listings matched. Try turning some filters off.')).toBeVisible();
  expect(ringSearches()[3]!.query.stats?.map((g) => `${g.type}:${g.filters.length}`)).toEqual(['and:4']);
  expect(ringSearches()).toHaveLength(4);
});
