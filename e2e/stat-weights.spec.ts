import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, WEIGHED_UNIQUE, type MockTradeServer } from './mock-trade-server';

/*
 * Weighing a unique's rolls: Weigh stats prices any copy, then each rolled
 * line alone at the item's roll or better, and badges each line with how
 * many times any copy's price its copies ask. "Search with the N that
 * matter" then searches with just those lines on.
 */

const root = join(__dirname, '..');

/** A made-up unique ring, advanced copy (roll ranges in brackets). The mock prices its copies by stat. */
const RING = `Item Class: Rings
Rarity: Unique
${WEIGHED_UNIQUE}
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
+62(40-70) to maximum Life
{ Unique Modifier — Elemental, Fire, Resistance }
+38(25-40)% to Fire Resistance
{ Unique Modifier — Elemental, Lightning, Resistance }
+28(20-30)% to Lightning Resistance
{ Unique Modifier — Attribute }
+11(8-12) to Strength
--------
A ring made up for tests.
`;

const LIFE = 'explicit.stat_3299347043';
const FIRE = 'explicit.stat_3372524247';
const LIGHTNING = 'explicit.stat_1671376347';

let server: MockTradeServer;
let app: ElectronApplication | undefined;

type Query = { query: { name?: string; stats?: { type: string; filters: { id: string; value?: { min?: number } }[] }[] } };
const ringSearches = () => (server.searches as Query[]).filter((q) => q.query.name === WEIGHED_UNIQUE);
const filtersOf = (q: Query) => (q.query.stats ?? []).flatMap((g) => g.filters);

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

const line = (page: Page, text: string) => page.locator('.tt-line', { hasText: text });

test("weighs a unique's rolls and searches with the ones that matter", async () => {
  test.setTimeout(60_000);
  const page = await priceCheck(RING);
  const row = page.locator('.weigh-row');
  await expect(row.locator('.button.weigh')).toHaveText(/Weigh stats/);
  await expect(page.locator('.listing').first()).toBeVisible();
  // Nothing is weighed yet: the lines have no badges.
  await expect(page.locator('.tt-weight.on')).toHaveCount(0);
  const before = ringSearches().length;
  await snapshot(page, 'stat-weights-before');

  await row.locator('.button.weigh').click();
  await expect(row.locator('.button.use')).toBeVisible({ timeout: 40_000 });

  // Any copy (no stats), then life, fire and lightning alone. Strength isn't
  // searched: every copy listed has +11, the same as this one.
  const weighing = ringSearches().slice(before);
  expect(weighing.map((q) => filtersOf(q).map((f) => f.id))).toEqual([[], [LIFE], [FIRE], [LIGHTNING]]);
  // Each line at the item's roll, the usual margin under it.
  expect(filtersOf(weighing[1]!)[0]!.value?.min).toBeLessThanOrEqual(62);
  expect(filtersOf(weighing[1]!)[0]!.value?.min).toBeGreaterThan(50);

  // Any copy: the middle of the 3 cheapest (4, 5, 6 ex).
  await expect(row.locator('.weigh-base')).toContainText('5');
  await expect(row.locator('.weigh-base')).toContainText('42 listed');
  await expect(line(page, 'to maximum Life').locator('.tt-weight')).toHaveText('×3.0');
  await expect(line(page, 'to maximum Life').locator('.tt-weight')).toHaveClass(/w-drives/);
  await expect(line(page, 'to Fire Resistance').locator('.tt-weight')).toHaveText('×1.2');
  await expect(line(page, 'to Fire Resistance').locator('.tt-weight')).toHaveClass(/w-some/);
  await expect(line(page, 'to Lightning Resistance').locator('.tt-weight')).toHaveText('none listed');
  await expect(line(page, 'to Strength').locator('.tt-weight')).toHaveText('×1');
  await expect(line(page, 'to Strength').locator('.tt-weight')).toHaveClass(/w-none/);
  // The implicit isn't the unique's own roll.
  await expect(line(page, 'to Cold Resistance').locator('.tt-weight.on')).toHaveCount(0);
  await expect(line(page, 'to maximum Life').locator('.tt-weight')).toHaveAttribute('title', /×3\.0 any copy's price\. This roll drives the price\./);
  await snapshot(page, 'stat-weights-done');

  // Search with the two that raise the price: life and fire, nothing else.
  await expect(row.locator('.button.use')).toHaveText('Search with the 2 that matter');
  const weighed = ringSearches().length;
  await row.locator('.button.use').click();
  await expect.poll(() => ringSearches().length).toBe(weighed + 1);
  expect(filtersOf(ringSearches().at(-1)!).map((f) => f.id).sort()).toEqual([FIRE, LIFE].sort());
  await expect(page.locator('.listing').first()).toBeVisible();
  // The same copy: its badges stay after the search.
  await expect(line(page, 'to maximum Life').locator('.tt-weight')).toHaveText('×3.0');
  await expect(line(page, 'to maximum Life')).toHaveClass(/\bon\b/);
  await expect(line(page, 'to Lightning Resistance')).not.toHaveClass(/\bon\b/);
  await snapshot(page, 'stat-weights-searched');
});

test('a rare has no Weigh stats button', async () => {
  const page = await priceCheck(RING.replace('Rarity: Unique', 'Rarity: Rare'));
  await expect(page.locator('.listing').first()).toBeVisible();
  await expect(page.locator('.weigh-row')).toHaveCount(0);
});
