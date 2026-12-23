import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';

const root = join(__dirname, '..');
let server: MockTradeServer;
let app: ElectronApplication;
let userData: string;

/** A dot in place of the passives' art, which comes from poe2db's CDN. */
const ART = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#3b4f5c"/><circle cx="32" cy="32" r="16" fill="#c9a660"/></svg>');

async function launch(): Promise<void> {
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, POE2PC_E2E: '1', POE2PC_TRADE_BASE_URL: server.url, POE2PC_USER_DATA: userData },
  });
  await app.context().route('https://cdn.poe2db.tw/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: ART }));
  await expect
    .poll(() => app.evaluate(() => !!(globalThis as { __poe2pc?: { atlasMapLines?: unknown } }).__poe2pc?.atlasMapLines), { timeout: 15_000 })
    .toBe(true);
}

test.beforeEach(async () => {
  server = await startMockTradeServer();
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  await launch();
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

type Line = { text: string; x: number; y: number; width: number; height: number };

/** A map's tooltip, laid out as the player's own Bleached Shoals (Dec 22 2026), moved by (x, y). */
function tooltip(name: string, biome: string, x = 0, y = 0): Line[] {
  return [
    { text: name, x: x + 232, y: y + 230, width: 206, height: 20 },
    { text: `B10ME: ${biome}`, x: x + 273, y: y + 273, width: 122, height: 16 },
    { text: 'THEY CAME BY SHIP... AND THEY NEVER LEFT.', x: x + 150, y: y + 305, width: 370, height: 17 },
  ];
}

async function hover(lines: Line[]): Promise<Page> {
  const shown = await app.evaluate(
    async (_e, l) => (globalThis as unknown as { __poe2pc: { atlasMapLines(l: unknown): Promise<boolean> } }).__poe2pc.atlasMapLines(l),
    lines,
  );
  expect(shown).toBe(true);
  const find = () => app.windows().find((w) => w.url().includes('/biomes/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  return find()!;
}

/** The panel's window, once its size has settled. */
async function bounds(): Promise<{ x: number; y: number; width: number; height: number; visible: boolean; focusable: boolean }> {
  await new Promise((r) => setTimeout(r, 250));
  return app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/biomes/'))!;
    return { ...win.getBounds(), visible: win.isVisible(), focusable: win.isFocusable() };
  });
}

const saved = () => JSON.parse(readFileSync(join(userData, 'config.json'), 'utf8')).atlas as { passives: string[]; setUp: boolean };
const shot = (page: Page, name: string) => page.screenshot({ path: join(root, 'e2e/screenshots', `${name}.png`), omitBackground: true });

test('asks for the passives once, saves them, and shows what they do on each map', async () => {
  const page = await hover(tooltip('BLEACHED SHOALS', 'OCEAN'));
  await expect(page.locator('#title')).toHaveText('Which of these Atlas passives do you have?');

  // A click marks a passive; another option of the same passive replaces the first.
  const sea = page.locator('.pick.choice', { hasText: 'Cultivate the Sea' });
  await sea.getByRole('button', { name: 'Desert' }).click();
  await expect(sea.getByRole('button', { name: 'Desert' })).toHaveAttribute('aria-pressed', 'true');
  await sea.getByRole('button', { name: 'Water' }).click();
  await expect(sea.getByRole('button', { name: 'Water' })).toHaveAttribute('aria-pressed', 'true');
  await expect(sea.getByRole('button', { name: 'Desert' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Water Adept' }).click();
  await page.locator('.group.terrain', { hasText: 'Water' }).getByRole('button', { name: 'Gold' }).click();
  await page.getByRole('button', { name: 'Famous Locals' }).click();
  await expect.poll(saved).toEqual({
    passives: ['Cultivate the Sea: Water', 'Water Adept', 'Water Mastery: Gold', 'Famous Locals'],
    setUp: false,
  });
  // Everything fits: nothing scrolls or is cut off sideways.
  await bounds();
  expect(await page.evaluate(() => { const c = document.getElementById('content')!; return [c.scrollHeight - c.clientHeight, c.scrollWidth - c.clientWidth]; })).toEqual([0, 0]);
  await shot(page, 'biomes-picker');

  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('#title')).toHaveText('Bleached Shoals');
  const sections = page.locator('.section');
  await expect(sections).toHaveCount(2);
  await expect(sections.nth(0).locator('.biome')).toHaveText('Ocean');
  await expect(sections.nth(1).locator('.section-head')).toHaveText('Waterfrom Cultivate the Sea');
  await expect(sections.nth(1)).toContainText('100% increased chance of Shrines in Water Areas');
  await expect(sections.nth(1).locator('.effect', { hasText: 'Water Mastery' })).toContainText('60% increased Gold found');
  await expect(sections.nth(1).locator('.option-number')).toHaveText('3');
  expect(saved().setUp).toBe(true);
  const at = await bounds();
  expect(at).toMatchObject({ width: 400, visible: true, focusable: false });
  // Right of the tooltip's frame.
  expect(at.x).toBeGreaterThan(520 + 80);
  await shot(page, 'biomes-map');

  // The next map opens on its biomes.
  await hover(tooltip('RAVINE', 'MOUNTAIN'));
  await expect(page.locator('#title')).toHaveText('Ravine');
  await expect(sections).toHaveCount(1);
  await expect(sections.nth(0)).toContainText('Not taken: Mountain Adept, Mountain Mastery');

  // And after a restart the picks are still there.
  await app.close();
  await launch();
  const again = await hover(tooltip('BLEACHED SHOALS', 'OCEAN'));
  await expect(again.locator('#title')).toHaveText('Bleached Shoals');
  await expect(again.locator('.section')).toHaveCount(2);
});

test('a city shows its own passives, and the picks can be changed from there', async () => {
  const page = await hover(tooltip('VAAL FOUNDRY', 'VAAL CITY'));
  await page.getByRole('button', { name: 'Intensifying Energies' }).click();
  await page.locator('.pick.choice', { hasText: 'History of the Vaal' }).getByRole('button', { name: 'Forest' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.section')).toHaveCount(2);
  await expect(page.locator('.section').nth(0)).toContainText('Vaal Cities contain an additional Essence');
  await expect(page.locator('.section').nth(1).locator('.biome')).toHaveText('Forest');
  await expect(page.locator('#content')).toContainText("If it's invaded");
  await shot(page, 'biomes-city');

  await page.getByRole('button', { name: 'Edit my passives' }).click();
  // Clicking a marked one again unmarks it.
  await page.getByRole('button', { name: 'Intensifying Energies' }).click();
  await expect.poll(() => saved().passives).toEqual(['History of the Vaal: Reign of the First Queen']);

  await page.getByRole('button', { name: 'Close' }).click();
  await expect.poll(async () => (await bounds()).visible).toBe(false);
});

test('opens left of a tooltip at the right edge of the screen, and grows away from it', async () => {
  const width = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea.width);
  const left = width - 540;
  const page = await hover(tooltip('BLEACHED SHOALS', 'OCEAN', left));
  await expect(page.locator('#title')).toContainText('Which of these');
  const picker = await bounds();
  expect(picker.x + picker.width).toBeLessThanOrEqual(left + 150);
  expect(picker.x).toBeGreaterThanOrEqual(0);
  await page.getByRole('button', { name: 'Done' }).click();
  const map = await bounds();
  expect(map.width).toBe(400);
  expect(map.x + map.width).toBe(picker.x + picker.width);
});
