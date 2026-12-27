import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja } from './mock-ninja';
import { appPage } from './app-page';

// Share codes: making one of the open filter, and opening one from a friend.
const root = join(__dirname, '..');
const fixtures = join(root, 'test/fixtures/filters');
const shots = join(root, 'e2e/screenshots');
/** Set POE2PC_DESIGNER_FIXTURE to a real filter to screenshot with it. */
const source = process.env.POE2PC_DESIGNER_FIXTURE ?? join(fixtures, 'build-strictness.filter');

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let app: ElectronApplication;
let filterDir: string;
let userData: string;

async function launch(mode: 'simple' | 'advanced', text = readFileSync(source, 'utf8')): Promise<Page> {
  trade = await startMockTradeServer();
  ninja = await startNinja();
  filterDir = mkdtempSync(join(tmpdir(), 'poe2pc-filters-'));
  writeFileSync(join(filterDir, 'My filter.filter'), text);
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  mkdirSync(join(userData, 'filter-designer'));
  writeFileSync(join(userData, 'filter-designer/tts-settings.json'), JSON.stringify({ offFor: ['My filter.filter'], muted: [], offTiers: { 'My filter.filter': ['s'] }, voiceVolumeFor: { 'My filter.filter': 120 } }));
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
      POE2PC_DESIGNER_MODE: mode,
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app, '/filter-designer/');
  // A real filter can open with edits already (new uniques placed), which opening another asks about.
  page.on('dialog', (d) => void d.accept());
  await page.setViewportSize({ width: 1360, height: 860 });
  return page;
}

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
});

const read = (name: string) => readFileSync(join(filterDir, name), 'utf8');
const shot = async (page: Page, name: string) => {
  mkdirSync(shots, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(shots, `${name}.png`) });
};

test('simple: share the open filter, then add it from the code as a new filter', async () => {
  const text = readFileSync(source, 'utf8') + '\nShow # friend\'s horn\n\tBaseType == "Exalted Orb"\n\tCustomAlertSound "sounds/air horn.mp3" 200\n';
  const page = await launch('simple', text);
  await page.locator('#s-wiz-close').click();

  await page.locator('#s-share').click();
  await expect(page.locator('#share-dialog h2')).toHaveText('Share My filter');
  await expect(page.locator('#share-code')).toHaveValue(/^BUDDY1-[A-Za-z0-9+/]+-$/);
  await expect(page.locator('#share-sounds')).toContainText('air horn');
  const code = await page.locator('#share-code').inputValue();
  await page.locator('#share-copy').click();
  await expect(page.locator('#share-copy')).toHaveText('Copied');
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(code);
  await shot(page, 'share-code');
  await page.keyboard.press('Escape');
  await expect(page.locator('#share-dialog')).toHaveCount(0);

  await page.locator('#s-change-filter').click();
  await page.locator('#s-paste-code').click();
  const add = page.locator('#paste-add');
  await expect(add).toBeDisabled();
  await page.locator('#paste-code').fill('gg');
  await expect(page.locator('#paste-result')).toContainText('no share code');
  await page.locator('#paste-code').fill(code.slice(0, -30));
  await expect(page.locator('#paste-result')).toContainText('cut short');
  await expect(add).toBeDisabled();
  await page.locator('#paste-code').fill(`here you go: ${code} have fun`);
  await expect(page.locator('.sh-found-name')).toHaveText('My filter');
  await expect(page.locator('#paste-result')).toContainText('rules');
  await shot(page, 'paste-code');

  // Escape closes the box and leaves the wizard under it.
  await page.keyboard.press('Escape');
  await expect(page.locator('#paste-dialog')).toHaveCount(0);
  await expect(page.locator('#s-wizard')).toBeVisible();
  await page.locator('#s-paste-code').click();
  await page.locator('#paste-code').fill(code);
  await add.click();
  await expect(page.locator('#paste-dialog')).toHaveCount(0);
  await expect(page.locator('.s-wizard-title')).toHaveText('Ready to play');
  await expect(page.locator('#file-pill')).toContainText('My filter (2)');

  // Theirs is untouched. The new one's missing sound file can't stop the game loading it.
  expect(read('My filter.filter')).toBe(text);
  const added = read('My filter (2).filter');
  expect(added).toContain('\tCustomAlertSoundOptional "sounds/air horn.mp3" 200');
  expect(added).toMatch(/\n\tPlayAlertSound 2 200\r?\n/);
  await expect
    .poll(() => JSON.parse(readFileSync(join(userData, 'filter-designer/tts-settings.json'), 'utf8')))
    .toMatchObject({ offFor: ['My filter (2).filter', 'My filter.filter'], offTiers: { 'My filter (2).filter': ['s'] }, voiceVolumeFor: { 'My filter (2).filter': 120 } });
});

test('advanced: Share and Paste code are in the filter menu', async () => {
  const page = await launch('advanced');
  await page.locator('#file-pill').click();
  await shot(page, 'share-advanced-menu');
  await page.locator('#share-filter').click();
  await expect(page.locator('#file-menu')).toBeHidden();
  await expect(page.locator('#share-code')).toHaveValue(/^BUDDY1-/);
  const code = await page.locator('#share-code').inputValue();
  await page.locator('#share-dialog-close').click();

  await page.locator('#file-pill').click();
  await page.locator('#paste-filter').click();
  // Discord's message.txt, dropped on the box.
  await page.locator('#paste-dialog').evaluate((dialog, text) => {
    const data = new DataTransfer();
    data.items.add(new File([text], 'message.txt', { type: 'text/plain' }));
    dialog.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  }, code);
  await page.locator('#paste-add').click();
  await expect(page.locator('#file-pill')).toContainText('My filter (2)');
  expect(existsSync(join(filterDir, 'My filter (2).filter'))).toBe(true);
});
