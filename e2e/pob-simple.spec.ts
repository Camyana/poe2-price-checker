/**
 * The Path of Building page in Simple mode, as a first-time player meets it:
 * a build in, the character at a glance, "is it better?" for a pasted item,
 * and the switch to Advanced. The full page has its tests in
 * trade-market.spec.ts and players.spec.ts.
 */
import { expect, test, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appPage } from './app-page';
import { startMockTradeServer } from './mock-trade-server';

const root = join(__dirname, '..');
const engine = { POE2PC_POB_DIR: process.env.POE2PC_POB_DIR, POE2PC_POB_LUA: process.env.POE2PC_POB_LUA, POE2PC_POB_CPATH: process.env.POE2PC_POB_CPATH };
let app: ElectronApplication;
let trade: Awaited<ReturnType<typeof startMockTradeServer>>;

async function open(withPob: boolean): Promise<Page> {
  trade = await startMockTradeServer();
  const builds = mkdtempSync(join(tmpdir(), 'poe2pc-pob-'));
  copyFileSync(join(root, 'test/fixtures/pob/ranger.xml'), join(builds, 'Storm Ranger.xml'));
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
      POE2PC_FILTER_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-filters-')),
      POE2PC_POB_BUILDS: builds,
      ...Object.fromEntries(Object.entries(engine).map(([k, v]) => [k, withPob ? (v ?? '') : ''])),
    } as Record<string, string>,
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  await app.evaluate((_e) => (globalThis as any).__poe2pc.openPob());
  const page = await appPage(app, '/pob/');
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/dashboard/'))!.setContentSize(1464, 900);
  });
  return page;
}

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
});

test('starts simple: bring a character, see it at a glance, and the full page a press away', async () => {
  const page = await open(false);
  // Nothing but the ways in while there's no build.
  await expect(page.locator('.pob-tab:visible')).toHaveCount(0);
  await expect(page.locator('.wiz-way h3')).toHaveText(['From poe.ninja', 'Paste a link or code', 'From this PC']);
  await page.locator('.local-build', { hasText: 'Storm Ranger' }).click();

  await expect(page.locator('.pob-tab')).toHaveText(['My build', 'Skills', 'Passives', 'Try an item', 'Upgrades']);
  await expect(page.locator('.pob-tab.on')).toHaveText('My build');
  await expect(page.locator('.pob-side')).toContainText('Deadeye');
  await expect(page.locator('.ov-globe.life b')).toHaveText('2,400');
  await expect(page.locator('.ov-ring')).toHaveCount(4);
  await expect(page.locator('.fix-first')).toBeVisible();

  // An item's own column: change it, or find one like it.
  await page.locator('.slot[data-slot="Helmet"]').click();
  await expect(page.locator('.slot-head b')).toHaveText('Helmet');
  await expect(page.locator('.slot-acts')).toContainText('Find one like it');
  await expect(page.locator('#tooltip')).toBeHidden();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.fix-first')).toBeVisible();

  // The switch, and the choice kept for next time.
  await page.locator('.mode-switch button', { hasText: 'Advanced' }).click();
  await expect(page.locator('.pob-tab')).toHaveText(['Items', 'Create item', 'Skills', 'Passive tree', 'Compare', 'Players like you', 'Import']);
  await expect(page.locator('.stat-group h3').first()).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('pob-mode'))).toBe('advanced');
  await page.locator('.mode-switch button', { hasText: 'Simple' }).click();
  await expect(page.locator('.ov-globe.life b')).toHaveText('2,400');
});

test('answers "is it better?" for a copied item, and for one changed by hand', async () => {
  test.skip(!engine.POE2PC_POB_DIR || !engine.POE2PC_POB_LUA, 'needs a Path of Building checkout and LuaJIT (POE2PC_POB_DIR, POE2PC_POB_LUA)');
  test.setTimeout(90_000);
  const page = await open(true);
  await page.locator('.local-build', { hasText: 'Storm Ranger' }).click();
  await expect(page.locator('.engine-chip')).toHaveClass(/ready/, { timeout: 60_000 });

  // Copied in game, pasted with the big button.
  await app.evaluate(({ clipboard }) =>
    clipboard.writeText(['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Ruby Ring', '--------', 'Item Level: 80', '--------', '+28% to Fire Resistance (implicit)', '--------', '+130 to maximum Life', '+41% to Lightning Resistance', '+40% to Cold Resistance'].join('\n')),
  );
  await page.locator('.pob-tab', { hasText: 'Try an item' }).click();
  await page.locator('.paste-big').click();
  const compare = page.locator('#compare');
  await expect(compare.locator('.cmp-title')).toHaveText('Doom Loop');
  await expect(compare.locator('.verdict')).toHaveAttribute('data-verdict', /better|mixed/, { timeout: 30_000 });
  await expect(compare.locator('.verdict')).toContainText('Toughness');
  // The numbers are there for who wants them.
  await expect(compare.locator('.cmp-tab').first()).toBeHidden();
  await compare.locator('.cmp-more').click();
  await expect(compare.locator('.cmp-tab').first()).toBeVisible();
  // Another tab is that tab, not the comparison over it.
  await page.locator('.pob-tab', { hasText: 'My build' }).click();
  await expect(compare).toBeHidden();

  // One made up: steps instead of tiers, and stats picked by what they do.
  await page.locator('.slot[data-slot="Belt"]').click();
  await page.locator('.act-tile', { hasText: /Try a different one|Try one here/ }).click();
  await page.locator('.im-tile').first().click({ timeout: 30_000 });
  await expect(page.locator('.se-add h3')).toHaveText('Add a stat', { timeout: 30_000 });
  await page.locator('.se-kind[data-kind="life"]').click();
  await page.locator('.se-pick:not(.off):not(.on)', { hasText: 'to maximum Life' }).first().click();
  const life = page.locator('.se-stat', { hasText: 'to maximum Life' }).last();
  await expect(life.locator('.se-step.on')).toHaveText('Good');
  await life.locator('.se-step', { hasText: 'Best' }).click();
  await expect(page.locator('.se-stat', { hasText: 'to maximum Life' }).last().locator('.se-step.on')).toHaveText('Best');
  await expect(page.locator('.im-effect .verdict')).toHaveAttribute('data-verdict', /better|mixed|worse/, { timeout: 30_000 });
  await page.locator('.im-wear').click();
  await page.getByRole('button', { name: /Back to my build/ }).click();
  await expect(page.locator('.pob-side')).toContainText('1 item changed');
});
