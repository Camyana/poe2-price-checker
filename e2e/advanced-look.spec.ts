import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { appPage } from './app-page';

// The full editor in the simple look: the filter menu and the tier eyes.
const root = join(__dirname, '..');
const fixtures = join(root, 'test/fixtures/filters');
/** Set POE2PC_DESIGNER_FIXTURE to a real filter to take the screenshots with it. */
const realFilter = process.env.POE2PC_DESIGNER_FIXTURE;

let server: MockTradeServer;
let app: ElectronApplication;
let filterDir: string;

test.beforeEach(async () => {
  server = await startMockTradeServer();
  filterDir = mkdtempSync(join(tmpdir(), 'poe2pc-filters-'));
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

/** Copies filters into the game folder, oldest first (the designer opens the newest). */
async function launch(files: [string, string][]): Promise<Page> {
  const now = Date.now() / 1000;
  files.forEach(([from, name], i) => {
    const to = join(filterDir, name);
    copyFileSync(from, to);
    utimesSync(to, now - 100 + i, now - 100 + i);
  });
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: server.url,
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
      POE2PC_FILTER_DIR: filterDir,
      POE2PC_DESIGNER_MODE: 'advanced',
      POE2PC_GAME_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-game-')),
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app, '/filter-designer/');
  await page.setViewportSize({ width: 1360, height: 860 });
  const newest = files.at(-1)![1];
  await expect(page.locator('#file-select')).toHaveValue(new RegExp(`${newest.replace(/[.()]/g, '\\$&')}$`));
  return page;
}

async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  for (let i = 0; ; i++) {
    try {
      await page.screenshot({ path: join(root, 'e2e/screenshots', `${name}.png`) });
      return;
    } catch (e) {
      if (i === 2) throw e;
      await page.waitForTimeout(300);
    }
  }
}

test('tier eye: hides and shows a whole tier in one click, and undo brings it back', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch([[join(fixtures, 'parent-tiers.filter'), 'Parent.filter']]);
  const eye = page.locator('.tier-eye[data-tier="b"]');
  await expect(eye).toHaveClass(/shown/);

  await eye.click();
  await expect(eye).toHaveClass(/hidden/);
  await expect(page.locator('#dirty')).toHaveText('Unsaved changes');
  await page.locator('.parent-tier[data-tier="b"]').click();
  const cards = page.locator('.tier');
  const n = await cards.count();
  expect(n).toBeGreaterThan(0);
  await expect(page.locator('.tier .vis-hide')).toHaveCount(n);

  await eye.click();
  await expect(eye).toHaveClass(/shown/);
  await expect(page.locator('.tier .vis-show')).toHaveCount(n);
  await page.keyboard.press('Control+z');
  await expect(eye).toHaveClass(/hidden/);

  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  const saved = readFileSync(join(filterDir, 'Parent.filter'), 'utf8');
  expect(saved).toMatch(/^Hide # \$type->currency->omen \$tier->b/m);
});

test('tier eye: leaves switched-off rules that name no item off, so they never catch everything', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const src = join(mkdtempSync(join(tmpdir(), 'poe2pc-src-')), 'Empty.filter');
  writeFileSync(
    src,
    [
      'Show # $type->currency $tier->a',
      '\tBaseType == "Divine Orb"',
      '\tSetFontSize 45',
      '',
      'Show # $type->currency $tier->b',
      '\tBaseType == "Chaos Orb"',
      '\tSetFontSize 40',
      '',
      '#Show # $type->currency->omen $tier->b',
      '#\tClass == "Omen"',
      '#\tSetFontSize 40',
      '',
      '#Show # $type->currency->essence $tier->b',
      '#\tBaseType == "Essence of Haste"',
      '#\tSetFontSize 40',
      '',
    ].join('\n'),
  );
  const page = await launch([[src, 'Empty.filter']]);
  const eye = page.locator('.tier-eye[data-tier="b"]');
  // One of the two rules that name items shows.
  await expect(eye).toHaveClass(/part/);
  await eye.click();
  await expect(eye).toHaveClass(/hidden/);
  await eye.click();
  await expect(eye).toHaveClass(/shown/);
  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  const saved = readFileSync(join(filterDir, 'Empty.filter'), 'utf8');
  expect(saved).toMatch(/^Show # \$type->currency \$tier->b/m);
  expect(saved).toMatch(/^Show # \$type->currency->essence \$tier->b/m);
  expect(saved).toMatch(/^#Show # \$type->currency->omen \$tier->b/m);
});

test('filter menu: the pill lists the game folder, opens another filter, and Escape closes it', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch([
    [join(fixtures, 'tiered.filter'), 'My filter.filter'],
    [join(fixtures, 'parent-tiers.filter'), 'Parent.filter'],
  ]);
  await expect(page.locator('#file-pill')).toContainText('Parent');
  await page.locator('#file-pill').click();
  await expect(page.locator('#file-menu')).toBeVisible();
  await expect(page.locator('.file-menu-item')).toHaveCount(2);
  await expect(page.locator('.file-menu-item.active')).toContainText('Parent');
  await page.locator('.file-menu-item', { hasText: 'My filter' }).click();
  await expect(page.locator('#file-menu')).toBeHidden();
  await expect(page.locator('#file-select')).toHaveValue(/My filter\.filter$/);
  await expect(page.locator('#file-pill')).toContainText('My filter');

  await page.locator('#file-pill').click();
  await expect(page.locator('#file-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#file-menu')).toBeHidden();
});

test('screenshots of the full editor', async () => {
  const page = await launch([
    [join(fixtures, 'tiered.filter'), 'My filter.filter'],
    [realFilter ?? join(fixtures, 'parent-tiers.filter'), 'NeverSink.filter'],
  ]);
  const tag = realFilter ? 'real' : 'fixture';
  const last = page.locator('.tier-eye').last();
  await last.click();
  await expect(last).toHaveClass(/hidden/);
  await shot(page, `advanced-tiers-${tag}`);
  await page.locator('#file-pill').click();
  await shot(page, `advanced-file-menu-${tag}`);
  await page.keyboard.press('Escape');
  await page.locator('#build-view').click();
  await shot(page, `advanced-build-${tag}`);
  await page.locator('#search').fill('exalted');
  await page.locator('.result').first().click();
  await shot(page, `advanced-item-${tag}`);
});
