import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja } from './mock-ninja';
import { appPage } from './app-page';

const root = join(__dirname, '..');
/** Set POE2PC_DESIGNER_FIXTURE to a real filter to screenshot the Currency tab with it. */
const realFilter = process.env.POE2PC_DESIGNER_FIXTURE;
const fixture = realFilter ?? join(root, 'test/fixtures/filters/currency-tiers.filter');

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let app: ElectronApplication;
let filterDir: string;

test.beforeEach(async () => {
  trade = await startMockTradeServer();
  ninja = await startNinja();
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
      // These tests drive the full editor; simple mode has its own (simple-mode.spec.ts).
      POE2PC_DESIGNER_MODE: 'advanced',
      POE2PC_GAME_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-game-')),
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
});

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
});

async function openCurrencyTab(): Promise<Page> {
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app, '/filter-designer/');
  await page.setViewportSize({ width: 1360, height: 860 });
  await expect(page.locator('#file-select')).toHaveValue(/My filter\.filter$/);
  await page.locator('#currency-view').click();
  await expect(page.locator('.cx-row').first()).toBeVisible({ timeout: 15_000 });
  return page;
}

const row = (page: Page, name: string) => page.locator(`.cx-row[data-item="${name}"]`);

test('currency tab: lists exchange items by category with tier and value, moves one, auto-tiers the rest', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  test.setTimeout(60_000);
  const page = await openCurrencyTab();

  // Every category poe.ninja has, with prices in exalted (1 div = 150 ex in the snapshot).
  await expect(page.locator('#cx-facts')).toContainText('1 div = 150 ex');
  await expect(page.locator('.cx-cat')).toHaveCount(16);
  await expect(page.locator('.cx-cat[data-type="LineageSupportGems"]')).toContainText('Lineage gems');
  await expect(row(page, 'Chaos Orb').locator('.cx-value')).toHaveText('5.7 ex');
  await expect(row(page, 'Mirror of Kalandra').locator('.cx-value')).toContainText('618 div');
  await expect(row(page, 'Chaos Orb').locator('select.cx-tier')).toHaveValue('b');
  await expect(row(page, 'Divine Orb').locator('select.cx-tier')).toHaveValue('s');
  // Uncut gems are tiered by level, reward keys by their own list; new items say so.
  await expect(row(page, 'Uncut Skill Gem (Level 20)').locator('.cx-fixed')).toHaveText('by level');
  await expect(row(page, 'Omen of Chance').locator('select.cx-tier')).toHaveValue('');
  await expect(row(page, 'Omen of Chance').locator('select.cx-tier option:checked')).toHaveText('Not in filter');

  // The switched-off A tier is called out, and its items carry a warning.
  await expect(page.locator('#cx-off')).toContainText('Currency A is switched off: its 2 items');
  await expect(row(page, 'Orb of Annulment').locator('.cx-warn')).toBeVisible();
  // Switch on from the note (one undo step), then back off.
  await page.locator('#cx-off button').click();
  await expect(page.locator('#cx-off')).toHaveCount(0);
  await expect(row(page, 'Orb of Annulment').locator('.cx-warn')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('#cx-off')).toBeVisible();

  // One category at a time.
  await page.locator('.cx-cat[data-type="Ritual"]').click();
  await expect(page.locator('.cx-row')).toHaveCount(17);
  await expect(page.locator('.cx-group')).toHaveCount(0);

  // Moving by hand: one undo step, the tier stays as it was (on).
  await page.locator('.cx-cat[data-type="Currency"]').click();
  await row(page, 'Exalted Orb').locator('select.cx-tier').selectOption('b');
  await expect(page.locator('#status')).toContainText('Moved Exalted Orb to Currency B');
  await expect(row(page, 'Exalted Orb').locator('select.cx-tier')).toHaveValue('b');
  await page.keyboard.press('Control+z');
  await expect(row(page, 'Exalted Orb').locator('select.cx-tier')).toHaveValue('c');

  // Auto-tier: arrows show what would move; a kept item doesn't.
  await expect(row(page, 'Orb of Chance').locator('.cx-to')).toHaveText('▲B');
  await row(page, 'Orb of Chance').locator('.cx-keep').click();
  await expect(row(page, 'Orb of Chance').locator('.cx-to')).toHaveCount(0);
  await expect(page.locator('#cx-summary')).not.toHaveText('Every listed item is in its tier.');

  // Raising B's minimum above Chaos Orb's price drops it to C.
  await page.locator('#cx-min-b').fill('6');
  await page.locator('#cx-min-b').press('Enter');
  await expect(row(page, 'Chaos Orb').locator('.cx-to')).toHaveText('▼C');
  const count = Number(/Apply (\d+)/.exec((await page.locator('#cx-apply').textContent()) ?? '')?.[1]);
  expect(count).toBeGreaterThan(3);
  await page.locator('#cx-apply').click();
  await expect(page.locator('#status')).toContainText('Auto-tier moved');
  await expect(row(page, 'Chaos Orb').locator('select.cx-tier')).toHaveValue('c');
  await expect(row(page, 'Orb of Chance').locator('select.cx-tier')).toHaveValue('c');
  await expect(page.locator('#cx-apply')).toHaveText('Nothing to change');

  // Save writes it; the A tier is still switched off.
  await page.keyboard.press('Control+s');
  await expect(page.locator('#dirty')).toHaveText('Saved');
  const saved = readFileSync(join(filterDir, 'My filter.filter'), 'utf8');
  const tierC = /Show # %H6 \$type->currency \$tier->c !currency_c\r?\n.*\r?\n\tBaseType == (.*)/.exec(saved)?.[1] ?? '';
  expect(tierC).toContain('"Chaos Orb"');
  expect(tierC).toContain('"Orb of Chance"');
  expect(saved).toContain('#Show # %H8 $type->currency $tier->a !currency_a');

  // Both A items left it (Fracturing Orb up to S, Orb of Annulment down to B), so the switched-off A tier is empty now and the note is gone.
  await expect(page.locator('#cx-off')).toHaveCount(0);

  mkdirSync(join(root, 'e2e/screenshots'), { recursive: true });
  await page.locator('#cx-min-b').fill('4');
  await page.locator('#cx-min-b').press('Enter');
  await page.locator('.cx-cat[data-type="all"]').click();
  await page.screenshot({ path: join(root, 'e2e/screenshots/currency-tab.png') });
});

test('currency tab: tier prices in chaos or divine, and an E minimum that hides cheaper items', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  test.setTimeout(60_000);
  const page = await openCurrencyTab();
  await page.locator('.cx-cat[data-type="Currency"]').click();

  // S is 1 divine by default (150 ex in the snapshot); the rest are in exalted.
  await expect(page.locator('#cx-unit-s')).toHaveValue('divine');
  await expect(page.locator('.cx-min.tier-s')).toContainText('≈ 150 ex');
  await expect(page.locator('#cx-unit-c')).toHaveValue('exalted');
  await expect(page.locator('#cx-min-c')).toHaveValue('1');
  await expect(row(page, 'Divine Orb').locator('.cx-to')).toHaveCount(0);

  // B at 2 chaos (about 11 ex): Chaos Orb (5.7 ex) drops to C.
  await page.locator('#cx-unit-b').selectOption('chaos');
  await page.locator('#cx-min-b').fill('2');
  await page.locator('#cx-min-b').press('Enter');
  await expect(page.locator('.cx-min.tier-b')).toContainText('≈ 11 ex');
  await expect(row(page, 'Chaos Orb').locator('.cx-to')).toHaveText('▼C');

  // E at 1 ex: Regal Orb (0.53 ex) goes to the hide rule; D (0.25 ex) can't be reached now.
  await page.locator('#cx-min-e').fill('1');
  await page.locator('#cx-min-e').press('Enter');
  await expect(page.locator('#cx-floor')).toContainText('less than 1 ex');
  await expect(row(page, 'Regal Orb').locator('.cx-to')).toHaveText('▼✕');
  await expect(row(page, 'Orb of Augmentation').locator('.cx-to')).toHaveText('▼✕');
  // Already hidden at this strictness: no change.
  await expect(row(page, 'Orb of Transmutation').locator('.cx-to')).toHaveCount(0);
  await expect(page.locator('.cx-min.tier-d')).toHaveClass(/bad/);
  await expect(page.locator('#cx-summary')).toContainText(/\d+ to hide/);

  await page.locator('#cx-apply').click();
  await expect(page.locator('#status')).toContainText(/\d+ of them hidden/);
  await expect(row(page, 'Regal Orb').locator('select.cx-tier')).toHaveValue('hide');
  await expect(row(page, 'Chaos Orb').locator('select.cx-tier')).toHaveValue('c');

  // Hide one by hand, then bring it back.
  await row(page, 'Exalted Orb').locator('select.cx-tier').selectOption('hide');
  await expect(page.locator('#status')).toContainText('Exalted Orb is hidden now');
  await expect(row(page, 'Exalted Orb').locator('select.cx-tier')).toHaveValue('hide');
  await expect(row(page, 'Exalted Orb').locator('.cx-to')).toHaveText('▲C');
  await page.keyboard.press('Control+z');
  await expect(row(page, 'Exalted Orb').locator('select.cx-tier')).toHaveValue('c');

  await page.keyboard.press('Control+s');
  await expect(page.locator('#dirty')).toHaveText('Saved');
  const saved = readFileSync(join(filterDir, 'My filter.filter'), 'utf8');
  const exhide = /\$tier->exhide.*\r?\n.*\r?\n\tBaseType == (.*)/.exec(saved)?.[1] ?? '';
  expect(exhide).toContain('"Regal Orb"');
  expect(exhide).toContain('"Orb of Augmentation"');
  const tierD = /\$type->currency \$tier->d .*\r?\n.*\r?\n\tBaseType == (.*)/.exec(saved)?.[1] ?? '';
  expect(tierD).not.toContain('Regal Orb');

  mkdirSync(join(root, 'e2e/screenshots'), { recursive: true });
  await page.screenshot({ path: join(root, 'e2e/screenshots/currency-tab-units.png') });

  // The prices and currencies are remembered.
  await page.reload();
  await page.locator('#currency-view').click();
  await expect(page.locator('#cx-unit-b')).toHaveValue('chaos');
  await expect(page.locator('#cx-min-e')).toHaveValue('1');
  await page.locator('#cx-reset').click();
  await expect(page.locator('#cx-unit-b')).toHaveValue('exalted');
  await expect(page.locator('#cx-min-e')).toHaveValue('0');
  await expect(page.locator('#cx-floor')).toHaveCount(0);
});

test('currency tab screenshot with a real filter', async () => {
  test.skip(!realFilter, 'Set POE2PC_DESIGNER_FIXTURE to a real filter.');
  const page = await openCurrencyTab();
  mkdirSync(join(root, 'e2e/screenshots'), { recursive: true });
  await page.screenshot({ path: join(root, 'e2e/screenshots/currency-tab-real.png') });
  await page.locator('.cx-cat[data-type="Currency"]').click();
  await page.screenshot({ path: join(root, 'e2e/screenshots/currency-tab-real-currency.png') });
  await page.locator('.cx-cat[data-type="LineageSupportGems"]').click();
  await page.screenshot({ path: join(root, 'e2e/screenshots/currency-tab-real-lineage.png') });
});
