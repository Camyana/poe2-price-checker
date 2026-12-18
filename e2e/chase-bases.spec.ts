import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { appPage } from './app-page';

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
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app, '/filter-designer/');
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

/**
 * Picks bases far down a scrolled page and checks nothing jumps: the chip
 * that was clicked stays under the pointer and the base list keeps its scroll.
 */
async function picksStayPut(page: Page, where: string): Promise<void> {
  const card = page.locator(`${where} .ch`);
  let scroller = where;
  await card.locator('.ch-group').selectOption('Body Armours|ev');
  // A few picks first, so rows sit above the list.
  const first = ['Strider Vest', 'Hardleather Coat', 'Exquisite Vest', 'Smuggler Coat', 'Corsair Coat', 'Wyrmscale Coat', 'Adorned Coat', 'Belted Coat'];
  for (const name of first) await card.locator(`.ch-base[data-chase-base="${name}"]`).click();
  await expect(card.locator('.ch-row')).toHaveCount(first.length);
  // The box that scrolls the page (it differs between modes): tag it for the checks below.
  const found = await card.evaluate((el) => {
    document.querySelectorAll('[data-test-scroller]').forEach((x) => x.removeAttribute('data-test-scroller'));
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) {
        p.setAttribute('data-test-scroller', '');
        return `${p.tagName}#${p.id}.${p.className}`;
      }
    }
    return '';
  });
  expect(found, 'something on the page scrolls').not.toBe('');
  scroller = '[data-test-scroller]';
  await page.locator(scroller).evaluate((el) => (el.scrollTop = el.scrollHeight));
  await card.locator('.ch-results').evaluate((el) => (el.scrollTop = el.scrollHeight));
  const outerBefore = await page.locator(scroller).evaluate((el) => el.scrollTop);
  expect(outerBefore).toBeGreaterThan(0);
  // The list scrolls on its own when it is taller than its box (not on wide pages).
  const listBefore = await card.locator('.ch-results').evaluate((el) => el.scrollTop);

  const chip = card.locator('.ch-base').last();
  const name = (await chip.getAttribute('data-chase-base'))!;
  const before = (await chip.boundingBox())!;
  await chip.click();
  await expect(card.locator(`.ch-row[data-chase="${name}"]`)).toHaveCount(1);
  const after = (await card.locator(`.ch-base[data-chase-base="${name}"]`).boundingBox())!;
  expect(Math.abs(after.y - before.y)).toBeLessThan(3);
  expect(await card.locator('.ch-results').evaluate((el) => el.scrollTop)).toBe(listBefore);

  // A rarity switch on a row keeps that row in place too.
  const rarity = card.locator('.ch-row[data-chase="Strider Vest"] [data-chase-rarity="Normal"]');
  await rarity.scrollIntoViewIfNeeded();
  const r1 = (await rarity.boundingBox())!;
  await rarity.click();
  await expect(card.locator('.ch-row[data-chase="Strider Vest"] [data-chase-rarity="Normal"]')).not.toHaveClass(/active/);
  const r2 = (await card.locator('.ch-row[data-chase="Strider Vest"] [data-chase-rarity="Normal"]').boundingBox())!;
  expect(Math.abs(r2.y - r1.y)).toBeLessThan(3);
}

test('picking a base keeps the page where it is (advanced, simple, setup)', async () => {
  test.skip(!!process.env.POE2PC_CHASE_FIXTURE, 'Assertions target the bundled fixture.');
  let page = await launch('advanced');
  await page.setViewportSize({ width: 1360, height: 780 });
  await page.locator('#chase-view').click();
  await picksStayPut(page, '#tiers');
  await app.close();
  await server.close();

  page = await launch('simple');
  await page.setViewportSize({ width: 1360, height: 780 });
  // Setup wizard: Filter, Class, then Chase.
  await expect(page.locator('#s-wizard')).toBeVisible();
  await page.locator('#s-wiz-next').click();
  await page.locator('#s-wiz-next').click();
  await expect(page.locator('#s-wizard .ch')).toBeVisible();
  await picksStayPut(page, '#s-wizard .s-wizard-body');
  await page.locator('#s-wiz-close').click();
  await expect(page.locator('#s-wizard')).toHaveCount(0);

  await page.locator('.s-rail-btn[data-page="chase"]').click();
  await expect(page.locator('.s-page .ch-row')).toHaveCount(9);
  for (let i = 0; i < 9; i++) await page.locator('.s-page .ch-row .ch-remove').first().click();
  await expect(page.locator('.s-page .ch-row')).toHaveCount(0);
  await picksStayPut(page, '.s-page');
});

test('chase whole groups: all rings and all amulets at item level 81+', async () => {
  const page = await launch(process.env.POE2PC_CHASE_FIXTURE ? 'simple' : 'advanced');
  if (process.env.POE2PC_CHASE_FIXTURE) {
    await expect(page.locator('#s-wizard')).toBeVisible();
    await page.locator('#s-wiz-close').click();
    await page.locator('.s-rail-btn[data-page="chase"]').click();
  } else {
    await page.locator('#chase-view').click();
  }
  const card = page.locator('.ch');
  // Browse Rings: the "All Rings" button sits next to the list.
  await card.locator('.ch-group').selectOption('Rings');
  await card.locator('.ch-group-slot [data-chase-group="Rings"]').click();
  const rings = card.locator('.ch-row[data-chase="All Rings"]');
  await expect(rings).toBeVisible();
  await expect(rings.locator('.ch-meta')).toHaveText(/^\d+ bases$/);
  await expect(card.locator('.ch-group-slot [data-chase-group="Rings"]')).toHaveClass(/active/);
  await rings.locator('.ch-ilvl').selectOption('81');

  // Search finds groups too; Enter takes the group when no base matches.
  await card.locator('.ch-search').fill('amulets');
  await expect(card.locator('.ch-results .ch-group-chip').first()).toHaveAttribute('data-chase-group', 'Amulets');
  await card.locator('.ch-search').press('Enter');
  await card.locator('.ch-row[data-chase="All Amulets"] .ch-ilvl').selectOption('81');
  await expect(card.locator('.ch-row')).toHaveCount(2);
  await page.screenshot({ path: `test-results/chase-groups${process.env.POE2PC_CHASE_FIXTURE ? '-real' : ''}.png` });

  await page.keyboard.press('Control+s');
  if (process.env.POE2PC_CHASE_FIXTURE) await expect(page.locator('#save')).toHaveText('Saved');
  else await expect(page.locator('#dirty')).toHaveText('Saved');
  const text = saved();
  expect(firstRule(text)).toBe('Show # $type->chase $tier->allrings All Rings');
  expect(text).toContain('All Rings\n\tClass == "Rings"\n\tRarity Normal Magic Rare\n\tItemLevel >= 81\n');
  expect(text).toContain('All Amulets\n\tClass == "Amulets"\n\tRarity Normal Magic Rare\n\tItemLevel >= 81\n');

  // Clicking the group again stops chasing it.
  await card.locator('.ch-group').selectOption('Rings');
  await card.locator('.ch-group-slot [data-chase-group="Rings"]').click();
  await expect(card.locator('.ch-row[data-chase="All Rings"]')).toHaveCount(0);
});
