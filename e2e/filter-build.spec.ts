import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { appPage } from './app-page';

// The designer's "Build & strictness" page: class, gear and the strictness slider.
const root = join(__dirname, '..');
/** Set POE2PC_BUILD_FIXTURE to a real NeverSink/FilterBlade filter to screenshot the page with it. */
const fixture = process.env.POE2PC_BUILD_FIXTURE ?? join(root, 'test/fixtures/filters/build-strictness.filter');

let server: MockTradeServer;
let app: ElectronApplication;
let filterDir: string;

test.beforeEach(async () => {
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
  await server?.close();
});

async function openBuildPage(): Promise<Page> {
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app, '/filter-designer/');
  await page.setViewportSize({ width: 1360, height: 980 });
  await expect(page.locator('#file-select')).toHaveValue(/My filter\.filter$/);
  await page.locator('#build-view').click();
  await expect(page.locator('.tiers-head h1')).toHaveText('Build & strictness');
  return page;
}

const saved = () => readFileSync(join(filterDir, 'My filter.filter'), 'utf8');

test('build page: class, gear, maps and the strictness slider', async () => {
  test.skip(!!process.env.POE2PC_BUILD_FIXTURE, 'Assertions target the bundled fixture.');
  const page = await openBuildPage();
  await expect(page.locator('#bx-level-name')).toHaveText('Semi-Strict');
  await expect(page.locator('#build-view .category-count')).toHaveText('Semi-Strict');
  await expect(page.locator('.bx-gear.active')).toHaveCount(26);

  // Pick a class: its weapons and armour types light up and the filter follows.
  await page.locator('.bx-class[data-class="Shadow"]').click();
  await expect(page.locator('.bx-class.active')).toHaveText(/Shadow/);
  await expect(page.locator('.bx-gear.active')).toHaveText(['Daggers', 'Traps', 'Evasion', 'Evasion / ES', 'Energy Shield']);
  await expect(page.locator('#build-view .category-count')).toHaveText('Shadow · Semi-Strict');
  await expect(page.locator('#dirty')).toHaveText('Unsaved changes');

  // One more off-hand makes it custom gear.
  await page.locator('.bx-gear[data-gear="quivers"]').click();
  await expect(page.locator('.bx-class.active')).toHaveCount(0);
  await page.locator('#undo').click();
  await expect(page.locator('.bx-class.active')).toHaveText(/Shadow/);

  // Vendor rules and the map toggles.
  await page.locator('.bx-vendor[data-vendor="magic2"]').click();
  await expect(page.locator('.bx-vendor[data-vendor="magic2"]')).toHaveClass(/active/);
  await page.locator('label.bx-toggle', { hasText: 'Normal and magic bases too' }).click();
  await expect(page.locator('#bx-hide-bases')).not.toBeChecked();

  // The slider: previews while dragging, applies on release.
  const slider = page.locator('#bx-strictness');
  await slider.fill('5');
  await expect(page.locator('#bx-level-name')).toHaveText('Uber Strict');
  await expect(page.locator('.bx-ticks button.active')).toHaveText('Uber Strict');
  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  let text = saved();
  expect(text).toMatch(/^# TYPE:     5-UBER-STRICT$/m);
  expect(text).toMatch(/^# BUILD:    class=Shadow; gear=daggers traps ev eves es; vendor=rare1 rare2 rare3 magic1 magic2; maps=hide-other-gear$/m);
  expect(text).toMatch(/^#Show # %D4 \$type->leveling->rare->weapons \$tier->daggers/m);
  expect(text).toMatch(/^Hide # \$type->endgame->conditionalhiders->rare \$tier->arhider/m);
  expect(text).toMatch(/^#Hide # \$type->endgame->conditionalhiders->crafting \$tier->arhider/m);

  // Save as I slide: clicking a level saves straight away.
  await page.locator('#bx-autosave').check();
  await page.locator('.bx-ticks button[data-level="2"]').click();
  await expect(page.locator('#bx-level-name')).toHaveText('Semi-Strict');
  await expect(page.locator('#dirty')).toHaveText('Saved');
  text = saved();
  expect(text).toMatch(/^# TYPE:     2-SEMI-STRICT$/m);
  expect(text).toMatch(/^Show # %D4 \$type->leveling->rare->weapons \$tier->daggers/m);
  expect(text).toMatch(/^#Show # %D4 \$type->leveling->rare->weapons \$tier->bows/m);
  await page.screenshot({ path: 'test-results/build-strictness.png' });
});

test('build page screenshot with a real filter', async () => {
  test.skip(!process.env.POE2PC_BUILD_FIXTURE, 'Set POE2PC_BUILD_FIXTURE to a real filter.');
  const page = await openBuildPage();
  await page.screenshot({ path: 'test-results/build-real.png' });
  await page.locator('#bx-strictness').fill('4');
  await page.screenshot({ path: 'test-results/build-real-very-strict.png' });
});
