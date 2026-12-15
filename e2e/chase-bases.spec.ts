import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';

// "Chase bases": pick gear bases to stand out, on the Build page and on Simple mode's Class page.
const root = join(__dirname, '..');
/** Set POE2PC_CHASE_FIXTURE to a real NeverSink filter to screenshot the section with it. */
const fixture = process.env.POE2PC_CHASE_FIXTURE ?? join(root, 'test/fixtures/filters/build-strictness.filter');

let server: MockTradeServer;
let app: ElectronApplication;
let filterDir: string;

async function launch(mode: 'simple' | 'advanced'): Promise<Page> {
  server = await startMockTradeServer();
  filterDir = mkdtempSync(join(tmpdir(), 'poe2pc-filters-'));
  copyFileSync(fixture, join(filterDir, 'My filter.filter'));
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: server.url,
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
      POE2PC_FILTER_DIR: filterDir,
      POE2PC_DESIGNER_MODE: mode,
      POE2PC_GAME_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-game-')),
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  const windowPromise = app.waitForEvent('window');
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await windowPromise;
  await page.setViewportSize({ width: 1360, height: 980 });
  return page;
}

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

const saved = () => readFileSync(join(filterDir, 'My filter.filter'), 'utf8').replace(/\r\n/g, '\n');
const firstRule = (text: string) => text.split(/\r?\n/).find((l) => /^#?(Show|Hide|Minimal)\b/.test(l));

test('advanced: chase a Warmonger Bow, rare only, item level 82, then stop', async () => {
  test.skip(!!process.env.POE2PC_CHASE_FIXTURE, 'Assertions target the bundled fixture.');
  const page = await launch('advanced');
  await expect(page.locator('#file-select')).toHaveValue(/My filter\.filter$/);
  // Its own entry in the sidebar, no longer on the Build page.
  await page.locator('#build-view').click();
  await expect(page.locator('.bx-card').first()).toBeVisible();
  await expect(page.locator('.ch')).toHaveCount(0);
  await page.locator('#chase-view').click();
  await expect(page.locator('.tiers-head h1')).toHaveText('Chase bases');
  const card = page.locator('.ch');
  await expect(card.locator('.ch-empty').first()).toBeVisible();

  // Search, Enter picks the best match.
  await card.locator('.ch-search').fill('warmonger');
  await expect(card.locator('.ch-base').first()).toHaveAttribute('data-chase-base', 'Warmonger Bow');
  await card.locator('.ch-search').press('Enter');
  const row = page.locator('.ch-row[data-chase="Warmonger Bow"]');
  await expect(row).toBeVisible();
  await expect(row.locator('.ch-meta')).toHaveText('Bows · 77');
  await expect(page.locator('.ch-search')).toBeFocused();

  await row.locator('[data-chase-rarity="Normal"]').click();
  await page.locator('.ch-row[data-chase="Warmonger Bow"] [data-chase-rarity="Magic"]').click();
  await page.locator('.ch-row[data-chase="Warmonger Bow"] .ch-ilvl').selectOption('82');
  await expect(page.locator('.ch-row[data-chase="Warmonger Bow"] [data-chase-rarity="Rare"]')).toHaveClass(/active/);
  await expect(page.locator('.ch-row[data-chase="Warmonger Bow"] [data-chase-rarity="Normal"]')).not.toHaveClass(/active/);

  // Browse: a whole kind of base, highest level first; a chased one shows as picked.
  await page.locator('.ch-group').selectOption('Bows');
  await expect(page.locator('.ch-base[data-chase-base="Warmonger Bow"]')).toHaveClass(/active/);
  await page.locator('.ch-base[data-chase-base="Gemini Bow"]').click();
  await expect(page.locator('.ch-row')).toHaveCount(2);
  await expect(page.locator('#chase-view .category-count')).toHaveText('2');

  // One look for all of them.
  await page.locator('.ch-look[data-chase-look="b"]').click();
  await expect(page.locator('.ch-look[data-chase-look="b"]')).toHaveClass(/active/);
  await page.screenshot({ path: 'test-results/chase-build.png' });

  await page.keyboard.press('Control+s');
  await expect(page.locator('#dirty')).toHaveText('Saved');
  let text = saved();
  expect(firstRule(text)).toBe('Show # $type->chase $tier->warmongerbow Warmonger Bow');
  expect(text).toContain('BaseType == "Warmonger Bow"\n\tRarity Rare\n\tItemLevel >= 82\n');
  expect(text).toContain('BaseType == "Gemini Bow"\n\tRarity Normal Magic Rare\n');

  // Undo takes back the last pick; × removes the rest, leaving the filter as it was.
  await page.locator('.ch-row[data-chase="Gemini Bow"] .ch-remove').click();
  await page.locator('.ch-row[data-chase="Warmonger Bow"] .ch-remove').click();
  await expect(page.locator('.ch-row')).toHaveCount(0);
  await page.keyboard.press('Control+s');
  await expect(page.locator('#dirty')).toHaveText('Saved');
  text = saved();
  expect(text).toBe(readFileSync(fixture, 'utf8').replace(/\r\n/g, '\n'));
});

test('simple mode: chase bases on their own page', async () => {
  const page = await launch('simple');
  // The setup wizard opens by itself the first time.
  await expect(page.locator('#s-wizard')).toBeVisible();
  await page.locator('#s-wiz-close').click();
  await expect(page.locator('#s-wizard')).toHaveCount(0);
  await page.locator('.s-rail-btn[data-page="chase"]').click();
  await expect(page.locator('.s-head h1')).toHaveText('Chase bases');
  const card = page.locator('.ch');
  await expect(card).toBeVisible();
  await card.locator('.ch-search').fill('warmonger');
  await card.locator('.ch-search').press('Enter');
  await expect(page.locator('.ch-row[data-chase="Warmonger Bow"]')).toBeVisible();
  await page.locator('.ch-row[data-chase="Warmonger Bow"] [data-chase-rarity="Normal"]').click();
  await page.locator('.ch-row[data-chase="Warmonger Bow"] .ch-ilvl').selectOption('82');
  await page.locator('.ch-row').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/chase-simple${process.env.POE2PC_CHASE_FIXTURE ? '-real' : ''}.png` });
  await page.keyboard.press('Control+s');
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(firstRule(saved())).toBe('Show # $type->chase $tier->warmongerbow Warmonger Bow');
  expect(saved()).toContain('BaseType == "Warmonger Bow"\n\tRarity Magic Rare\n\tItemLevel >= 82\n');
  // Home counts it; the Class page no longer has it.
  await page.locator('.s-rail-btn[data-page="home"]').click();
  await expect(page.locator('.s-tile[data-page="chase"] .s-tile-value')).toHaveText('1 base');
  await page.locator('.s-rail-btn[data-page="class"]').click();
  await expect(page.locator('.s-class').first()).toBeVisible();
  await expect(page.locator('.ch')).toHaveCount(0);
});
