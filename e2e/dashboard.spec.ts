import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '..');
const MIN = 60_000;

let app: ElectronApplication;
let logPath: string;
/** The fake play session starts this long before the test. */
const start = Date.now() - 70 * MIN;

/** A Client.txt line `minutes` after the session started, the way the game writes it. */
function at(minutes: number, body: string, level = 'INFO'): string {
  const d = new Date(start + minutes * MIN);
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  return body.startsWith('*****') ? `${stamp} ${body}` : `${stamp} 123456 cff945b9 [${level} Client 4242] ${body}`;
}
const area = (minutes: number, id: string, level: number, seed: number, scene: string) => [
  at(minutes, `Generating level ${level} area "${id}" with seed ${seed}`, 'DEBUG'),
  at(minutes, `[SCENE] Set Source [${scene}]`),
];

test.beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'poe2pc-dashboard-'));
  logPath = join(dir, 'Client.txt');
  writeFileSync(
    logPath,
    [
      at(0, '***** LOG FILE OPENING *****'),
      at(0.2, '[SCENE] Set Source [(unknown)]'),
      ...area(1, 'HideoutFelled', 65, 1, 'Felled Hideout'),
      at(1.5, ': Trapwright (Infiltrator) is now level 86'),
      ...area(5, 'MapSavannah', 79, 111, 'Savannah'),
      at(9, ': Trapwright has been slain.'),
      ...area(10, 'HideoutFelled', 65, 1, 'Felled Hideout'),
      ...area(12, 'MapSavannah', 79, 111, 'Savannah'),
      ...area(15, 'HideoutFelled', 65, 1, 'Felled Hideout'),
      at(20, ': AFK mode is now ON. Autoreply "This player is AFK."'),
      at(30, ': AFK mode is now OFF.'),
      ...area(31, 'MapCrimsonShores', 80, 222, 'Crimson Shores'),
      at(61.5, ': Trapwright (Infiltrator) is now level 87'),
      at(62, ': PartyPal (Witch) is now level 40'),
    ].join('\r\n') + '\r\n',
  );
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
      POE2PC_CLIENT_LOG: logPath,
    },
  });
});

test.afterEach(async () => {
  await app?.close();
});

/** Waits for the app to finish starting (the test hooks are set last). */
async function hooksReady(): Promise<void> {
  await expect.poll(() => app.evaluate(() => !!(globalThis as Record<string, unknown>).__poe2pc), { timeout: 15_000 }).toBe(true);
}

async function dashboardPage(): Promise<Page> {
  await hooksReady();
  await app.evaluate(() => {
    const hooks = (globalThis as unknown as { __poe2pc: { setGameRunning(on: boolean): void; openDashboard(): void } }).__poe2pc;
    hooks.setGameRunning(true);
    hooks.openDashboard();
  });
  const find = () => app.windows().find((w) => w.url().includes('/dashboard/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

/** Stand-in item art: a coloured orb per id, as a data URL (the real art comes from the trade site). */
function fakeArt(): Record<string, string> {
  const ids = ['wisdom', 'expedition-logbook', 'atlas:KiracNotable4', 'divine', 'atlas:StrongboxNotable1', 'atlas:BossMapDrops', 'exalted', 'bauble'];
  for (let tier = 1; tier <= 16; tier++) ids.push(`waystone-${tier}`);
  const art: Record<string, string> = {};
  ids.forEach((id, i) => {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><circle cx='20' cy='20' r='15' fill='hsl(${i * 37} 70% 55%)' stroke='#111' stroke-width='2'/></svg>`;
    art[id] = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  });
  return art;
}

/** Stand-in class art sheet (2 x 2 cells), served for Path of Building's tree images. */
const SHEET = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 300'><rect width='150' height='150' fill='#335'/><rect x='150' width='150' height='150' fill='#533'/><rect y='150' width='150' height='150' fill='#a63'/><rect x='150' y='150' width='150' height='150' fill='#353'/></svg>`;

const setArt = (art: Record<string, string>) =>
  app.evaluate((_e, value) => {
    (globalThis as unknown as { __poe2pc: { setDashboardArt(art: Record<string, string>): void } }).__poe2pc.setDashboardArt(value);
  }, art);

const setRunning = (on: boolean) =>
  app.evaluate((_e, value) => {
    (globalThis as unknown as { __poe2pc: { setGameRunning(on: boolean): void } }).__poe2pc.setGameRunning(value);
  }, on);

test('shows the play session from Client.txt and opens the features', async () => {
  const sheets: string[] = [];
  await app.context().route('https://raw.githubusercontent.com/**', (route) => {
    sheets.push(route.request().url());
    return route.fulfill({ contentType: 'image/svg+xml', body: SHEET });
  });
  const page = await dashboardPage();
  const art = fakeArt();
  await setArt(art);

  // Every feature, with its key: overlays first, then the apps.
  await expect(page.locator('.tile-group h2')).toHaveText(['Overlays', 'Apps']);
  await expect(page.locator('[data-group="overlay"] .tile-name')).toHaveText(['Price check', 'Screen check', 'Campaign guide']);
  await expect(page.locator('[data-group="app"] .tile-name')).toHaveText([
    'Currency exchange',
    'Loot filter designer',
    'Money making guides',
    'My sales',
    'Overlay appearance',
  ]);
  await expect(page.locator('.tile.unavailable')).toHaveCount(0);
  await expect(page.locator('[data-feature="currencyExchange"] .keycap')).toHaveText('F9');

  // This session, read from the log.
  await expect(page.locator('#game')).toHaveText('In game');
  await expect(page.locator('#clock')).toHaveText(/^1:1\d:\d\d$/);
  await expect(page.locator('#zone .zone-name')).toHaveText('Crimson Shores');
  await expect(page.locator('#zone .zone-meta')).toContainText('Map, area level 80');
  await expect(page.locator('#stats .stat').nth(2).locator('.stat-value')).toHaveText('2');
  await expect(page.locator('#stats .stat').nth(3).locator('.stat-value')).toHaveText('8m 00s');
  await expect(page.locator('#stats .stat').nth(4).locator('.stat-value')).toHaveText('1');
  await expect(page.locator('.maps-table tbody tr')).toHaveCount(2);
  await expect(page.locator('.maps-table tr.current td').first()).toContainText('Crimson Shores');

  // The player, not the party member who levelled last.
  await expect(page.locator('.char-name')).toHaveText('Trapwright');
  await expect(page.locator('.char-level')).toHaveText('Level 87');
  await expect(page.locator('.gain')).toHaveText('+2 this session');
  await expect(page.locator('.levelup').first()).toContainText('Level 87');
  await expect(page.locator('.levelup').first()).toContainText('took 50m');
  await expect(page.locator('.char-stats .stat').first().locator('.stat-label')).toHaveText('XP per hour');
  await expect(page.locator('.progress-meta')).toContainText('to level 88 (estimate)');

  // Game art: item pictures on the tiles, waystones by the maps, the Infiltrator's painting.
  await expect(page.locator('.tile .tile-art')).toHaveCount(8);
  await expect(page.locator('[data-feature="currencyExchange"] .tile-art')).toHaveAttribute('src', art.divine!);
  await expect(page.locator('.maps-table .waystone')).toHaveCount(2);
  await expect(page.locator('.maps-table tr.current .waystone')).toHaveAttribute('src', art['waystone-16']!);
  await expect(page.locator('#zone .waystone')).toHaveCount(1);
  await expect(page.locator('.char-portrait')).toBeVisible();
  await expect(page.locator('#char-backdrop')).toHaveClass(/shown/);
  expect(await page.locator('.char-portrait').evaluate((n) => (n as HTMLElement).style.backgroundPosition)).toBe('9.38% 90.63%');
  expect(sheets.some((u) => u.endsWith('/TreeData/1_0/background-shadow.webp'))).toBe(true);
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'dashboard.png') });

  // A new level-up in the log shows up on its own.
  appendFileSync(logPath, at(70, ': Trapwright (Infiltrator) is now level 88') + '\r\n');
  await expect(page.locator('.char-level')).toHaveText('Level 88', { timeout: 10_000 });
  await expect(page.locator('.gain')).toHaveText('+3 this session');

  // A tile for an in-game key says how to use it; an "open" tile opens its window.
  await page.locator('[data-feature="priceCheck"]').click();
  await expect(page.locator('[data-feature="priceCheck"] .tile-blurb')).toContainText('press Ctrl+E');
  await page.locator('[data-feature="screenCheck"]').click();
  await expect(page.locator('[data-feature="screenCheck"] .tile-blurb')).toContainText('reward list');

  // Art that doesn't load gives way to the drawn icon.
  await setArt({ ...art, 'atlas:StrongboxNotable1': 'data:image/png;base64,AAAA' });
  await expect(page.locator('[data-feature="filterDesigner"] .tile-icon svg')).toBeVisible();
  await expect(page.locator('[data-feature="filterDesigner"] .tile-art')).toHaveCount(0);

  await page.locator('[data-feature="moneyGuides"]').click();
  await expect.poll(() => app.windows().some((w) => w.url().includes('/money-guides/'))).toBe(true);

  // Apps open inside this window: the rail narrows to icons and the app fills the rest.
  const mainWindow = () =>
    app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().includes('/dashboard/'))!;
      const views = w.contentView.children as unknown as { getBounds(): Electron.Rectangle; getVisible(): boolean }[];
      return { windows: BrowserWindow.getAllWindows().length, title: w.getTitle(), views: views.map((v) => ({ ...v.getBounds(), visible: v.getVisible() })) };
    });
  await expect.poll(async () => (await mainWindow()).title).toBe('Money Making Guides - PoE2 Price Checker');
  await expect(page.locator('body')).toHaveClass(/narrow/);
  await expect(page.locator('#page-name')).toHaveText('Money making guides');
  await expect(page.locator('[data-feature="moneyGuides"]')).toHaveClass(/active/);
  const area = await page.locator('#page-area').boundingBox();
  await expect.poll(async () => (await mainWindow()).views[0]).toMatchObject({ x: Math.round(area!.x), y: Math.round(area!.y), visible: true });
  expect((await mainWindow()).windows).toBe(1);
  // A second app is another page in the same window.
  await page.locator('[data-feature="currencyExchange"]').click();
  await expect.poll(async () => (await mainWindow()).title).toBe('Currency Exchange - PoE2 Price Checker');
  await expect.poll(async () => (await mainWindow()).views.map((v) => v.visible)).toEqual([false, true]);
  expect((await mainWindow()).windows).toBe(1);
  // And back to the dashboard.
  await page.locator('[data-feature="home"]').click();
  await expect(page.locator('body')).not.toHaveClass(/narrow/);
  await expect.poll(async () => (await mainWindow()).views.map((v) => v.visible)).toEqual([false, false]);
  expect((await mainWindow()).title).toBe('PoE2 Price Checker');
  await expect(page.locator('.char-name')).toBeVisible();

  // Picking the party member instead.
  await page.locator('#character').selectOption('PartyPal');
  await expect(page.locator('.char-name')).toHaveText('PartyPal');
  await page.locator('#character').selectOption('');
  await expect(page.locator('.char-name')).toHaveText('Trapwright');

  // New session restarts the counters; pressing it again goes back to the launch.
  await page.locator('#new-session').click();
  await expect(page.locator('#session-note')).toContainText('Counting since');
  await expect(page.locator('#clock')).toHaveText(/^0:0\d$/);
  await page.locator('#new-session').click();
  await expect(page.locator('#clock')).toHaveText(/^1:1\d:\d\d$/);

  // Game closed: the last session stays, frozen.
  await setRunning(false);
  await expect(page.locator('#game')).toHaveText('Game not running');
  await expect(page.locator('#session-title')).toHaveText('Last session');
  await expect(page.locator('#zone .zone-name')).toHaveText('Game closed');
});

test('has a tray entry and a hotkey line', async () => {
  await hooksReady();
  const menu = (await app.evaluate(() =>
    (globalThis as unknown as { __poe2pc: { trayMenu(): unknown[] } }).__poe2pc.trayMenu(),
  )) as unknown[];
  expect(menu[2]).toBe('Dashboard (F10)');
  const hotkeys = menu.find((m) => typeof m === 'object' && m && (m as { label: string }).label.startsWith('Hotkeys')) as { submenu: string[] };
  expect(hotkeys.submenu).toContain('Dashboard: F10');
});
