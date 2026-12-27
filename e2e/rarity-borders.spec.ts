import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja } from './mock-ninja';
import { appPage } from './app-page';

// Rarity borders: white, blue or yellow by the rarity a drop has, ticked per chase base and per tier of unidentified gear.
// Also the Tiered gear card's switches, which hide a tier or just its magic or rare gear.
const root = join(__dirname, '..');
/** Set POE2PC_BORDER_FIXTURE to a real NeverSink filter to screenshot the page with it. */
const realFilter = process.env.POE2PC_BORDER_FIXTURE;
const fixture = realFilter ?? join(root, 'test/fixtures/filters/themes.filter');
const shots = join(root, 'e2e/screenshots');

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let app: ElectronApplication;
let filterDir: string;

async function launch(mode: 'simple' | 'advanced', source = fixture): Promise<Page> {
  trade = await startMockTradeServer();
  ninja = await startNinja();
  filterDir = mkdtempSync(join(tmpdir(), 'poe2pc-filters-'));
  copyFileSync(source, join(filterDir, 'My filter.filter'));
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
      POE2PC_DESIGNER_MODE: mode,
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app, '/filter-designer/');
  await page.setViewportSize({ width: 1360, height: 900 });
  if (mode === 'simple') await page.locator('#s-wiz-close').click();
  return page;
}

const close = async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
};
test.afterEach(close);

const saved = () => readFileSync(join(filterDir, 'My filter.filter'), 'utf8');
const save = async (page: Page) => {
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
};
const chaseRow = (page: Page, name = 'Warmonger Bow') => page.locator(`.ch-row[data-chase="${name}"]`);
const tierRow = (page: Page, tier: number) => page.locator(`[data-gear-tier="${tier}"]`);
const BLUE = 'rgb(136, 136, 255)';
const YELLOW = 'rgb(255, 255, 119)';

test('chase page: tick a base and a gear tier, save, reopen, untick', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  let page = await launch('simple');
  await page.locator('.s-rail-btn[data-page="chase"]').click();
  // The filter chases Warmonger Bows of any rarity; keep the magic ones.
  await chaseRow(page).locator('[data-chase-rarity="Normal"]').click();
  await chaseRow(page).locator('[data-chase-rarity="Rare"]').click();

  await save(page);
  const plain = saved();

  // Off to begin with. Under the rarities.
  const box = chaseRow(page).locator('.rarity-border');
  await expect(box).not.toBeChecked();
  const chips = (await chaseRow(page).locator('.ch-rarities').boundingBox())!;
  const check = (await chaseRow(page).locator('.rarity-check').boundingBox())!;
  expect(check.y).toBeGreaterThanOrEqual(chips.y + chips.height);
  await box.check();
  await expect(box).toBeChecked();
  await expect(chaseRow(page).locator('.item-label')).toHaveCSS('border-top-color', BLUE);

  // A tier colours both of its rarities.
  await expect(tierRow(page, 2).locator('.item-label')).toHaveCount(2);
  await tierRow(page, 2).locator('.rarity-border').check();
  await expect(tierRow(page, 2).locator('.item-label').nth(0)).toHaveCSS('border-top-color', BLUE);
  await expect(tierRow(page, 2).locator('.item-label').nth(1)).toHaveCSS('border-top-color', YELLOW);
  await save(page);
  expect(saved()).toMatch(/Show # \[BORDER\] Magic \$type->chase[^\n]*\n(\t[^\n]*\n)*?\tSetBorderColor 136 136 255 255/);
  expect(saved()).toMatch(/Show # \[BORDER\] Rare [^\n]*\$type->ut->rare[^\n]*\n(\t[^\n]*\n)*?\tSetBorderColor 255 255 119 255/);
  expect(saved()).not.toMatch(/\[BORDER\] Rare \$type->chase/);

  // Reopened, the ticks are there; unticked, the file is what it was.
  const kept = join(mkdtempSync(join(tmpdir(), 'poe2pc-kept-')), 'kept.filter');
  copyFileSync(join(filterDir, 'My filter.filter'), kept);
  await close();
  page = await launch('simple', kept);
  await page.locator('.s-rail-btn[data-page="chase"]').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  await expect(chaseRow(page).locator('.rarity-border')).toBeChecked();
  await tierRow(page, 2).locator('.rarity-border').uncheck();
  await chaseRow(page).locator('.rarity-border').uncheck();
  await save(page);
  expect(saved()).toBe(plain);
});

test('advanced: the same boxes, and one in a rule\'s own panel', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch('advanced');
  await page.locator('#chase-view').click();
  await tierRow(page, 2).locator('.rarity-border').check();
  await expect(tierRow(page, 2).locator('.item-label').nth(1)).toHaveCSS('border-top-color', YELLOW);
  // Opened from an item, the tier's rare rule is ticked; unticked there, the tier is half on.
  await page.locator('#search').fill('Obliterator Bow');
  await page.locator('.result', { hasText: 'Obliterator Bow' }).first().click();
  await page.locator('#item-general').check();
  await page.locator('#item-rules .item-rule', { hasText: 'Rare gear by mod tier' }).first().click();
  const own = page.locator('#inspector .rarity-border');
  await expect(own).toBeChecked();
  await own.uncheck();
  await page.locator('#chase-view').click();
  await expect(tierRow(page, 2).locator('.rarity-border')).toHaveJSProperty('indeterminate', true);
});

test('tiered gear: switch a tier off, then only its magic gear, and on again', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch('simple');
  await page.locator('.s-rail-btn[data-page="chase"]').click();
  // Something to save, for the text to come back to.
  await tierRow(page, 2).locator('.rarity-border').check();
  await save(page);
  const plain = saved();
  const row = tierRow(page, 2);
  const chip = (rarity: string) => row.locator(`[data-gear-rarity="${rarity}"]`);

  await expect(row.locator('.gt-on')).toBeChecked();
  await row.locator('.gt-power').click();
  await expect(row.locator('.gt-on')).not.toBeChecked();
  await expect(row.locator('.item-label.hidden-item')).toHaveCount(2);
  await expect(chip('Magic')).toHaveAttribute('aria-pressed', 'false');
  await save(page);
  expect(saved()).toMatch(/Hide # \$type->gear-tier-off \$tier->tier2 [^\n]*\n\tUnidentifiedItemTier >= 2\r?\n\tRarity Magic Rare\r?\n/);
  // Above the tier's own rules and their border copies.
  expect(saved().indexOf('gear-tier-off')).toBeLessThan(saved().indexOf('$type->ut->'));

  // The rare gear back: the tier is on, its magic gear stays hidden.
  await chip('Rare').click();
  await expect(row.locator('.gt-on')).toBeChecked();
  await expect(row.locator('.item-label.hidden-item')).toHaveText(/^Magic /);
  await save(page);
  expect(saved()).toMatch(/gear-tier-off [^\n]*\n[^\n]*\n\tRarity Magic\r?\n/);

  await chip('Magic').click();
  await expect(row.locator('.item-label.hidden-item')).toHaveCount(0);
  await save(page);
  expect(saved()).toBe(plain);
});

test('rarity borders with a real filter: screenshots', async () => {
  test.skip(!realFilter, 'Set POE2PC_BORDER_FIXTURE to a .filter file.');
  mkdirSync(shots, { recursive: true });
  for (const mode of ['simple', 'advanced'] as const) {
    const page = await launch(mode);
    await page.locator(mode === 'simple' ? '.s-rail-btn[data-page="chase"]' : '#chase-view').click();
    for (const row of [chaseRow(page).first(), tierRow(page, 5)]) {
      await row.locator('.rarity-border').check();
      await expect(row.locator('.rarity-border')).toBeChecked();
    }
    await tierRow(page, 2).locator('.gt-power').click();
    await tierRow(page, 3).locator('[data-gear-rarity="Magic"]').click();
    await tierRow(page, 2).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(shots, `rarity-borders-${mode}.png`), fullPage: true });
    await close();
  }
});
