import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { appPage } from './app-page';
import { startBuilds, type MockBuilds, type MockGroup } from './mock-builds';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';

// The Path of Building page's Players like you tab, with a stand-in for poe.ninja's builds page.
const root = join(__dirname, '..');

let app: ElectronApplication;
let trade: MockTradeServer;
let ninja: MockBuilds;
let userData: string;

const filler = (from: number, n: number): [string, number][] => Array.from({ length: n }, (_, i) => [`Something else ${i + 1}`, Math.max(0.5, Number((from - i * 0.5).toFixed(1)))]);
/** More rows than a list shows at once, so it has to be scrolled to be read. */
const ahead: MockGroup = {
  players: 420,
  lists: {
    weaponmode: { title: 'Weapon Configurations', rows: [['Bow / Quiver', 100]] },
    items: { title: 'Items', rows: [['Headhunter', 58], ['Widowhail', 31], ...filler(30, 40)] },
    'linkedgems-Lightning Arrow': { title: 'Supports', rows: [['Close Combat II', 75], ['Chain I', 40], ['Not a gem', 20]] },
    allskills: { title: 'All Skills', rows: [['Lightning Arrow', 100], ...filler(9, 30)] },
    anointed: { title: 'Anointed', rows: [['Nothing of the kind', 48]] },
  },
};
const everyone: MockGroup = {
  players: 12400,
  lists: {
    weaponmode: { title: 'Weapon Configurations', rows: [['Bow / Quiver', 80], ['Bow', 20]] },
    items: { title: 'Items', rows: [['Headhunter', 12], ['Widowhail', 9]] },
    'linkedgems-Lightning Arrow': { title: 'Supports', rows: [['Chain I', 60], ['Close Combat II', 30]] },
    allskills: { title: 'All Skills', rows: [['Lightning Arrow', 100]] },
    anointed: { title: 'Anointed', rows: [['Nothing of the kind', 4]] },
  },
};

async function launch(withPob: boolean): Promise<Page> {
  trade = await startMockTradeServer();
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  const builds = mkdtempSync(join(tmpdir(), 'poe2pc-pob-'));
  // A bow that takes the made-up build past 1,000 DPS, where there are players ahead to tell from the rest.
  const xml = readFileSync(join(root, 'test/fixtures/pob/ranger.xml'), 'utf8').replace(/(Gale Song[\s\S]*?additional Arrow\n)/, '$1Adds 900 to 1500 Lightning Damage\n');
  writeFileSync(join(builds, 'Storm Ranger.xml'), xml);
  // The same character as poe.ninja has it, a level on.
  const code = deflateSync(Buffer.from(xml.replace(/level="\d+"/, 'level="97"'))).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  ninja = await startBuilds((q) => (q.get('min-dps') ? ahead : everyone), { StormRanger: { code, model: { name: 'StormRanger', items: [] } } });
  const pob = (name: string) => (withPob ? process.env[name] : '');
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      // The full page; Simple has a spec of its own (pob-simple.spec.ts).
      POE2PC_POB_MODE: 'advanced',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_NINJA_BUILDS: ninja.url,
      POE2PC_USER_DATA: userData,
      POE2PC_FILTER_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-filters-')),
      POE2PC_POB_BUILDS: builds,
      POE2PC_POB_DIR: pob('POE2PC_POB_DIR'),
      POE2PC_POB_LUA: pob('POE2PC_POB_LUA'),
      POE2PC_POB_CPATH: pob('POE2PC_POB_CPATH'),
    } as Record<string, string>,
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  await app.evaluate((_e) => (globalThis as any).__poe2pc.openPob('import'));
  const page = await appPage(app, '/pob/');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/dashboard/'))!.setContentSize(1464, 900));
  return page;
}

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
});

const inGuest = (script: string) => app.evaluate(({ webContents }, js) => webContents.getAllWebContents().find((w) => w.getType() === 'webview')!.executeJavaScript(js), script);

test('asks for a build first, and says why nothing can be tried without Path of Building', async () => {
  const page = await launch(false);
  await page.locator('.pob-tab', { hasText: 'Players like you' }).click();
  await expect(page.locator('.pl-blank h2')).toHaveText('Load your build first');
  await page.getByRole('button', { name: 'Import a build' }).click();
  await expect(page.locator('.pob-tab.on')).toHaveText('Import');
  await page.getByText('Storm Ranger').first().click();
  await expect(page.locator('.side-name')).toHaveText('Deadeye');
  await page.locator('.pob-tab', { hasText: 'Players like you' }).click();
  await expect(page.locator('.pl-blank p')).toContainText('Path of Building');
  expect(ninja.opened).toEqual([]);
});

/** poe.ninja's window: what its page is at, and scripts run in it as the player would press things. */
const inNinja = (script: string) =>
  app.evaluate(({ webContents }, [js, at]) => webContents.getAllWebContents().find((w) => w.getType() !== 'webview' && w.getURL().startsWith(at!))?.executeJavaScript(js!, true) as Promise<string> | undefined, [script, ninja.url]);
const ninjaBar = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().find((w) => w.getURL().startsWith('data:text/html'))?.executeJavaScript(`document.querySelector('#say').textContent`) as Promise<string> | undefined);

test('gets the player\u2019s own character off the poe.ninja page they copy it on', async () => {
  const page = await launch(false);
  await page.locator('.pob-tab', { hasText: 'Players like you' }).click();
  await page.getByRole('button', { name: 'Get my character from poe.ninja' }).click();
  // The page opens in sight, and the app waits.
  await expect.poll(ninjaBar).toContain('Search your character');
  await expect(page.locator('.side-empty')).toContainText('Copy PoB code');
  await inNinja(`location.href = '/poe2/builds/mockleague/character/Some-1234/StormRanger'`).catch(() => undefined);
  await expect.poll(() => inNinja('document.querySelector("h1")?.textContent')).toBe('StormRanger');
  await expect.poll(ninjaBar).toContain('Copy PoB code');
  await expect.poll(() => ninja.asked).toEqual(['character StormRanger']);
  // Nothing but the player's press brings the build.
  await page.waitForTimeout(500);
  expect(ninja.asked).toHaveLength(1);
  await inNinja('document.querySelector("button").click()');
  await expect(page.locator('.side-name')).toHaveText('Deadeye');
  await expect(page.locator('.side-sub')).toContainText('Level 97');
  await expect(page.locator('.side-label')).toHaveText('poe.ninja: StormRanger');
  await expect(page.locator('.pob-tab.on')).toHaveText('Players like you');
  await expect.poll(ninjaBar).toBeUndefined();
  expect(ninja.asked).toEqual(['character StormRanger', 'pob-export StormRanger']);

  // Refresh goes straight to the character's page; closed without copying, the build stays.
  await page.locator('.pob-tab', { hasText: 'Items' }).click();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect.poll(() => inNinja('document.querySelector("h1")?.textContent')).toBe('StormRanger');
  expect(ninja.opened.at(-1)).toBe('/poe2/builds/mockleague/character/Some-1234/StormRanger');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('data:text/html'))!.close());
  await expect(page.locator('#toast')).toContainText('your build is as it was');
  await expect(page.locator('.side-sub')).toContainText('Level 97');
});

test('reads the poe.ninja page the player opens, tries what it lists on the build, and works out the best stats for each slot', async () => {
  test.skip(!process.env.POE2PC_POB_DIR || !process.env.POE2PC_POB_LUA, 'needs a Path of Building checkout and LuaJIT (POE2PC_POB_DIR, POE2PC_POB_LUA)');
  test.setTimeout(90_000);
  const page = await launch(true);
  await page.getByText('Storm Ranger').first().click();
  await page.locator('.pob-tab', { hasText: 'Players like you' }).click();
  // Path of Building takes a few seconds to start.
  await expect(page.locator('.pl-who')).toContainText('Deadeye', { timeout: 30_000 });
  await expect(page.locator('.pl-who')).toContainText('Lightning Arrow');
  // Nothing is asked of poe.ninja until the player opens it.
  await expect(page.locator('.pl-start')).toBeVisible();
  expect(ninja.opened).toEqual([]);

  // Its page opens in the tab, set to the build's class, skill, weapons and DPS, and its lists are read.
  await page.locator('.pl-start').click();
  await expect(page.locator('.pl-say')).toHaveText('Read 420 players.', { timeout: 10_000 });
  expect(ninja.opened).toHaveLength(1);
  const asked = new URL(ninja.opened[0]!, ninja.url);
  expect(asked.pathname).toBe('/poe2/builds/mockleague');
  expect(Object.fromEntries(asked.searchParams)).toEqual({ class: 'Deadeye', skills: 'Lightning Arrow', weaponmode: 'Bow / Quiver', 'min-dps': expect.stringMatching(/^\d+000$/) });
  // The page has nothing of the app's.
  expect(await inGuest('typeof window.tradeMarket')).toBe('undefined');

  await page.getByRole('button', { name: 'Read everyone too' }).click();
  await expect(page.locator('.pl-say')).toHaveText('Read 12,400 players.', { timeout: 10_000 });
  await page.getByRole('button', { name: 'See what they run' }).click();
  await expect(page.locator('webview')).toHaveCount(0);
  expect(ninja.opened).toHaveLength(2);

  // What the build lacks, with what each does; what's no unique or gem (the filler rows) isn't there.
  const row = (name: string) => page.locator('.pl-table tbody tr', { hasText: name });
  await expect(page.locator('.pl-progress')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('.pl-table tbody tr')).toHaveCount(3);
  await expect(row('Close Combat II')).toContainText('75%');
  await expect(row('Close Combat II')).toContainText('30% of everyone');
  await expect(row('Close Combat II').locator('.pl-gain').first()).toHaveText(/^\+\d+%$/);
  await expect(row('Widowhail')).toContainText('In place of Gale Song');
  await expect(page.locator('.pl-own')).toContainText('Chain I40%');
  await page.locator('.pl-chip', { hasText: 'Support gems' }).click();
  await expect(page.locator('.pl-table tbody tr')).toHaveCount(1);
  await page.locator('.pl-chip', { hasText: 'Support gems' }).click();

  // Another group: more DPS, and without the players who have a unique.
  await page.getByRole('button', { name: 'Change group' }).click();
  await page.locator('[data-key=leaveOut]').selectOption('Headhunter');
  await page.getByRole('button', { name: 'Open poe.ninja with these' }).click();
  await expect(page.locator('.pl-say')).toHaveText('Read 420 players.', { timeout: 10_000 });
  expect(new URL(ninja.opened[2]!, ninja.url).searchParams.get('items')).toBe('!Headhunter');
  await expect(page.locator('.pl-facts')).toContainText('Players with Headhunter');
  // A page about other players isn't taken for this build's.
  await inGuest(`history.pushState({}, '', '/poe2/builds/mockleague?class=Titan&skills=Sunder')`);
  await expect(page.locator('.pl-say')).toContainText('This page is for other players');
  // Nor is a search for the player's own name, or their own page.
  await inGuest(`history.pushState({}, '', '/poe2/builds/mockleague?class=Deadeye&skills=Lightning+Arrow&name=storm')`);
  await expect(page.locator('.pl-say')).toContainText('This is a search for \u201cstorm\u201d');
  await inGuest(`history.pushState({}, '', '/poe2/builds/mockleague/character/Some-1234/StormRanger')`);
  await expect(page.locator('.pl-say')).toContainText('This is StormRanger\u2019s own page');
  await expect(page.getByRole('button', { name: 'Load StormRanger as my build' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.pl-big')).toHaveText('420');
  await expect.poll(() => existsSync(join(userData, 'players-like-you.json')) && JSON.parse(readFileSync(join(userData, 'players-like-you.json'), 'utf8')).groups.length).toBe(1);

  // The build as poe.ninja has it now is compared with the same players.
  await page.getByRole('button', { name: 'Get my character from poe.ninja' }).click();
  await expect.poll(ninjaBar).toContain('Search your character');
  await inNinja(`location.href = '/poe2/builds/mockleague/character/Some-1234/StormRanger'`).catch(() => undefined);
  await expect.poll(() => inNinja('document.querySelector("h1")?.textContent')).toBe('StormRanger');
  await inNinja('document.querySelector("button").click()');
  await expect(page.locator('.pl-who')).toContainText('StormRanger, level 97', { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Get StormRanger from poe.ninja' })).toBeVisible();
  await expect(page.locator('.pl-big')).toHaveText('420');
  await expect(row('Close Combat II').locator('.pl-gain').first()).toHaveText(/^\+\d+%$/, { timeout: 30_000 });

  // The best stats for each slot, and a search for them.
  await page.getByRole('button', { name: 'Best stats by slot' }).click();
  await expect(page.locator('.pl-head h2')).toContainText('the most room', { timeout: 60_000 });
  // The bow's huge roll beats anything that can roll now.
  await expect(page.locator('.pl-rest', { hasText: 'Bow' })).toContainText('about as good for damage as it gets');
  const card = page.locator('.pl-card', { hasText: 'Quiver' });
  await expect(card.locator('.pl-room')).toHaveText(/^\+\d+% in maps, \+\d+% on bosses to gain$/);
  expect(await card.locator('.pl-stats li').count()).toBeGreaterThan(2);
  await card.getByRole('button', { name: 'Find one on trade' }).click();
  await appPage(app, '/trade-market/');
  await expect.poll(() => JSON.stringify(trade.searches), { timeout: 10_000 }).toContain('armour.quiver');
});
