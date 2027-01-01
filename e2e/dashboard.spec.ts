import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '..');
const MIN = 60_000;

let app: ElectronApplication;
let logPath: string;
let userData: string;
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
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_USER_DATA: userData,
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

/** Stand-in waystone art: a coloured orb per id, as a data URL (the real art comes from the trade site). */
function fakeArt(): Record<string, string> {
  const ids: string[] = [];
  for (let tier = 1; tier <= 16; tier++) ids.push(`waystone-${tier}`);
  const art: Record<string, string> = {};
  ids.forEach((id, i) => {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><circle cx='20' cy='20' r='15' fill='hsl(${i * 37} 70% 55%)' stroke='#111' stroke-width='2'/></svg>`;
    art[id] = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  });
  return art;
}

/** Stand-in class art, served for poe2db's paintings. */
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
  await app.context().route('https://cdn.poe2db.tw/image/Art/2DArt/BaseClassIllustrations/**', (route) => {
    sheets.push(route.request().url());
    return route.fulfill({ contentType: 'image/svg+xml', body: SHEET });
  });
  const page = await dashboardPage();
  const art = fakeArt();
  await setArt(art);

  // The apps with their keys, then the settings pages. One line per tile.
  await expect(page.locator('.tile-group h2')).toHaveText(['Loot', 'Trade', 'Build', 'Settings']);
  await expect(page.locator('[data-group="loot"] .tile-name')).toHaveText(['Loot filter designer', 'Money making guides', 'Map history']);
  await expect(page.locator('[data-group="trade"] .tile-name')).toHaveText(['Currency exchange', 'Trade market', 'My sales', 'Valuable bases']);
  await expect(page.locator('[data-group="build"] .tile-name')).toHaveText(['Path of Building']);
  await expect(page.locator('[data-group="settings"] .tile-name')).toHaveText(['Keybinds', 'Overlay appearance', 'General']);
  // The Trade market and the Path of Building page are works in progress, and the rail says so (only for them).
  await expect(page.locator('.wip-tag')).toHaveText(['WIP', 'WIP']);
  await expect(page.locator('[data-feature="tradeMarket"]')).toHaveAttribute('aria-label', 'Trade market, work in progress');
  await expect(page.locator('.tile.unavailable')).toHaveCount(0);
  await expect(page.locator('.tile-blurb')).toHaveCount(0);
  await expect(page.locator('[data-feature="currencyExchange"] .keycap')).toHaveText('F9');
  await expect(page.locator('.footer')).toHaveCount(0);

  // This session, read from the log.
  await expect(page.locator('#game')).toHaveText('In game');
  await expect(page.locator('#clock')).toHaveText(/^1:1\d:\d\d$/);
  await expect(page.locator('#zone .zone-name')).toHaveText('Crimson Shores');
  await expect(page.locator('#zone .zone-meta')).toContainText('Map \u00b7 level 80');
  await expect(page.locator('#stats .stat').nth(0).locator('.stat-value')).toHaveText('2');
  await expect(page.locator('#stats .stat').nth(1).locator('.stat-value')).toHaveText('8m 00s');
  await expect(page.locator('#stats .stat').nth(2).locator('.stat-value')).toHaveText('1');
  await expect(page.locator('.maps-table tbody tr')).toHaveCount(2);
  await expect(page.locator('.maps-table tr.current td').first()).toContainText('Crimson Shores');

  // The player, not the party member who levelled last.
  await expect(page.locator('.char-name')).toHaveText('Trapwright');
  await expect(page.locator('.char-level')).toHaveText('Level 87');
  await expect(page.locator('.gain')).toHaveText('+2 this session');
  await expect(page.locator('.char-stats .stat').first().locator('.stat-label')).toHaveText('XP per hour');
  await expect(page.locator('.char-stats .stat').last().locator('.stat-label')).toHaveText('Level 87 took');
  await expect(page.locator('.char-stats .stat').last().locator('.stat-value')).toHaveText('50m');
  await expect(page.locator('.progress-meta')).toContainText('to level 88');

  // The in-game tools, as pictures; one opens its how-to.
  await expect(page.locator('.tool .tool-name')).toHaveText(['Price check', 'Screen check', 'Crafting', 'Mod tiers', 'Campaign guide']);
  await expect.poll(() => page.locator('.tool-art').evaluateAll((all) => all.every((n) => (n as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await expect(page.locator('.how')).toHaveCount(0);
  await page.locator('[data-tool="tierCheck"]').click();
  await expect(page.locator('.how-title')).toHaveText('Mod tiers');
  await expect(page.locator('.how figcaption')).toHaveText(['Point at an item', 'Press', 'See how good each stat is']);
  await expect(page.locator('.how-key')).toHaveText(['F6']);
  await page.keyboard.press('Escape');
  await expect(page.locator('.how')).toHaveCount(0);

  // Each tile has its own icon, and it loads.
  await expect(page.locator('.tile-icon')).toHaveCount(12);
  await expect.poll(() => page.locator('.tile-icon').evaluateAll((all) => all.every((n) => (n as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await expect(page.locator('[data-feature="home"] .tile-name')).toHaveText('Dashboard');
  // The logo by the app's name.
  await expect.poll(() => page.locator('.brand-mark').evaluate((n) => (n as HTMLImageElement).naturalWidth)).toBe(72);
  // Game art: waystones by the maps, the Infiltrator's painting.
  await expect(page.locator('.maps-table .waystone')).toHaveCount(2);
  await expect(page.locator('.maps-table tr.current .waystone')).toHaveAttribute('src', art['waystone-16']!);
  await expect(page.locator('#zone .waystone')).toHaveCount(1);
  await expect(page.locator('.char-portrait')).toBeVisible();
  await expect(page.locator('#char-backdrop')).toHaveClass(/shown/);
  expect(await page.locator('.char-portrait').evaluate((n) => (n as HTMLElement).style.backgroundPosition)).toBe('50% 50%');
  expect(sheets.some((u) => u.endsWith('/BaseClassIllustrations/ShadowInfiltratorAscendancy.webp'))).toBe(true);
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'dashboard.png') });

  // A new level-up in the log shows up on its own.
  appendFileSync(logPath, at(70, ': Trapwright (Infiltrator) is now level 88') + '\r\n');
  await expect(page.locator('.char-level')).toHaveText('Level 88', { timeout: 10_000 });
  await expect(page.locator('.gain')).toHaveText('+3 this session');

  await page.locator('[data-feature="moneyGuides"]').click();
  await expect.poll(() => app.windows().some((w) => w.url().includes('/money-guides/'))).toBe(true);

  // Apps open inside this window beside the rail, which stays as it was (expanded).
  const mainWindow = () =>
    app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().includes('/dashboard/'))!;
      const views = w.contentView.children as unknown as { getBounds(): Electron.Rectangle; getVisible(): boolean }[];
      return { windows: BrowserWindow.getAllWindows().length, title: w.getTitle(), views: views.map((v) => ({ ...v.getBounds(), visible: v.getVisible() })) };
    });
  await expect.poll(async () => (await mainWindow()).title).toBe('Money Making Guides - PoE2 Buddy');
  await expect(page.locator('body')).toHaveClass(/paged/);
  await expect(page.locator('body')).not.toHaveClass(/collapsed/);
  await expect(page.locator('#session-card')).toBeHidden();
  await expect(page.locator('#page-name')).toHaveText('Money making guides');
  await expect(page.locator('[data-feature="moneyGuides"]')).toHaveClass(/active/);
  await expect(page.locator('[data-feature="moneyGuides"] .tile-name')).toBeVisible();
  const toggle = page.locator('#rail-toggle');
  await expect(toggle).toHaveText('Collapse');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  let area = await page.locator('#page-area').boundingBox();
  expect(Math.round(area!.x)).toBeGreaterThan(200);
  await expect.poll(async () => (await mainWindow()).views[0]).toMatchObject({ x: Math.round(area!.x), y: Math.round(area!.y), visible: true });
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'dashboard-app-expanded.png') });
  // The button collapses the rail to icons, and the app's page widens to fill the room.
  await toggle.click();
  await expect(page.locator('body')).toHaveClass(/collapsed/);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toHaveAttribute('aria-label', 'Expand the menu');
  await expect(page.locator('.tile-icon:visible')).toHaveCount(12);
  await expect(page.locator('.tile-name:visible')).toHaveCount(0);
  await expect(page.locator('[data-feature="moneyGuides"]')).toHaveAttribute('aria-label', 'Money making guides (Ctrl+O)');
  area = await page.locator('#page-area').boundingBox();
  expect(Math.round(area!.x)).toBe(64);
  await expect.poll(async () => (await mainWindow()).views[0]).toMatchObject({ x: 64, y: Math.round(area!.y), width: Math.round(area!.width), visible: true });
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'dashboard-narrow.png') });
  // It stays collapsed when another page opens, and is remembered for next time.
  expect(await page.evaluate(() => localStorage.getItem('dashboard.railCollapsed'))).toBe('1');
  expect((await mainWindow()).windows).toBe(1);
  // A second app is another page in the same window.
  await page.locator('[data-feature="currencyExchange"]').click();
  await expect.poll(async () => (await mainWindow()).title).toBe('Currency Exchange - PoE2 Buddy');
  await expect.poll(async () => (await mainWindow()).views.map((v) => v.visible)).toEqual([false, true]);
  expect((await mainWindow()).windows).toBe(1);
  await expect(page.locator('body')).toHaveClass(/collapsed/);
  // And back to the dashboard: the rail is still collapsed until it is expanded again.
  await page.locator('[data-feature="home"]').click();
  await expect(page.locator('body')).not.toHaveClass(/paged/);
  await expect(page.locator('body')).toHaveClass(/collapsed/);
  await toggle.click();
  await expect(page.locator('body')).not.toHaveClass(/collapsed/);
  expect(await page.evaluate(() => localStorage.getItem('dashboard.railCollapsed'))).toBe('0');
  await expect.poll(async () => (await mainWindow()).views.map((v) => v.visible)).toEqual([false, false]);
  expect((await mainWindow()).title).toBe('PoE2 Buddy');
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

test('changes hotkeys on the Keybinds page and shows the general settings', async () => {
  const page = await dashboardPage();
  const tray = async () => {
    const menu = (await app.evaluate(() => (globalThis as unknown as { __poe2pc: { trayMenu(): unknown[] } }).__poe2pc.trayMenu())) as unknown[];
    return (menu.find((m) => typeof m === 'object' && m && (m as { label: string }).label.startsWith('Hotkeys')) as { submenu: string[] }).submenu;
  };
  const savedKeys = () => JSON.parse(readFileSync(join(userData, 'config.json'), 'utf8')).hotkeys as Record<string, string>;
  const title = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().includes('/dashboard/'))!.getTitle());

  // Keybinds takes the dashboard's place; the rail stays expanded.
  await page.locator('[data-feature="keybinds"]').click();
  await expect(page.locator('body')).toHaveClass(/paged/);
  await expect(page.locator('body')).not.toHaveClass(/collapsed/);
  await expect(page.locator('#settings-view')).toBeVisible();
  await expect(page.locator('#session-card')).toBeHidden();
  await expect.poll(title).toBe('Keybinds - PoE2 Buddy');
  await expect(page.locator('.binds h2')).toHaveText(['In game', 'This window']);
  // The keys few change wait in a folded card.
  await expect(page.locator('.bind:visible')).toHaveCount(9);
  await page.locator('.binds.fold > summary').click();
  await expect(page.locator('.bind:visible')).toHaveCount(13);
  await expect(page.locator('.bind')).toHaveCount(13);
  const row = (id: string) => page.locator(`.bind[data-key="${id}"]`);
  await expect(row('priceCheck').locator('.keycap')).toHaveText('Ctrl+E');
  await expect(row('priceCheck').locator('.icon-btn.reset')).toHaveCount(0);
  await expect(row('screenCheck').locator('.keycap')).toHaveText('Ctrl+Q');

  // Click the key, press a new one: saved, registered, and in the tray's list.
  await row('priceCheck').locator('.keycap').click();
  await expect(row('priceCheck').locator('.keycap')).toHaveClass(/capturing/);
  await expect(row('priceCheck').locator('.bind-note')).toContainText('Press the new key');
  await page.keyboard.press('Control');
  await expect(row('priceCheck').locator('.keycap')).toHaveClass(/capturing/);
  await page.keyboard.press('F2');
  await expect(row('priceCheck').locator('.keycap')).toHaveText('F2');
  await expect(row('priceCheck').locator('.keycap')).not.toHaveClass(/capturing/);
  await expect.poll(() => savedKeys().priceCheck).toBe('F2');
  expect(await tray()).toContain('Price check: F2');

  // A key another feature has is refused, and says which.
  await row('currencyExchange').locator('.keycap').click();
  await page.keyboard.press('F2');
  await expect(row('currencyExchange').locator('.bind-note')).toHaveText('F2 is already Price check.');
  await expect(row('currencyExchange').locator('.keycap')).toHaveText('F9');
  expect(savedKeys().currencyExchange).toBe('F9');

  // Modifier keys work too; Escape gives up without a change.
  await row('dashboard').locator('.keycap').click();
  await page.keyboard.press('Control+Shift+K');
  await expect(row('dashboard').locator('.keycap')).toHaveText('Ctrl+Shift+K');
  await row('dashboard').locator('.keycap').click();
  await page.keyboard.press('Escape');
  await expect(row('dashboard').locator('.keycap')).toHaveText('Ctrl+Shift+K');
  await expect(row('dashboard').locator('.keycap')).not.toHaveClass(/capturing/);
  // Hotkeys are back after giving up.
  expect(await tray()).toContain('Dashboard: Ctrl+Shift+K');

  // Back to the default, or off.
  await row('priceCheck').locator('.icon-btn.reset').click();
  await expect(row('priceCheck').locator('.keycap')).toHaveText('Ctrl+E');
  await expect.poll(() => savedKeys().priceCheck).toBe('CommandOrControl+E');
  await row('tierCheck').locator('.icon-btn.clear').click();
  await expect(row('tierCheck').locator('.keycap')).toHaveText('Off');
  await expect.poll(() => savedKeys().tierCheck).toBe('');
  expect(await tray()).toContain('Mod tiers: off (set in the settings file)');

  // The guide's row shows or hides it.
  const toggle = row('guideToggle').locator('.guide-toggle');
  const before = await toggle.textContent();
  await toggle.click();
  await expect(toggle).toHaveText(before === 'Show' ? 'Hide' : 'Show');
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'dashboard-keybinds.png') });

  // General: the game log, the account and the settings file.
  await page.locator('[data-feature="general"]').click();
  await expect.poll(title).toBe('General settings - PoE2 Buddy');
  await expect(page.locator('.setting[data-setting="log"] .setting-value')).toHaveText('Connected');
  await expect(page.locator('.setting[data-setting="log"] .setting-value')).toHaveAttribute('title', logPath);
  await expect(page.locator('.setting[data-setting="account"] .setting-value')).toHaveText('Not signed in');
  await expect(page.locator('.setting[data-setting="file"]')).toBeHidden();
  await page.locator('.general.fold > summary').click();
  await expect(page.locator('.setting[data-setting="file"] .setting-value')).toHaveText(join(userData, 'config.json'));
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'dashboard-general.png') });

  // And home again.
  await page.locator('[data-feature="home"]').click();
  await expect(page.locator('#settings-view')).toBeHidden();
  await expect(page.locator('#session-card')).toBeVisible();
  await expect.poll(title).toBe('PoE2 Buddy');
});

test('shows a banner at the bottom while an update downloads and once it is ready', async () => {
  const page = await dashboardPage();
  type Hooks = { __poe2pc: { setUpdate(state: unknown): void; updateRestarts(): number } };
  const setUpdate = (state: unknown) =>
    app.evaluate((_e, value) => (globalThis as unknown as Hooks).__poe2pc.setUpdate(value), state);
  const restarts = () => app.evaluate(() => (globalThis as unknown as Hooks).__poe2pc.updateRestarts());
  const banner = page.locator('#update-banner');

  // Nothing to say while no update is on its way.
  await expect(banner).toBeHidden();
  await setUpdate({ kind: 'current', checkedAt: Date.now() });
  await expect(banner).toBeHidden();

  // A download shows its progress, with nothing to press.
  await setUpdate({ kind: 'downloading', version: '9.9.9', percent: 42.7 });
  await expect(banner).toBeVisible();
  await expect(banner.locator('.update-title')).toHaveText('Downloading update v9.9.9... 42%');
  await expect(banner.locator('button')).toHaveCount(0);

  // Ready: it offers the restart, at the bottom of the window.
  await setUpdate({ kind: 'ready', version: '9.9.9' });
  await expect(banner).toHaveClass(/ready/);
  await expect(banner.locator('.update-title')).toHaveText('Update ready: v9.9.9');
  const box = (await banner.boundingBox())!;
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  expect(Math.round(box.y + box.height)).toBe(viewport.height);
  expect(Math.round(box.width)).toBe(viewport.width);
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'dashboard-update.png') });

  // An app's page ends above the banner, so it never covers it.
  await page.locator('[data-feature="moneyGuides"]').click();
  await expect(page.locator('body')).toHaveClass(/paged/);
  await expect(banner).toBeVisible();
  const pageBottom = () =>
    app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().includes('/dashboard/'))!;
      const views = w.contentView.children as unknown as { getBounds(): Electron.Rectangle; getVisible(): boolean }[];
      const shown = views.find((v) => v.getVisible());
      return shown ? shown.getBounds().y + shown.getBounds().height : null;
    });
  const top = Math.round((await banner.boundingBox())!.y);
  await expect.poll(pageBottom).toBeLessThanOrEqual(top);

  // Restart asks the updater to install.
  await banner.getByRole('button', { name: 'Restart and update' }).click();
  await expect.poll(restarts).toBe(1);

  // Later hides it for this version, but a newer one shows again.
  await banner.getByRole('button', { name: 'Later' }).click();
  await expect(banner).toBeHidden();
  await expect.poll(pageBottom).toBeGreaterThan(top);
  await setUpdate({ kind: 'ready', version: '9.9.10' });
  await expect(banner.locator('.update-title')).toHaveText('Update ready: v9.9.10');
});

test('welcomes a new player once, in pictures', async () => {
  await app.close();
  const start = () =>
    electron.launch({
      args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
      env: { ...process.env, POE2PC_E2E: '1', POE2PC_USER_DATA: userData, POE2PC_CLIENT_LOG: logPath, POE2PC_WELCOME: '1' },
    });
  app = await start();
  let page = await dashboardPage();
  const card = page.locator('.how');
  await expect(card).toHaveAttribute('data-page', 'hello');
  // One page per in-game tool, then the apps.
  for (const id of ['priceCheck', 'screenCheck', 'craftSim', 'tierCheck', 'guideToggle', 'apps']) {
    await page.locator('.how .btn.primary').click();
    await expect(card).toHaveAttribute('data-page', id);
  }
  await expect(page.locator('.how-app strong')).toHaveCount(8);
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'welcome.png') });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.locator('#tools-card')).toBeVisible();

  // Seen once, it stays away; General brings it back.
  await app.close();
  app = await start();
  page = await dashboardPage();
  await expect(page.locator('#session-card')).toBeVisible();
  await expect(page.locator('.how')).toHaveCount(0);
  await page.locator('[data-feature="general"]').click();
  await page.locator('.setting[data-setting="tour"] .btn').click();
  await expect(page.locator('.how')).toHaveAttribute('data-page', 'hello');
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('.how')).toHaveCount(0);
});
