import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja } from './mock-ninja';

const root = join(__dirname, '..');
const shots = join(__dirname, 'screenshots');

let app: ElectronApplication;
let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let logPath: string;
let userData: string;

/** A Client.txt line at `time`, the way the game writes it. */
function line(time: number, body: string, level = 'INFO'): string {
  const d = new Date(time);
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  return `${stamp} 123456 cff945b9 [${level} Client 4242] ${body}`;
}
const area = (time: number, id: string, level: number, seed: number, scene: string) => [
  line(time, `Generating level ${level} area "${id}" with seed ${seed}`, 'DEBUG'),
  line(time, `[SCENE] Set Source [${scene}]`),
];
const append = (lines: string[]) => appendFileSync(logPath, lines.join('\r\n') + '\r\n');

test.beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'poe2pc-maps-'));
  logPath = join(dir, 'Client.txt');
  writeFileSync(logPath, [...area(Date.now() - 5 * 60_000, 'HideoutFelled', 65, 1, 'Felled Hideout')].join('\r\n') + '\r\n');
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  // The loot filter "picked in the game": its S tier is noted too. The unique rule asks for a
  // rarity a ground label can't show, so it's left out.
  writeFileSync(
    join(dir, 'E2E.filter'),
    [
      'Show # $type->currency $tier->s !apex_stier',
      '\tClass == "Stackable Currency"',
      '\tBaseType == "Exalted Orb" "Omen of Light"',
      '\tSetFontSize 45',
      'Show # $type->uniques $tier->t1 !apex_stier',
      '\tRarity Unique',
      '\tBaseType == "Heavy Belt"',
      '',
    ].join('\r\n'),
  );
  trade = await startMockTradeServer();
  // Real Currency Exchange prices (the 15 Dec snapshot): what the watch list is built from.
  ninja = await startNinja();
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_USER_DATA: userData,
      POE2PC_CLIENT_LOG: logPath,
      POE2PC_FILTER_DIR: dir,
      POE2PC_ITEM_FILTER: 'E2E.filter',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_NINJA_BASE_URL: ninja.url,
    },
  });
});

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
});

type Hooks = { setGameRunning(on: boolean): void; openDashboard(): void; mapLines(lines: string[]): void };

async function dashboardPage(): Promise<Page> {
  await expect.poll(() => app.evaluate(() => !!(globalThis as Record<string, unknown>).__poe2pc), { timeout: 15_000 }).toBe(true);
  await app.evaluate(() => {
    const hooks = (globalThis as unknown as { __poe2pc: Hooks }).__poe2pc;
    hooks.setGameRunning(true);
    hooks.openDashboard();
  });
  const find = () => app.windows().find((w) => w.url().includes('/dashboard/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

const readScreen = (lines: string[]) =>
  app.evaluate((_e, value) => (globalThis as unknown as { __poe2pc: Hooks }).__poe2pc.mapLines(value), lines);

test('is off until set up, then notes each map and its valuable drops', async () => {
  const page = await dashboardPage();
  const config = () => JSON.parse(readFileSync(join(userData, 'config.json'), 'utf8')).maps as Record<string, unknown>;

  await page.locator('[data-feature="maps"]').click();
  await expect(page.locator('.maps-hero h1')).toHaveText('Map history');
  await expect(page.locator('.hero-sub')).toContainText('Off');
  expect(config().enabled).toBe(false);

  // The setup: which drops, recording, then a summary.
  await page.getByRole('button', { name: 'Set up', exact: true }).click();
  await expect(page.locator('.wiz')).toHaveAttribute('data-step', 'drops');
  await expect(page.locator('#maps-preview')).toContainText(/\d+\s*items right now/, { timeout: 15_000 });
  await page.getByRole('radio', { name: '2 div' }).click();
  await expect(page.getByRole('radio', { name: '2 div' })).toHaveAttribute('aria-checked', 'true');
  // The filter's S tier, on unless turned off.
  await expect(page.getByRole('checkbox', { name: "Your loot filter's S tier" })).toBeChecked();
  await expect(page.locator('#maps-filter .filter-tier-sub')).toHaveText('2 items from E2E. Follows the filter when you change it.');
  await expect(page.locator('#maps-filter .tag')).toHaveText(['Exalted Orb', 'Omen of Light']);
  await page.locator('.extra-items').fill("Kulemak's Invitation\nDivine Orb");
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.wiz')).toHaveAttribute('data-step', 'record');
  await expect(page.getByRole('radio', { name: /Just notes/ })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: /Notes and video/ }).click();
  await expect(page.locator('.wiz-row').first()).toContainText('Recording is off in tests.');
  await page.getByRole('radio', { name: /Just notes/ }).click();
  await expect(page.locator('.wiz-row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.ready-list li')).toHaveText([
    /Notes drops worth 2 div or more \(\d+ items now\)/,
    'And the S tier of E2E (2 items), as you change it',
    "And always: Kulemak's Invitation, Divine Orb",
    'No recording',
    'Game log found',
  ]);
  await page.getByRole('button', { name: 'Turn on' }).click();

  await expect(page.locator('#settings-view .view-head .note')).toHaveText('On');
  await expect(page.locator('.maps-status')).toHaveText('Waiting for a map.');
  expect(config()).toMatchObject({ enabled: true, setUp: true, minValue: 2, extraItems: ["Kulemak's Invitation", 'Divine Orb'], filterTier: true, record: false });
  // The watch list: everything worth 2 div or more, the filter's S tier and the two named.
  const watching = () =>
    app.evaluate(() => (globalThis as unknown as { __poe2pc: { mapsState(): { watching: number } } }).__poe2pc.mapsState().watching);
  await expect.poll(watching, { timeout: 15_000 }).toBeGreaterThan(2);
  await expect(page.locator('.maps-head > p.muted')).toContainText(/Watching for \d+ items: worth 2 div or more, the S tier of E2E and 2 named\./);

  // Into a map: the screen shows a Divine Orb's label, an Exalted Orb (cheap, but S tier in the
  // filter), a chat line and an item that isn't watched.
  append(area(Date.now(), 'MapSavannah', 79, 111, 'Savannah'));
  await expect(page.locator('.maps-status')).toContainText('In Savannah, reading the screen every 2 s.', { timeout: 10_000 });
  await readScreen(['DIVINE ORB', 'EXALTED ORB', '#Trader: WTS DIVINE ORB', 'ORB OF AUGMENTATION']);
  // The library lists it, picked, with its drops as highlights.
  const row = page.locator('.lib-item').first();
  await expect(row.locator('.lib-item-title')).toHaveText('Savannah');
  await expect(row.locator('.badge.now')).toHaveText('now');
  await expect(row.locator('.badge.drop')).toHaveText(/\u25c6 2 \u00b7 1(\.\d+)? div/);
  await expect(row).toHaveClass(/\bon\b/);
  await expect(page.locator('.lib-title')).toHaveText('Savannah');
  await expect(page.locator('.ev-row .ev-title')).toHaveText(['Divine Orb', 'Exalted Orb']);
  await expect(page.locator('.lib-placeholder')).toContainText('Running this map');
  await expect(page.locator('.ev-list')).not.toContainText('Make clip');
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, 'map-history.png') });

  // The next map ends the first.
  append([...area(Date.now(), 'HideoutFelled', 65, 1, 'Felled Hideout'), ...area(Date.now(), 'MapCrimsonShores', 80, 222, 'Crimson Shores')]);
  await expect(page.locator('.lib-item')).toHaveCount(2, { timeout: 10_000 });
  await expect(page.locator('.lib-item').first()).toContainText('Crimson Shores');
  await expect(page.locator('.lib-tile').first()).toContainText('2 maps');
  // Savannah stays picked; it was not recorded.
  await expect(page.locator('.lib-title')).toHaveText('Savannah');
  await expect(page.locator('.lib-placeholder')).toContainText('Not recorded');
  await page.locator('.lib-item', { hasText: 'Crimson Shores' }).click();
  await expect(page.locator('.lib-title')).toHaveText('Crimson Shores');
  await expect.poll(() => {
    const file = join(userData, 'map-history.json');
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')).runs as { name: string }[]).map((r) => r.name) : [];
  }, { timeout: 10_000 }).toEqual(['Savannah']);

  // End map ends it now, and going back into it doesn't start it again.
  await page.getByRole('button', { name: /End map/ }).click();
  await expect(page.locator('.maps-status')).toHaveText('Waiting for a map.');
  await expect(page.locator('.lib-item .badge.now')).toHaveCount(0);
  append(area(Date.now(), 'MapCrimsonShores', 80, 222, 'Crimson Shores'));
  await page.waitForTimeout(1500);
  await expect(page.locator('.maps-status')).toHaveText('Waiting for a map.');
  await expect(page.locator('.lib-item')).toHaveCount(2);
  await expect.poll(() => (JSON.parse(readFileSync(join(userData, 'map-history.json'), 'utf8')).runs as { name: string }[]).map((r) => r.name), {
    timeout: 10_000,
  }).toEqual(['Savannah', 'Crimson Shores']);

  await page.getByRole('button', { name: 'Turn off' }).click();
  await expect(page.locator('#settings-view .view-head .note')).toHaveText('Off');
  await expect(page.locator('.maps-status')).toHaveText('Off.');
  expect(config().enabled).toBe(false);
});
