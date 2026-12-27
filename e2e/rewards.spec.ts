import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';

const root = join(__dirname, '..');
let server: MockTradeServer;
let app: ElectronApplication;

test.beforeEach(async () => {
  server = await startMockTradeServer();
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: server.url,
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
    },
  });
  await expect
    .poll(() => app.evaluate(() => !!(globalThis as { __poe2pc?: { rewardLines?: unknown } }).__poe2pc?.rewardLines), { timeout: 15_000 })
    .toBe(true);
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

/** Right-aligned reward rows like the Runes of Aldur page, in screen pixels (OCR output). */
const right = (text: string, y: number, width: number) => ({ text, x: 900 - width, y, width, height: 22 });
const ALDUR = [
  right('Verisium Pile', 300, 146),
  right('1x Chaos Orb', 363, 145),
  right('2x Exalted Orb', 426, 160),
  right('1x Exalted Orb', 489, 158),
];

test('prices each row of a reward list with Currency Exchange prices', async () => {
  const shown = await app.evaluate(async (_e, lines) => {
    return (globalThis as unknown as { __poe2pc: { rewardLines(l: unknown): Promise<boolean> } }).__poe2pc.rewardLines(lines);
  }, ALDUR);
  expect(shown).toBe(true);

  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  const badges = page.locator('.reveal-badge.reward');
  await expect(badges).toHaveCount(4);
  // Mock poe.ninja: a chaos is 6 ex.
  // The mock exchange has no Verisium, so the pile has no price.
  await expect(badges.nth(0)).toContainText('No price found');
  await expect(badges.nth(1).locator('.price')).toHaveText('6 ex');
  await expect(badges.nth(1)).toHaveClass(/is-best/);
  await expect(badges.nth(2).locator('.price')).toHaveText('2 ex');
  await expect(badges.nth(2)).toContainText('1 ex each');
  await expect(page.locator('.reveal-caption')).toContainText('poe.ninja');

  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'reward-prices.png'), omitBackground: true });
});

test('shows a row worth half a divine or more in divines', async () => {
  const lines = [right('5x Chaos Orb', 300, 145), right('6x Chaos Orb', 363, 145), right('1x Divine Orb', 426, 150), right('3x Divine Orb', 489, 150)];
  const shown = await app.evaluate(async (_e, l) => {
    return (globalThis as unknown as { __poe2pc: { rewardLines(l: unknown): Promise<boolean> } }).__poe2pc.rewardLines(l);
  }, lines);
  expect(shown).toBe(true);

  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  const badges = page.locator('.reveal-badge.reward');
  // Mock poe.ninja: a divine is 70 ex and a chaos 6 ex, so 5 chaos are 30 ex and 6 are 36 ex.
  await expect(badges.locator('.price')).toHaveText(['30 ex', '0.51 div', '1 div', '3 div']);
  await expect(badges.nth(1)).toContainText('6 ex each');
  await expect(badges.nth(3)).toContainText('1 div each');
  await expect(badges.nth(3)).toHaveClass(/is-best/);

  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'reward-prices-divine.png'), omitBackground: true });
});

test('draws prices with the currency art once it loads', async () => {
  const orb = (colour: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="26" fill="${colour}"/></svg>`;
  await app.context().route('https://web.poecdn.com/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: orb(route.request().url().includes('divine') ? '#e0c070' : '#b0a090') }),
  );
  server.images.exalted = 'https://web.poecdn.com/exalted.png';
  server.images.divine = 'https://web.poecdn.com/divine.png';
  const lines = [right('5x Chaos Orb', 300, 145), right('6x Chaos Orb', 363, 145), right('Support: Concussive Runes', 426, 303)];
  await app.evaluate(async (_e, l) => {
    return (globalThis as unknown as { __poe2pc: { rewardLines(l: unknown): Promise<boolean> } }).__poe2pc.rewardLines(l);
  }, lines);

  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  const badges = page.locator('.reveal-badge.reward');
  await expect(badges).toHaveCount(3);
  // The gem's price comes in later and draws the tags again: the orbs are there on all three.
  await expect(badges.nth(2).locator('.price')).toHaveText('5 ex', { timeout: 20_000 });
  for (const [row, art] of [[0, 'exalted'], [1, 'divine'], [2, 'exalted']] as const) {
    await expect(badges.nth(row).locator('.price')).toHaveClass(/has-icon/);
    await expect(badges.nth(row).locator('.price img')).toHaveAttribute('src', `https://web.poecdn.com/${art}.png`);
    await expect(badges.nth(row).locator('.price .cur')).toBeHidden();
  }
  // The price of one gets its own orb: 6 ex each under 0.51 div.
  await expect(badges.nth(1).locator('.each img')).toHaveAttribute('src', 'https://web.poecdn.com/exalted.png');

  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'reward-prices-icons.png'), omitBackground: true });
});

test('prices the gems of a Runeshape Combinations list on the trade site', async () => {
  const RUNESHAPE = [
    right('Skill Level 20: Conductive Runes', 300, 360),
    right('Support: Concussive Runes', 363, 303),
    right('Skill: Repulsion', 426, 169),
    right('1x Chaos Orb', 489, 145),
  ];
  const shown = await app.evaluate(async (_e, lines) => {
    return (globalThis as unknown as { __poe2pc: { rewardLines(l: unknown): Promise<boolean> } }).__poe2pc.rewardLines(lines);
  }, RUNESHAPE);
  expect(shown).toBe(true);

  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  const badges = page.locator('.reveal-badge.reward');
  await expect(badges).toHaveCount(4);
  // Mock listings ask 4, 5, 6, 7 and 9 ex: the middle of the 3 cheapest is 5 ex.
  await expect(badges.nth(0).locator('.price')).toHaveText('5 ex', { timeout: 20_000 });
  await expect(badges.nth(0)).toContainText('lvl 20');
  await expect(badges.nth(0)).toContainText('42 on trade');
  await expect(badges.nth(2).locator('.price')).toHaveText('5 ex', { timeout: 20_000 });
  await expect(badges.nth(2)).toContainText('any level');
  // A chaos is 6 ex on the mock exchange: still the best row.
  await expect(badges.nth(3)).toHaveClass(/is-best/);
  await expect(page.locator('.reveal-caption')).toContainText('trade site');
  const gemSearch = server.searches.find((b) => JSON.stringify(b).includes('Conductive Runes')) as { query: { filters: unknown } };
  expect(JSON.stringify(gemSearch.query.filters)).toContain('"gem_level":{"min":20}');

  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'reward-prices-runeshape.png'), omitBackground: true });
});

test('falls through to the reveal check when there is no reward list', async () => {
  const shown = await app.evaluate(async () => {
    return (globalThis as unknown as { __poe2pc: { rewardLines(l: unknown): Promise<boolean> } }).__poe2pc.rewardLines([
      { text: 'ALLIES IN YOUR PRESENCE DEAL 51% INCREASED DAMAGE', x: 418, y: 915, width: 595, height: 24 },
    ]);
  });
  expect(shown).toBe(false);
});

test('lines up with a live Runes of Aldur page', async () => {
  // Windows OCR of test/fixtures/reveal/aldur-live.png at 1x (screen pixels).
  const line = (x: number, y: number, width: number, height: number, text: string) => ({ text, x, y, width, height });
  const LIVE = [
    line(305, 85, 82, 27, 'Cuneuv'),
    line(470, 140, 202, 26, 'IX Orb of Alchemy'),
    line(525, 203, 147, 20, 'Verisium Pile'),
    line(306, 266, 365, 20, 'IX Greater Orb of Transmutation'),
    line(314, 329, 357, 20, 'IX Greater Orb of Au mentation'),
    line(528, 392, 144, 20, 'IX Chaos Orb'),
    line(529, 455, 143, 20, '2x Exalted Orb'),
    line(534, 518, 138, 26, '2x Regal Orb'),
    line(536, 581, 136, 26, 'IX Regal Orb'),
    line(515, 644, 157, 20, 'IX Exalted Orb'),
    line(553, 754, 120, 24, 'UUiscovered'),
  ];
  const shown = await app.evaluate(async (_e, lines) => {
    return (globalThis as unknown as { __poe2pc: { rewardLines(l: unknown): Promise<boolean> } }).__poe2pc.rewardLines(lines);
  }, LIVE);
  expect(shown).toBe(true);
  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  await expect(page.locator('.reveal-badge.reward')).toHaveCount(9);
  await expect(page.locator('.reveal-badge.reward').nth(4).locator('.price')).toHaveText('6 ex');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'reward-prices-live.png'), omitBackground: true });
});

test('hides the prices by themselves once the list closes in game', async () => {
  type Hooks = { __poe2pc: { rewardLines(l: unknown): Promise<boolean>; fakeListScreen(rgb: number[]): void } };
  // The list's parchment, as the watch sees it while the list is open.
  await app.evaluate(() => (globalThis as unknown as Hooks).__poe2pc.fakeListScreen([196, 180, 160]));
  const shown = await app.evaluate(async (_e, lines) => (globalThis as unknown as Hooks).__poe2pc.rewardLines(lines), ALDUR);
  expect(shown).toBe(true);
  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  await expect(find()!.locator('.reveal-badge.reward')).toHaveCount(4);
  const revealShown = () =>
    app.evaluate(({ BrowserWindow }) => !!BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/reveal/'))?.isVisible());

  // Still open after a few looks: the prices stay.
  await new Promise((r) => setTimeout(r, 2000));
  expect(await revealShown()).toBe(true);

  // Closed: the dark sea of the Atlas where the parchment was.
  await app.evaluate(() => (globalThis as unknown as Hooks).__poe2pc.fakeListScreen([18, 52, 60]));
  await expect.poll(revealShown, { timeout: 5_000 }).toBe(false);
});

test('reads the list again when it is scrolled, and only then', async () => {
  type Hooks = {
    __poe2pc: {
      rewardLines(l: unknown): Promise<boolean>;
      scrollWheel(x: number, y: number): void;
      revealState(): { status: string } | null;
    };
  };
  const shown = await app.evaluate(async (_e, lines) => (globalThis as unknown as Hooks).__poe2pc.rewardLines(lines), ALDUR);
  expect(shown).toBe(true);
  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  await expect(find()!.locator('.reveal-badge.reward')).toHaveCount(4);
  const revealShown = () =>
    app.evaluate(({ BrowserWindow }) => !!BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/reveal/'))?.isVisible());

  // The wheel turned over the Atlas, well right of the list: nothing to do.
  await app.evaluate(() => (globalThis as unknown as Hooks).__poe2pc.scrollWheel(1500, 400));
  await new Promise((r) => setTimeout(r, 1200));
  expect(await revealShown()).toBe(true);
  expect(await app.evaluate(() => (globalThis as unknown as Hooks).__poe2pc.revealState()?.status)).toBe('rewards');

  // Over the list (left of its rows, where the runes are): the tags would be
  // wrong now, so they go and the screen is read again. There is no Windows
  // OCR here, so that read fails, and a re-read that finds no list stays
  // quiet: no error message takes the tags' place.
  await app.evaluate(() => (globalThis as unknown as Hooks).__poe2pc.scrollWheel(600, 400));
  await expect.poll(revealShown, { timeout: 8_000 }).toBe(false);
  await new Promise((r) => setTimeout(r, 500));
  expect(await revealShown()).toBe(false);
  expect(await app.evaluate(() => (globalThis as unknown as Hooks).__poe2pc.revealState()?.status)).not.toBe('message');
});

test('reads the left panel closer when the whole screen read missed the list', async () => {
  type Hooks = {
    __poe2pc: {
      screenCheck(lines: Record<string, unknown[]>): Promise<string[]>;
      revealState(): { status: string; rows?: { name: string }[] } | null;
    };
  };
  const check = (lines: Record<string, unknown[]>) =>
    app.evaluate(async (_e, l) => (globalThis as unknown as Hooks).__poe2pc.screenCheck(l), lines);
  const state = () => app.evaluate(() => (globalThis as unknown as Hooks).__poe2pc.revealState());

  // As a real check of a Runeshape Combinations list went (Dec 23 2026): the full screen read found none of its rows.
  const reads = await check({ full: [{ text: 'Oss;', x: 754, y: 155, width: 41, height: 29 }], panel: ALDUR });
  expect(reads).toEqual(['full', 'well of souls', 'panel']);
  expect((await state())?.status).toBe('rewards');
  expect((await state())?.rows?.map((r) => r.name)).toEqual(['Verisium Pile', 'Chaos Orb', 'Exalted Orb', 'Exalted Orb']);
  // The hotkey again hides the prices.
  expect(await check({})).toEqual([]);

  // Nothing there either: on to the map, then the message.
  expect(await check({})).toEqual(['full', 'well of souls', 'panel', 'map']);
  expect((await state())?.status).toBe('message');
});
